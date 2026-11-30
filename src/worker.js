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
  pageInfo,
  renderPage,
  updateManifest,
  cleanHtml,
  cleanTheme,
  renderTheme,
  parseTheme,
  pathToUrl,
  normUrl,
  newPageContent,
  LIST_PAGES,
  esc,
  FONTS,
} from "../tools/site.mjs";

const SESSION_DAYS = 60;
const enc = new TextEncoder();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/edit" || url.pathname === "/edit/") return await loginPage(request, env);
      if (url.pathname === "/edit/try") return await startTry(request, env);
      if (url.pathname === "/edit/open") return await openPage(request, env);
      if (url.pathname.startsWith("/edit/raw/")) return await rawFile(request, env);
      if (url.pathname === "/api/login" && request.method === "POST") return await login(request, env);
      if (url.pathname === "/api/logout" && request.method === "POST") return await logout(request, env);
      if (url.pathname === "/api/save" && request.method === "POST") return await save(request, env);
      if (url.pathname === "/api/new" && request.method === "POST") return await createPage(request, env);
      if (url.pathname.startsWith("/edit/") || url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
      return env.ASSETS.fetch(request);
    } catch (err) {
      const status = err.status || 500;
      if (url.pathname.startsWith("/api/")) return json({ error: err.publicMessage || "עפעס איז נישט געגאנגען. פרובירט נאכאמאל." , detail: String(err.message || err) }, status);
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
  if (!sameOrigin(request)) throw new HttpError(403, "דאס קען מען נאר טון פונעם זייטל אליין.");
  if (!configured(env)) throw new HttpError(503, "דער עדיטאר איז נאך נישט אויפגעשטעלט, דעריבער קען מען נאך נישט שפארן.");
  if (!(await signedIn(request, env))) throw new HttpError(401, "איר זענט נישט אריינגעלאגט. גייט צו yidisrael.com/edit.");
  if (!isSiteHost(env, new URL(request.url).host)) throw new HttpError(403, "שפארן גייט נאר אויף yidisrael.com, נישט אויף א פרובע לינק.");
}

const validPagePath = (p) => typeof p === "string" && /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*\.html$/.test(p) && !p.includes("..");

// ---- GitHub -----------------------------------------------------------------

async function gh(env, path, { method = "GET", body, raw = false, accept } = {}) {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/${path}`, {
    method,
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
    if (res.status === 401 || res.status === 403) throw new HttpError(502, "GitHub האט נישט דערלויבט צו שרייבן. מען דארף אפשר א נייעם GitHub טאקען.", `${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
    throw new HttpError(res.status === 404 ? 404 : 502, "GitHub האט נישט געענטפערט ווי געהעריג. פרובירט נאכאמאל.", `${method} ${path}: ${res.status} ${text.slice(0, 200)}`);
  }
  return res.json();
}

function decodeBase64Text(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function getFile(env, path) {
  const res = await gh(env, `contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${encodeURIComponent(env.GITHUB_BRANCH)}`, { raw: true });
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, "GitHub האט נישט געענטפערט ווי געהעריג. פרובירט נאכאמאל.", `get ${path}: ${res.status}`);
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
    if (res.status !== 422 && res.status !== 409) throw new HttpError(502, "GitHub האט נישט אנגענומען די טוישונג.", `update ref: ${res.status}`);
  }
  throw new HttpError(409, "עמעצער אנדערש האט פונקט געטוישט דעם זייטל. פרובירט נאכאמאל.");
}

async function loadSite(env) {
  const [siteFile, manifestFile] = await Promise.all([getFile(env, "site/site.json"), getFile(env, "public/site/manifest.json")]);
  if (!siteFile) throw new HttpError(500, "site/site.json is missing in the repo.");
  return { site: JSON.parse(siteFile.text), manifest: manifestFile ? JSON.parse(manifestFile.text) : [] };
}

// ---- pages for the owner ------------------------------------------------------

const shell = (title, body) =>
  new Response(
    `<!doctype html><html lang="yi" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:18px/1.6 Arial,sans-serif;background:#f4f6fb;color:#062651;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;padding:28px;border-radius:14px;box-shadow:0 8px 30px #06265122;width:min(420px,calc(100% - 32px))}h1{font-size:1.5rem;margin:0 0 12px;color:#1538b0}input{width:100%;font:inherit;padding:10px 12px;border:1px solid #b9c3d8;border-radius:8px;box-sizing:border-box}button,.btn{display:inline-block;margin-top:14px;font:700 1rem Arial,sans-serif;background:#1538b0;color:#fff;border:0;border-radius:8px;padding:11px 18px;cursor:pointer;text-decoration:none}.muted{color:#4b5b78;font-size:.9rem}.err{color:#b00020}a{color:#1538b0}</style></head><body><main>${body}</main></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } }
  );

async function loginPage(request, env) {
  const url = new URL(request.url);
  const next = url.searchParams.get("next") || "/";
  const bad = url.searchParams.has("wrong");
  if (!configured(env)) {
    return shell(
      "עדיטאר",
      `<h1>דער עדיטאר איז נאך נישט אויפגעשטעלט</h1><p class="muted">ביז מען לייגט אריין דאס פאסווארט און דעם GitHub טאקען אין Cloudflare, קען מען פרובירן דעם עדיטאר, אבער מען קען נאך נישט שפארן.</p><a class="btn" href="/edit/try">פרובירט דעם עדיטאר</a>`
    );
  }
  if (await signedIn(request, env)) {
    return shell(
      "עדיטאר",
      `<h1>איר זענט אריינגעלאגט</h1><p class="muted">גייט צו יעדן בלאט אויפן זייטל און דריקט "✎ רעדאגירן" אונטן.</p><a class="btn" href="/">צום זייטל</a><form method="post" action="/api/logout"><button style="background:#4b5b78">ארויסלאגן</button></form>`
    );
  }
  return shell(
    "אריינלאגן",
    `<h1>אריינלאגן צום עדיטאר</h1>${bad ? '<p class="err">דאס פאסווארט איז נישט ריכטיג.</p>' : ""}<form method="post" action="/api/login"><input type="hidden" name="next" value="${esc(next)}"><label>פאסווארט<br><input type="password" name="password" autocomplete="current-password" required autofocus></label><button>אריין</button></form>`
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

function startTry(request, env) {
  if (configured(env) && isSiteHost(env, new URL(request.url).host)) return Response.redirect(new URL("/edit", request.url), 303);
  const headers = new Headers({ location: new URL("/", request.url).toString() });
  headers.append("set-cookie", "yi_editor=1; Path=/; Max-Age=86400; Secure; SameSite=Lax");
  return new Response(null, { status: 303, headers });
}

async function openPage(request, env) {
  const url = new URL(request.url);
  const path = url.searchParams.get("path") || "index.html";
  if (!validPagePath(path)) return new Response("Bad path", { status: 400 });
  const live = configured(env) && isSiteHost(env, url.host);
  let html, sha = "", manifest = [], mode;
  if (live) {
    if (!(await signedIn(request, env))) return Response.redirect(new URL("/edit?next=" + encodeURIComponent(url.pathname + url.search), request.url), 303);
    const file = await getFile(env, "public/" + path);
    if (!file) return new Response("Not found", { status: 404 });
    html = file.text;
    sha = file.sha;
    const m = await getFile(env, "public/site/manifest.json");
    manifest = m ? JSON.parse(m.text) : [];
    mode = "live";
  } else {
    const res = await env.ASSETS.fetch(new Request(new URL(pathToUrl(path), url)));
    if (!res.ok) return new Response("Not found", { status: 404 });
    html = await res.text();
    const m = await env.ASSETS.fetch(new Request(new URL("/site/manifest.json", url)));
    manifest = m.ok ? await m.json() : [];
    mode = "try";
  }
  if (!parsePage(html)) return new Response("This page can't be edited.", { status: 400 });
  // pictures saved a moment ago may not be on the live site yet
  if (live) html = html.replace(/(src|href)="\/(uploads\/[^"]+)"/g, '$1="/edit/raw/$2"');
  const boot = {
    mode,
    path,
    sha,
    articles: manifest.filter((p) => p.type === "article").map((p) => ({ url: p.url, title: p.title })),
    fonts: Object.keys(FONTS),
  };
  const inject = `<link rel="stylesheet" href="/editor/editor.css"><script>window.YI_EDIT=${JSON.stringify(boot).replace(/</g, "\\u003c")};</script><script src="/editor/editor.js" defer></script><meta name="robots" content="noindex">`;
  html = html.replace("</head>", inject + "</head>");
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
  if (!validPagePath(path)) throw new HttpError(400, "א פאלשער בלאט.");

  const files = Array.isArray(body.files) ? body.files : [];
  if (files.length > 20) throw new HttpError(400, "צו פיל בילדער אויף איינמאל. שפארט צווישנדורך.");
  const out = [];
  for (const f of files) {
    if (!FILE_PATH.test(f.path || "") || typeof f.data !== "string") throw new HttpError(400, "א פאלשע טעקע.");
    if (f.data.length > 6_000_000) throw new HttpError(400, "א בילד איז צו גרויס.");
    out.push({ path: "public/" + f.path, base64: f.data });
  }

  const page = await getFile(env, "public/" + path);
  if (!page) throw new HttpError(404, "דער בלאט איז נישט געפונען געווארן.");
  if (body.sha && page.sha !== body.sha) throw new HttpError(409, "דער בלאט איז געטוישט געווארן זינט איר האט אים געעפנט. מאכט א קאפי פון אייערע טוישונגען, לאדט אויף דעם בלאט נאכאמאל און פרובירט נאכאמאל.");
  const parsed = parsePage(page.text);
  if (!parsed) throw new HttpError(400, "דעם בלאט קען מען נישט רעדאגירן.");

  const { site, manifest: oldManifest } = await loadSite(env);
  let siteChanged = false;
  if (typeof body.header === "string" && body.header.trim()) {
    site.header = cleanHtml(fixRaw(body.header)).replace(/\saria-current="[^"]*"/g, "");
    siteChanged = true;
  }
  if (typeof body.footer === "string" && body.footer.trim()) {
    site.footer = cleanHtml(fixRaw(body.footer));
    siteChanged = true;
  }

  const meta = { ...parsed.meta };
  const m = body.meta || {};
  if (meta.type === "news" && /^\d{4}-\d{2}-\d{2}$/.test(m.date || "")) meta.date = m.date;
  if (meta.type === "news" && typeof m.article === "string") {
    if (m.article) meta.article = normUrl(m.article);
    else delete meta.article;
  }
  if (body.publish) delete meta.draft;

  const content = typeof body.content === "string" ? cleanHtml(fixRaw(body.content)) : parsed.content;
  let manifest = updateManifest(oldManifest, pageInfo(path, meta, content));
  const ctx = { site, manifest };
  out.push({ path: "public/" + path, text: renderPage(path, meta, content, ctx) });

  // the list pages show the newest items, so rebuild them too
  for (const lp of LIST_PAGES) {
    if (lp === path) continue;
    const f = await getFile(env, "public/" + lp);
    const p = f && parsePage(f.text);
    if (p) out.push({ path: "public/" + lp, text: renderPage(lp, p.meta, p.content, ctx) });
  }
  out.push({ path: "public/site/manifest.json", text: JSON.stringify(manifest, null, 1) + "\n" });
  if (siteChanged) out.push({ path: "site/site.json", text: JSON.stringify(site, null, 2) + "\n" });

  if (body.theme && typeof body.theme === "object") {
    const t = cleanTheme(body.theme);
    // keep fonts that were uploaded before
    const old = await getFile(env, "public/site/theme.css");
    const prev = parseTheme(old ? old.text : "");
    for (const f of prev.customFonts) if (!t.customFonts.some((c) => c.name === f.name)) t.customFonts.push(f);
    out.push({ path: "public/site/theme.css", text: renderTheme(t) });
  }

  const commit = await commitFiles(env, out, `Edit ${path} in the site editor`);
  const fresh = await getFile(env, "public/" + path);
  return json({ ok: true, commit, sha: fresh ? fresh.sha : "", url: pathToUrl(path), draft: !!meta.draft });
}

function todayNY() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts; // YYYY-MM-DD
}

async function createPage(request, env) {
  await requireEditor(request, env);
  const body = await request.json();
  const type = body.type === "article" ? "article" : "news";
  let slug = String(body.slug || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  const date = todayNY();
  if (!slug) slug = type === "news" ? "news" : "article";
  const { site, manifest } = await loadSite(env);
  let path;
  for (let i = 1; i < 50; i++) {
    const base = type === "news" ? `news/${slug}${i > 1 ? "-" + i : ""}-${date}.html` : `${slug}${i > 1 ? "-" + i : ""}.html`;
    if (manifest.some((p) => p.path === base)) continue;
    if (await getFile(env, "public/" + base)) continue;
    path = base;
    break;
  }
  if (!path) throw new HttpError(409, "קען נישט מאכן א נאמען פארן בלאט. פרובירט א אנדער נאמען.");
  const n = Math.max(0, ...manifest.filter((p) => p.type === type).map((p) => p.n || 0)) + 1;
  const meta = { type, n, draft: true, ...(type === "news" ? { date } : {}) };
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
