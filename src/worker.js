// yidisrael.com Worker.
// Ordinary visitors never reach this code: Cloudflare serves the files in
// public/ directly. Only /edit, /edit/* and /api/* run here. They give the
// site owner an editor on the page itself; saving writes the change to the
// GitHub repo, and Cloudflare then rebuilds the live site.
//
// Settings (Cloudflare dashboard > this Worker > Settings > Variables and Secrets):
//   EDITOR_PASSWORD  secret  the password for the editor
//   GITHUB_TOKEN     secret  a GitHub fine-grained token with Contents: read and write on the repo
// and in wrangler.jsonc: GITHUB_REPO, GITHUB_BRANCH, SITE_HOSTS.

import {
  parsePage,
  isDate,
  pageInfo,
  renderPage,
  updateManifest,
  cleanHtml,
  cleanTheme,
  renderTheme,
  parseTheme,
  pathToUrl,
  normUrl,
  folderUrls,
  newPageContent,
  LIST_PAGES,
  searchEntry,
  updateSearch,
  searchJson,
  esc,
  attr,
  FONTS,
} from "../tools/site.mjs";
import { UPLOAD_PAGE } from "./upload-page.js";

const SESSION_DAYS = 60;
const enc = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/edit" || url.pathname === "/edit/") return await loginPage(request, env);
      if (url.pathname === "/upload" || url.pathname === "/upload/") return await uploadPageRoute(request, env);
      if (url.pathname === "/api/upload/part" && request.method === "POST") return await uploadPart(request, env);
      if (url.pathname === "/api/upload/finish" && request.method === "POST") return await uploadFinish(request, env);
      if (url.pathname === "/api/upload/list" && request.method === "GET") return await uploadList(request, env);
      if (url.pathname === "/api/upload/delete" && request.method === "POST") return await uploadDelete(request, env);
      if (url.pathname === "/edit/try") return Response.redirect(new URL("/edit", request.url), 303);
      if (url.pathname === "/edit/open") return await openPage(request, env);
      if (url.pathname === "/edit/view") return await viewPage(request, env);
      if (url.pathname.startsWith("/edit/raw/")) return await rawFile(request, env);
      if (url.pathname === "/api/login" && request.method === "POST") return await login(request, env);
      if (url.pathname === "/api/logout" && request.method === "POST") return await logout(request, env);
      if (url.pathname === "/api/save" && request.method === "POST") return await save(request, env);
      if (url.pathname === "/api/new" && request.method === "POST") return await createPage(request, env);
      // yidisrael.com/edit/<any page>, for example /edit/news or /edit/netanyahu: edit that page
      if (url.pathname.startsWith("/edit/")) return Response.redirect(new URL("/edit/open?url=" + encodeURIComponent(url.pathname.slice(5)), request.url), 302);
      if (url.pathname.startsWith("/api/video/") && (request.method === "GET" || request.method === "HEAD")) return await driveVideo(request, env, url);
      if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
      return env.ASSETS.fetch(request);
    } catch (err) {
      const status = err.status || 500;
      if (url.pathname.startsWith("/api/")) return json({ error: err.publicMessage || "Something went wrong. Please try again." , detail: String(err.message || err) }, status);
      return new Response("Error: " + (err.publicMessage || err.message), { status, headers: { "content-type": "text/plain; charset=utf-8" } });
    }
  },
};

// ---- helpers ----------------------------------------------------------------

class HttpError extends Error {
  constructor(status, publicMessage, detail) {
    super(detail || publicMessage);
    this.status = status;
    this.publicMessage = publicMessage;
  }
}

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const configured = (env) => Boolean(env.EDITOR_PASSWORD && env.GITHUB_TOKEN);
const isSiteHost = (env, host) => String(env.SITE_HOSTS || "").split(",").map((s) => s.trim()).filter(Boolean).includes(host);

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function sessionKey(env) {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("yidisrael-editor\n" + env.EDITOR_PASSWORD + "\n" + env.GITHUB_TOKEN));
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function makeSession(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  const body = "v1." + exp;
  const sig = await crypto.subtle.sign("HMAC", await sessionKey(env), enc.encode(body));
  return body + "." + b64url(sig);
}

async function signedIn(request, env) {
  if (!configured(env)) return false;
  const token = cookies(request).yi_session;
  if (!token) return false;
  const [v, exp, sig] = token.split(".");
  if (v !== "v1" || !exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const expected = b64url(await crypto.subtle.sign("HMAC", await sessionKey(env), enc.encode(v + "." + exp)));
  return timingSafeEqual(expected, sig);
}

function timingSafeEqual(a, b) {
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0);
  return diff === 0;
}

function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

async function requireEditor(request, env) {
  if (!sameOrigin(request)) throw new HttpError(403, "This can only be done from the site itself.");
  if (!configured(env)) throw new HttpError(503, "The editor is not set up yet, so nothing can be saved. Add EDITOR_PASSWORD and GITHUB_TOKEN in Cloudflare.");
  if (!(await signedIn(request, env))) throw new HttpError(401, "You are signed out. Go to yidisrael.com/edit and sign in again.");
  if (!isSiteHost(env, new URL(request.url).host)) throw new HttpError(403, "Saving only works on yidisrael.com.");
}

// a page address on the site ("/", "/news", "/news/x-2026-11-30") to its file ("index.html", "news.html", ...)
function urlToPath(u) {
  let s = String(u || "").trim();
  try { s = new URL(s, "https://yidisrael.com").pathname; } catch { return ""; }
  try { s = decodeURIComponent(s); } catch {}
  s = s.replace(/\.html$/, "").replace(/\/+$/, "").replace(/^\/+/, "");
  if (s === "" || s === "index") return "index.html";
  return s + ".html";
}

const validPagePath = (p) => typeof p === "string" && /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*\.html$/.test(p) && !p.includes("..");

// ---- GitHub -----------------------------------------------------------------

async function gh(env, path, { method = "GET", body, raw = false, accept } = {}) {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/${path}`, {
    method,
    cache: "no-store",
    headers: {
      authorization: "Bearer " + env.GITHUB_TOKEN,
      accept: accept || "application/vnd.github+json",
      "user-agent": "yidisrael-site-editor",
      "x-github-api-version": "2022-11-28",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (raw) return res;
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 401 || res.status === 403) throw new HttpError(502, "GitHub refused the change. The GitHub token may be wrong or expired.", `${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
    throw new HttpError(res.status === 404 ? 404 : 502, "GitHub did not answer properly. Please try again.", `${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

function decodeBase64Text(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

// the newest commit on the branch; reading files at that exact commit never gives an older copy
async function headSha(env) {
  const ref = await gh(env, `git/ref/heads/${env.GITHUB_BRANCH}`);
  return ref.object.sha;
}

// the id GitHub gives a file's text, worked out here so it is right even if GitHub's own reads lag a moment
async function blobSha(text) {
  const bytes = enc.encode(text);
  const head = enc.encode("blob " + bytes.length + "\0");
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-1", all))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function getFile(env, path, ref) {
  const res = await gh(env, `contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(ref || env.GITHUB_BRANCH)}`, { raw: true });
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, "GitHub did not answer properly. Please try again.", `get ${path}: ${res.status}`);
  const data = await res.json();
  if (Array.isArray(data) || data.type !== "file") return null;
  let text;
  if (data.content && data.encoding === "base64") text = decodeBase64Text(data.content);
  else {
    // bigger than 1 MB: fetch the blob
    const blob = await gh(env, `git/blobs/${data.sha}`);
    text = decodeBase64Text(blob.content);
  }
  return { sha: data.sha, text };
}

async function commitFiles(env, files, message) {
  const blobs = [];
  for (const f of files) {
    if (f.base64 !== undefined) {
      const b = await gh(env, "git/blobs", { method: "POST", body: { content: f.base64, encoding: "base64" } });
      blobs.push({ path: f.path, mode: "100644", type: "blob", sha: b.sha });
    } else {
      blobs.push({ path: f.path, mode: "100644", type: "blob", content: f.text });
    }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await gh(env, `git/ref/heads/${env.GITHUB_BRANCH}`);
    const head = ref.object.sha;
    const parent = await gh(env, `git/commits/${head}`);
    const tree = await gh(env, "git/trees", { method: "POST", body: { base_tree: parent.tree.sha, tree: blobs } });
    const commit = await gh(env, "git/commits", { method: "POST", body: { message, tree: tree.sha, parents: [head] } });
    const res = await gh(env, `git/refs/heads/${env.GITHUB_BRANCH}`, { method: "PATCH", body: { sha: commit.sha, force: false }, raw: true });
    if (res.ok) return commit.sha;
    if (res.status !== 422 && res.status !== 409) throw new HttpError(502, "GitHub did not accept the change.", `update ref: ${res.status}`);
  }
  throw new HttpError(409, "The site changed at the same moment. Please save again.");
}

async function loadSite(env, ref) {
  const [siteFile, manifestFile] = await Promise.all([getFile(env, "site/site.json", ref), getFile(env, "public/site/manifest.json", ref)]);
  if (!siteFile) throw new HttpError(500, "site/site.json is missing in the repo.");
  return { site: JSON.parse(siteFile.text), manifest: manifestFile ? JSON.parse(manifestFile.text) : [] };
}

// ---- pages for the owner ------------------------------------------------------

const shell = (title, body) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:18px/1.6 Arial,sans-serif;background:#f4f6fb;color:#062651;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;padding:28px;border-radius:14px;box-shadow:0 8px 30px #06265122;width:min(420px,calc(100% - 32px))}h1{font-size:1.5rem;margin:0 0 12px;color:#1538b0}input{width:100%;font:inherit;padding:10px 12px;border:1px solid #b9c3d8;border-radius:8px;box-sizing:border-box}button,.btn{display:inline-block;margin-top:14px;font:700 1rem Arial,sans-serif;background:#1538b0;color:#fff;border:0;border-radius:8px;padding:11px 18px;cursor:pointer;text-decoration:none}.muted{color:#4b5b78;font-size:.9rem}.err{color:#b00020}a{color:#1538b0}</style></head><body><main>${body}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } }
  );

async function loginPage(request, env) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/";
  const bad = url.searchParams.has("wrong");
  if (!isSiteHost(env, url.host)) {
    return shell("Site editor", `<h1>Editing works only on yidisrael.com</h1><p class="muted">Open <a href="https://yidisrael.com/edit">yidisrael.com/edit</a> to edit the site.</p>`);
  }
  if (!configured(env)) {
    return shell(
      "Site editor",
      `<h1>The editor is locked until it is set up</h1><p class="muted">Nobody can edit the site yet. To turn on editing with your own password, add two secrets to the Worker calm-smoke-d48d in Cloudflare (Settings, then Variables and Secrets):</p><ol class="muted"><li><b>EDITOR_PASSWORD</b>: the password you want.</li><li><b>GITHUB_TOKEN</b>: a GitHub token for the YidIsrael repo with Contents set to Read and write.</li></ol><p class="muted">Then come back here and sign in.</p>`
    );
  }
  if (await signedIn(request, env)) {
    return shell(
      "Site editor",
      `<h1>You are signed in</h1><p class="muted">Open any page on the site and tap the blue "✎ Edit this page" button at the bottom, or go to yidisrael.com/edit/ and the page address (for example yidisrael.com/edit/news).</p><a class="btn" href="/">Go to the site</a><form method="post" action="/api/logout"><button style="background:#4b5b78">Sign out</button></form>`
    );
  }
  return shell(
    "Sign in",
    `<h1>${next.startsWith("/upload") ? "Sign in to send files" : "Sign in to edit the site"}</h1>${bad ? '<p class="err">Wrong password.</p>' : ""}<form method="post" action="/api/login"><input type="hidden" name="next" value="${esc(next)}"><label>Password<br><input type="password" name="password" autocomplete="current-password" required autofocus></label><button>Sign in</button></form>`
  );
}

function cookieHeaders(session, days) {
  const age = days * 86400;
  return [
    `yi_session=${session}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`,
    `yi_editor=${days ? 1 : ""}; Path=/; Max-Age=${age}; Secure; SameSite=Lax`,
  ];
}

const safeNext = (n) => (typeof n === "string" && /^\/(?!\/)[^\s\\]*$/.test(n) ? n : "/");

async function login(request, env) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  if (!configured(env)) return Response.redirect(new URL("/edit", request.url), 303);
  const form = await request.formData();
  const password = String(form.get("password") || "");
  const next = safeNext(String(form.get("next") || "/"));
  if (!timingSafeEqual(password, env.EDITOR_PASSWORD)) {
    await new Promise((r) => setTimeout(r, 1200));
    return Response.redirect(new URL("/edit?wrong=1&next=" + encodeURIComponent(next), request.url), 303);
  }
  const headers = new Headers({ location: new URL(next, request.url).toString(), "cache-control": "no-store" });
  for (const c of cookieHeaders(await makeSession(env), SESSION_DAYS)) headers.append("set-cookie", c);
  return new Response(null, { status: 303, headers });
}

function logout(request) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const headers = new Headers({ location: new URL("/", request.url).toString() });
  for (const c of cookieHeaders("", 0)) headers.append("set-cookie", c);
  return new Response(null, { status: 303, headers });
}

async function openPage(request, env) {
  const url = new URL(request.url);
  const byUrl = url.searchParams.has("url");
  const path = byUrl ? urlToPath(url.searchParams.get("url")) : url.searchParams.get("path") || "index.html";
  let normalPath = "/";
  try { normalPath = byUrl ? new URL(url.searchParams.get("url") || "/", "https://x.invalid").pathname : pathToUrl(validPagePath(path) ? path : "index.html"); } catch {}
  const normal = new URL(normalPath, request.url);
  // a page that isn't one of the site's own pages: just show it
  if (!validPagePath(path)) return Response.redirect(normal, 302);
  // only the signed-in owner on yidisrael.com can open the editor
  if (!(configured(env) && isSiteHost(env, url.host) && (await signedIn(request, env))))
    return Response.redirect(new URL("/edit?next=" + encodeURIComponent(url.pathname + url.search), request.url), 303);
  const live = true;
  const mode = "live";
  const ref = await headSha(env);
  const file = await getFile(env, "public/" + path, ref);
  if (!file || !parsePage(file.text)) return Response.redirect(normal, 302);
  let html = file.text;
  const sha = file.sha;
  const mf = await getFile(env, "public/site/manifest.json", ref);
  const manifest = mf ? JSON.parse(mf.text) : [];
  // pictures saved a moment ago may not be on the live site yet
  if (live) html = html.replace(/(src|href)="\/(uploads\/[^"]+)"/g, '$1="/edit/raw/$2"');
  const boot = {
    mode,
    path,
    sha,
    articles: manifest.filter((p) => p.type === "article").map((p) => ({ url: p.url, title: p.title, ...(p.draft ? { draft: true } : {}) })),
    folders: manifest.filter((p) => p.type === "folder").map((p) => ({ url: p.url, title: p.title, articles: p.articles || [] })),
    fonts: Object.keys(FONTS),
  };
  const inject = `<link rel="stylesheet" href="/editor/editor.css?v=2026113001"><script>window.YI_EDIT=${JSON.stringify(boot).replace(/</g, "\\u003c")};</script><script src="/editor/editor.js?v=2026113001" defer></script><meta name="robots" content="noindex">`;
  html = html.replace("</head>", inject + "</head>");
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

// the newest saved copy of a page, without the editor: shown to the owner right after saving,
// while Cloudflare is still putting the new version live
async function viewPage(request, env) {
  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "";
  if (!validPagePath(path)) return new Response("Bad path", { status: 400 });
  if (!(configured(env) && isSiteHost(env, url.host) && (await signedIn(request, env)))) return new Response("Sign in first", { status: 401 });
  const file = await getFile(env, "public/" + path, await headSha(env));
  if (!file) return new Response("Not found", { status: 404 });
  const html = file.text.replace(/(src|href)="\/(uploads\/[^"]+)"/g, '$1="/edit/raw/$2"');
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

const TYPES = { webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", svg: "image/svg+xml", woff2: "font/woff2", woff: "font/woff", otf: "font/otf", ttf: "font/ttf" };

async function rawFile(request, env) {
  const url = new URL(request.url);
  const rel = url.pathname.slice("/edit/raw/".length);
  if (!/^(uploads|fonts\/custom)\/[a-z0-9/_.-]+$/i.test(rel) || rel.includes("..")) return new Response("Bad path", { status: 400 });
  if (!(configured(env) && isSiteHost(env, url.host) && (await signedIn(request, env)))) return Response.redirect(new URL("/" + rel, request.url), 302);
  const res = await gh(env, `contents/public/${rel}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`, { raw: true, accept: "application/vnd.github.raw" });
  if (!res.ok) return new Response("Not found", { status: 404 });
  const ext = rel.split(".").pop().toLowerCase();
  return new Response(res.body, { headers: { "content-type": TYPES[ext] || "application/octet-stream", "cache-control": "private, max-age=600" } });
}

// ---- saving ---------------------------------------------------------------------

const FILE_PATH = /^(uploads\/\d{4}\/\d{2}\/[a-z0-9][a-z0-9_-]{0,80}\.(webp|jpg|jpeg|png|gif)|fonts\/custom\/[a-z0-9][a-z0-9_-]{0,60}\.(woff2|woff|otf|ttf))$/;
const fixRaw = (html) => String(html || "").replace(/\/edit\/raw\/(uploads|fonts\/custom)\//g, "/$1/");

async function save(request, env) {
  await requireEditor(request, env);
  const body = await request.json();
  const path = body.path;
  if (!validPagePath(path)) throw new HttpError(400, "That page can't be edited.");

  const files = Array.isArray(body.files) ? body.files : [];
  if (files.length > 20) throw new HttpError(400, "Too many pictures at once. Save in between.");
  const out = [];
  for (const f of files) {
    if (!FILE_PATH.test(f.path || "") || typeof f.data !== "string") throw new HttpError(400, "A file had a wrong name or type.");
    if (f.data.length > 6_000_000) throw new HttpError(400, "A picture is too big.");
    out.push({ path: "public/" + f.path, base64: f.data });
  }

  const ref = await headSha(env);
  const page = await getFile(env, "public/" + path, ref);
  if (!page) throw new HttpError(404, "Page not found.");
  if (body.sha && page.sha !== body.sha) throw new HttpError(409, "This page was changed since you opened it. Copy your changes, reload the page and try again.");
  const parsed = parsePage(page.text);
  if (!parsed) throw new HttpError(400, "This page can't be edited.");

  const { site, manifest: oldManifest } = await loadSite(env, ref);
  let siteChanged = false;
  if (typeof body.header === "string" && body.header.trim()) {
    site.header = cleanHtml(fixRaw(body.header)).replace(/\saria-current="[^"]*"/g, "");
    siteChanged = true;
  }
  if (typeof body.footer === "string" && body.footer.trim()) {
    site.footer = cleanHtml(fixRaw(body.footer));
    siteChanged = true;
  }

  // a new picture for when the homepage link is shared (a new file name each time, so apps don't show the old one)
  if (typeof body.shareImage === "string" && body.shareImage) {
    const p = body.shareImage.replace(/^\//, "");
    if (!/^uploads\/\d{4}\/\d{2}\/[a-z0-9][a-z0-9_-]{0,80}\.(jpg|jpeg|png)$/.test(p) || !out.some((f) => f.path === "public/" + p))
      throw new HttpError(400, "The share picture had a wrong name or type.");
    site.shareImage = "/" + p;
    siteChanged = true;
  }

  const meta = { ...parsed.meta };
  const m = body.meta || {};
  if ((meta.type === "news" || meta.type === "cartoon") && isDate(m.date)) meta.date = m.date;
  // which side a cartoon comes from (right or left); empty takes it off
  if (meta.type === "cartoon" && typeof m.side === "string") {
    if (m.side === "right" || m.side === "left") meta.side = m.side;
    else delete meta.side;
  }
  if (meta.type === "news" && typeof m.flash === "boolean") {
    if (m.flash) meta.flash = true;
    else delete meta.flash;
  }
  if (meta.type === "news" && typeof m.article === "string") {
    if (m.article) meta.article = normUrl(m.article);
    else delete meta.article;
  }
  // a folder's articles, in order
  if (meta.type === "folder" && Array.isArray(m.articles)) {
    const known = new Set(oldManifest.filter((p) => p.type === "article").map((p) => p.url));
    meta.articles = folderUrls(m.articles).filter((u) => known.has(u));
  }
  // "not done yet": more articles are still coming to this folder
  if (meta.type === "folder" && typeof m.inProgress === "boolean") {
    if (m.inProgress) meta.inProgress = true;
    else delete meta.inProgress;
  }
  if (body.publish) delete meta.draft;

  let content = typeof body.content === "string" ? cleanHtml(fixRaw(body.content)) : parsed.content;
  // each video gets a picture of itself, for the news lists and the WhatsApp preview
  content = await addVideoPosters(content, out);
  let manifest = updateManifest(oldManifest, pageInfo(path, meta, content));
  const ctx = { site, manifest };
  const pageText = renderPage(path, meta, content, ctx);
  out.push({ path: "public/" + path, text: pageText });

  // the list pages show the newest items, so rebuild them too; and pages that show this one
  // in a folder: a folder's articles (before and after the change), or an article's folder and its other articles
  const linked = new Set(LIST_PAGES);
  const byUrl = (u) => manifest.find((p) => p.url === u);
  const inFolders = (url) => manifest.filter((p) => p.type === "folder" && (p.articles || []).includes(url));
  const folderAndMembers = (f) => [f.path, ...(f.articles || []).map((u) => byUrl(u)?.path)];
  if (meta.type === "folder")
    for (const u of [...folderUrls(parsed.meta.articles), ...(meta.articles || [])]) linked.add(byUrl(u)?.path);
  if (meta.type === "article") for (const f of inFolders(pathToUrl(path))) folderAndMembers(f).forEach((p) => linked.add(p));
  linked.delete(path);
  linked.delete(undefined);
  // (a save may only make about 50 requests, so pages with many new pictures rebuild fewer)
  for (const lp of [...linked].slice(0, Math.max(LIST_PAGES.length + 4, 30 - out.length))) {
    const f = await getFile(env, "public/" + lp, ref);
    const p = f && parsePage(f.text);
    if (p) out.push({ path: "public/" + lp, text: renderPage(lp, p.meta, p.content, ctx) });
  }
  out.push({ path: "public/site/manifest.json", text: JSON.stringify(manifest, null, 1) + "\n" });
  // keep the search index up to date with this page's words
  const info = manifest.find((p) => p.path === path);
  const sf = await getFile(env, "public/site/search.json", ref);
  let searchList = [];
  try { searchList = sf ? JSON.parse(sf.text) : []; } catch (e) {}
  out.push({ path: "public/site/search.json", text: searchJson(updateSearch(searchList, info.url, searchEntry(info, content))) });
  if (siteChanged) out.push({ path: "site/site.json", text: JSON.stringify(site, null, 2) + "\n" });

  if (body.theme && typeof body.theme === "object") {
    const t = cleanTheme(body.theme);
    // keep fonts that were uploaded before
    const old = await getFile(env, "public/site/theme.css", ref);
    const prev = parseTheme(old ? old.text : "");
    for (const f of prev.customFonts) if (!t.customFonts.some((c) => c.name === f.name)) t.customFonts.push(f);
    out.push({ path: "public/site/theme.css", text: renderTheme(t) });
  }

  // a marker the page can watch, so it knows when the new version of the site is live
  const saveId = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  out.push({ path: "public/site/last-save.json", text: JSON.stringify({ id: saveId }) + "\n" });
  const commit = await commitFiles(env, out, `Edit ${path} in the site editor`);
  return json({ ok: true, commit, saveId, sha: await blobSha(pageText), url: pathToUrl(path), draft: !!meta.draft });
}

// ---- a picture for each video ------------------------------------------------------
// The video's own thumbnail (Google Drive, YouTube or Vimeo) is saved next to the page and
// put on the video as data-poster, so the lists and the link preview show the video.

async function addVideoPosters(content, out) {
  let result = content;
  let tried = 0;
  for (const [fig] of content.matchAll(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi)) {
    if (tried >= 3) break;
    const open = /^<figure\b[^>]*>/i.exec(fig)[0];
    if (!/\bclass="[^"]*\bvideo\b/i.test(open)) continue;
    const ifr = /<iframe\b[^>]*>/i.exec(fig);
    const src = ifr ? attr(ifr[0], "src") : "";
    if (!src || (attr(open, "data-poster") && attr(open, "data-poster-of") === src)) continue;
    tried++;
    const pic = await videoThumb(src).catch(() => null);
    if (!pic) continue;
    const d = new Date();
    const path = `uploads/${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/video-${Math.random().toString(36).slice(2, 10)}.${pic.ext}`;
    out.push({ path: "public/" + path, base64: pic.base64 });
    const newOpen = open.replace(/\sdata-poster(?:-of)?="[^"]*"/gi, "").replace(/>$/, ` data-poster="/${path}" data-poster-of="${esc(src)}">`);
    result = result.replace(fig, () => fig.replace(open, () => newOpen));
  }
  return result;
}

async function videoThumb(src) {
  let m, url;
  if ((m = /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/preview/.exec(src))) url = `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1280`;
  else if ((m = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/([\w-]+)/.exec(src))) url = `https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`;
  else if ((m = /^https:\/\/player\.vimeo\.com\/video\/(\d+)(?:\?h=([0-9a-f]+))?/i.exec(src))) {
    const page = `https://vimeo.com/${m[1]}${m[2] ? "/" + m[2] : ""}`;
    const r = await fetch(`https://vimeo.com/api/oembed.json?width=1280&url=${encodeURIComponent(page)}`);
    if (!r.ok) return null;
    url = (await r.json()).thumbnail_url || "";
    if (!/^https:\/\/i\.vimeocdn\.com\//.test(url)) return null;
  } else return null;
  const r = await fetch(url, { redirect: "follow" });
  const type = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
  if (!r.ok || !ext) return null;
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length < 1000 || buf.length > 4_000_000) return null;
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { ext, base64: btoa(bin) };
}

// now in New York time (the time his WhatsApp shows), as "YYYY-MM-DDTHH:MM"
function nowLocal() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date()).map((x) => [x.type, x.value])
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

async function createPage(request, env) {
  await requireEditor(request, env);
  const body = await request.json();
  const type = ["article", "folder", "cartoon"].includes(body.type) ? body.type : "news";
  let slug = String(body.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const stamp = nowLocal();
  const date = stamp.slice(0, 10);
  if (!slug) slug = type;
  const { site, manifest } = await loadSite(env);
  let path;
  for (let i = 1; i < 50; i++) {
    const name = `${slug}${i > 1 ? "-" + i : ""}`;
    const base = type === "news" ? `news/${name}-${date}.html` : type === "cartoon" ? `cartoons/${name}-${date}.html` : type === "folder" ? `folders/${name}.html` : `${name}.html`;
    if (manifest.some((p) => p.path === base)) continue;
    if (await getFile(env, "public/" + base)) continue;
    path = base;
    break;
  }
  if (!path) throw new HttpError(409, "Couldn't make an address for the page. Try another name.");
  const n = Math.max(0, ...manifest.filter((p) => p.type === type).map((p) => p.n || 0)) + 1;
  const meta = { type, n, draft: true, ...(type === "news" ? { date: stamp, ...(body.flash ? { flash: true } : {}) } : {}), ...(type === "cartoon" ? { date: stamp } : {}), ...(type === "folder" ? { articles: [] } : {}) };
  const content = newPageContent(type);
  const next = updateManifest(manifest, pageInfo(path, meta, content));
  const html = renderPage(path, meta, content, { site, manifest: next });
  await commitFiles(
    env,
    [
      { path: "public/" + path, text: html },
      { path: "public/site/manifest.json", text: JSON.stringify(next, null, 1) + "\n" },
    ],
    `New ${type} page ${path} (draft) from the site editor`
  );
  return json({ ok: true, path });
}

// ---- videos ------------------------------------------------------------------
// A Google Drive video on our pages plays in the page's own player (also on phones),
// so the file is passed through from Drive here, a piece at a time as the player asks.
// Only videos that are on the site's pages (listed in the manifest) are passed through.
async function driveVideo(request, env, url) {
  const id = url.pathname.slice("/api/video/".length).replace(/\.mp4$/, "");
  const notFound = () => new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!/^[\w-]{10,100}$/.test(id)) return notFound();
  const mf = await env.ASSETS.fetch(new Request(new URL("/site/manifest.json", url)));
  let manifest = [];
  try { manifest = await mf.json(); } catch (e) {}
  if (!manifest.some((p) => (p.driveVideos || []).includes(id))) return notFound();
  const headers = {};
  const range = request.headers.get("range");
  if (range && /^bytes=\d*-\d*$/.test(range)) headers.range = range;
  const up = await fetch(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, { method: request.method, headers, redirect: "follow" });
  const type = up.headers.get("content-type") || "";
  // Drive answers with a web page (not the video) when it won't hand over the file
  if (!(up.status === 200 || up.status === 206) || /text\/html/i.test(type)) {
    if (up.body) up.body.cancel().catch(() => {});
    return new Response("The video is not available right now.", { status: 502, headers: { "cache-control": "no-store" } });
  }
  const out = new Headers();
  for (const k of ["content-length", "content-range", "last-modified", "etag"]) {
    const v = up.headers.get(k);
    if (v) out.set(k, v);
  }
  out.set("content-type", /^video\//i.test(type) ? type : "video/mp4");
  out.set("accept-ranges", "bytes");
  out.set("cache-control", "public, max-age=3600");
  out.set("x-content-type-options", "nosniff");
  return new Response(request.method === "HEAD" ? null : up.body, { status: up.status, headers: out });
}

// ---- video uploads (yidisrael.com/upload) ------------------------------------------
// The owner sends videos of any size from the phone. The page cuts each video into
// pieces; every piece goes straight to GitHub as a blob (the Worker only passes the
// bytes through, so it does no heavy work). When all pieces are in, one commit puts
// them in incoming/<id>/ on the branch video-uploads, with info.txt (what the video
// is) and a line in index.txt. That branch is separate from main, so uploads never
// touch the live site. Claude's toolkit script joins the pieces back into one file.

const UPLOAD_BRANCH = "video-uploads";
const UPLOAD_ID = /^\d{4}-\d{2}-\d{2}-\d{6}-[a-z0-9-]{1,40}$/;

async function uploadPageRoute(request, env) {
  const url = new URL(request.url);
  if (!isSiteHost(env, url.host)) return shell("Upload", `<h1>Uploading works only on yidisrael.com</h1><p class="muted">Open <a href="https://yidisrael.com/upload">yidisrael.com/upload</a>.</p>`);
  if (!configured(env)) return shell("Upload", `<h1>Uploading is not set up yet</h1>`);
  if (!(await signedIn(request, env))) return Response.redirect(new URL("/edit?next=/upload", request.url), 303);
  return new Response(UPLOAD_PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

// one piece: the page sends {"encoding":"base64","content":"..."} and the git id it expects
async function uploadPart(request, env) {
  await requireEditor(request, env);
  const expected = String(request.headers.get("x-blob-sha") || "").toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(expected)) throw new HttpError(400, "A piece came without its check number.");
  const len = Number(request.headers.get("content-length") || 0);
  if (!len || !request.body) throw new HttpError(411, "A piece came empty. Trying again.");
  if (len > 40_000_000) throw new HttpError(413, "A piece is too big.");
  const { readable, writable } = new FixedLengthStream(len);
  request.body.pipeTo(writable).catch(() => {});
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/git/blobs`, {
    method: "POST",
    headers: {
      authorization: "Bearer " + env.GITHUB_TOKEN,
      accept: "application/vnd.github+json",
      "user-agent": "yidisrael-video-upload",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
    },
    body: readable,
  });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status === 413 || res.status === 422 ? 413 : 502, "GitHub did not take this piece. Trying again.", `blob ${res.status} ${text.slice(0, 200)}`);
  let sha = "";
  try { sha = JSON.parse(text).sha; } catch {}
  if (sha !== expected) throw new HttpError(502, "A piece arrived damaged. Trying again.", `sha ${sha} != ${expected}`);
  return json({ sha });
}

function nyTime(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}`, compact: `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}${p.second}` };
}

const oneLine = (s, max) => String(s || "").replace(/[\t\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

// commit to the video-uploads branch; build(indexText) gives the tree entries
async function commitUploads(env, build, message) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const refRes = await gh(env, `git/ref/heads/${UPLOAD_BRANCH}`, { raw: true });
    let head = null;
    let baseTree = null;
    if (refRes.ok) {
      head = (await refRes.json()).object.sha;
      baseTree = (await gh(env, `git/commits/${head}`)).tree.sha;
    } else if (refRes.status !== 404) {
      throw new HttpError(502, "GitHub did not answer properly. Trying again.", `ref ${refRes.status}`);
    } else {
      await refRes.text().catch(() => {});
    }
    const index = head ? await getFile(env, "index.txt", head) : null;
    const entries = build(index ? index.text : "", !head);
    const tree = await gh(env, "git/trees", { method: "POST", body: baseTree ? { base_tree: baseTree, tree: entries } : { tree: entries } });
    const commit = await gh(env, "git/commits", { method: "POST", body: { message, tree: tree.sha, parents: head ? [head] : [] } });
    const res = head
      ? await gh(env, `git/refs/heads/${UPLOAD_BRANCH}`, { method: "PATCH", body: { sha: commit.sha, force: false }, raw: true })
      : await gh(env, "git/refs", { method: "POST", body: { ref: "refs/heads/" + UPLOAD_BRANCH, sha: commit.sha }, raw: true });
    if (res.ok) return commit.sha;
    if (res.status !== 422 && res.status !== 409) throw new HttpError(502, "GitHub did not accept the upload.", `ref update ${res.status}`);
  }
  throw new HttpError(409, "GitHub was busy. Trying again.");
}

const UPLOADS_README = `Files Avigdor sent from yidisrael.com/upload (videos, PDF scans, pictures).
Each upload is in incoming/<id>/: part0001, part0002, ... (join them in order), info.txt (what the file is) and info.json.
index.txt has one line per upload: id, New York time, size, file name, description.
This branch is only storage; it is not the website.
`;

async function uploadFinish(request, env) {
  await requireEditor(request, env);
  const body = await request.json();
  const parts = Array.isArray(body.parts) ? body.parts : [];
  const size = Number(body.size);
  if (!parts.length || parts.length > 5000) throw new HttpError(400, "The upload has no pieces.");
  let total = 0;
  for (const p of parts) {
    if (!/^[0-9a-f]{40}$/.test(String(p.sha)) || !(Number(p.size) > 0)) throw new HttpError(400, "A piece was wrong. Please upload again.");
    total += Number(p.size);
  }
  if (!(size > 0) || total !== size) throw new HttpError(400, "Some pieces are missing. Please upload again.");
  const name = oneLine(body.name, 200) || "file";
  const description = String(body.description || "").replace(/\r/g, "").trim().slice(0, 4000);
  const type = oneLine(body.type, 80);
  const now = nyTime();
  const slug = name.replace(/\.[a-z0-9]{1,5}$/i, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "file";
  const id = `${now.compact}-${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const dir = `incoming/${id}`;
  const info = {
    id,
    description,
    file_name: name,
    type,
    size,
    uploaded_ny: `${now.date} ${now.time}`,
    parts: parts.map((p, i) => ({ file: `part${String(i + 1).padStart(4, "0")}`, size: Number(p.size), sha: p.sha })),
  };
  const infoTxt = `What it is:\n${description || "(nothing written)"}\n\nFile: ${name}\nSize: ${size} bytes (${(size / 1048576).toFixed(1)} MB)\nType: ${type || "?"}\nUploaded: ${now.date} ${now.time} New York time\nPieces: ${parts.length}\n`;
  const line = [id, `${now.date} ${now.time}`, `${(size / 1048576).toFixed(1)}MB`, name, oneLine(description, 300)].join("\t");
  await commitUploads(
    env,
    (indexText, fresh) => [
      ...info.parts.map((p) => ({ path: `${dir}/${p.file}`, mode: "100644", type: "blob", sha: p.sha })),
      { path: `${dir}/info.txt`, mode: "100644", type: "blob", content: infoTxt },
      { path: `${dir}/info.json`, mode: "100644", type: "blob", content: JSON.stringify(info, null, 2) + "\n" },
      { path: "index.txt", mode: "100644", type: "blob", content: (indexText.endsWith("\n") || !indexText ? indexText : indexText + "\n") + line + "\n" },
      ...(fresh ? [{ path: "README.txt", mode: "100644", type: "blob", content: UPLOADS_README }] : []),
    ],
    `Upload: ${name} [skip ci]`
  );
  return json({ ok: true, id });
}

function parseIndex(text) {
  return String(text || "").split("\n").filter(Boolean).map((l) => {
    const [id, time, size, name, description] = l.split("\t");
    return { id, time, size, name, description: description || "" };
  });
}

async function uploadList(request, env) {
  const url = new URL(request.url);
  if (!(configured(env) && isSiteHost(env, url.host) && (await signedIn(request, env)))) return json({ error: "Sign in first" }, 401);
  const refRes = await gh(env, `git/ref/heads/${UPLOAD_BRANCH}`, { raw: true });
  if (!refRes.ok) return json({ uploads: [] });
  const head = (await refRes.json()).object.sha;
  const index = await getFile(env, "index.txt", head);
  return json({ uploads: parseIndex(index && index.text).slice(-15).reverse() });
}

// takes an upload off the branch again (used to clear a test or a wrong upload)
async function uploadDelete(request, env) {
  await requireEditor(request, env);
  const body = await request.json();
  const id = String(body.id || "");
  if (!UPLOAD_ID.test(id)) throw new HttpError(400, "Unknown upload.");
  const refRes = await gh(env, `git/ref/heads/${UPLOAD_BRANCH}`, { raw: true });
  if (!refRes.ok) throw new HttpError(404, "Unknown upload.");
  const head = (await refRes.json()).object.sha;
  const listing = await gh(env, `contents/incoming/${id}?ref=${head}`, { raw: true });
  if (!listing.ok) throw new HttpError(404, "Unknown upload.");
  const files = (await listing.json()).filter((f) => f.type === "file").map((f) => f.path);
  await commitUploads(
    env,
    (indexText) => [
      ...files.map((path) => ({ path, mode: "100644", type: "blob", sha: null })),
      { path: "index.txt", mode: "100644", type: "blob", content: parseIndex(indexText).filter((u) => u.id !== id).map((u) => [u.id, u.time, u.size, u.name, u.description].join("\t") + "\n").join("") },
    ],
    `Remove upload ${id} [skip ci]`
  );
  return json({ ok: true });
}
