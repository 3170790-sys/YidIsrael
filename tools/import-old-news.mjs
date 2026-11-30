// Converts news pages written in the old hand-made format into the new format,
// keeping every word as it was. Pages already in the new format are left alone.
//
//   node tools/import-old-news.mjs [old-news-list.html]
//
// The optional file is an old-format news.html; its order decides which news
// item is newest. Without it, items are ordered by their date.
// Run `node tools/build.mjs` afterwards.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { metaComment, parsePage } from "./site.mjs";

const P = fileURLToPath(new URL("../public/", import.meta.url));
const mainOf = (h) => (/<main\b[^>]*>([\s\S]*?)<\/main>/.exec(h) || [, ""])[1];

const fixLinks = (s) => s.replace(/href="\/guides\.html"/g, 'href="/articles"').replace(/href="(\/[^"]*?)\.html"/g, 'href="$1"');
const paras = (s) =>
  s.replace(/<p>([\s\S]*?)<\/p>/g, (all, inner) =>
    inner.includes("\n") ? inner.split(/\n\s*\n/).map((x) => "<p>" + x.trim().replace(/\n/g, "<br>") + "</p>").join("\n") : all);
const slots = (s) =>
  s.replace(/<figure class="news-figure">([\s\S]*?)<\/figure>/g, (a, inner) => `<figure class="pic lead" style="width:100%">${inner}</figure>`).replace(/<div class="site-image-slot"[^>]*>\s*<figure>([\s\S]*?)<\/figure>\s*<\/div>/g, (a, inner) => `<figure class="pic" style="width:100%">${inner.replace(/ fetchpriority="high"/, "")}</figure>`);
const intro = (s) =>
  s.replace(/<header class="intro">([\s\S]*?)<\/header>/, (a, inner) => inner.replace(/<time[^>]*>[\s\S]*?<\/time>/, "").replace(/<\/h1>\s*<p>/, '</h1>\n<p class="dek">'));
const tidy = (s) =>
  fixLinks(paras(s)).replace(/></g, ">\n<").replace(/<(a|strong|em|b|i|span|time)\b([^>]*)>\n/g, "<$1$2>")
    .replace(/\n<\/(a|strong|em|b|i|span|time|figcaption|li|h1|h2|h3|p)>/g, "</$1>").replace(/>\n<(a|strong|em|b|i|span|br)\b/g, "><$1")
    .replace(/<\/(a|strong|em|b|i|span)>\n/g, "</$1>").trim();

const listFile = process.argv[2];
const order = listFile ? [...mainOf(readFileSync(listFile, "utf8")).matchAll(/href="\/news\/([^"]+?)(?:\.html)?"/g)].map((m) => m[1].replace(/\.html$/, "") + ".html") : [];

const pages = readdirSync(P + "news").filter((f) => f.endsWith(".html"));
const existing = pages.map((f) => parsePage(readFileSync(P + "news/" + f, "utf8"))).filter(Boolean);
let maxN = Math.max(0, ...existing.map((p) => p.meta.n || 0));

const old = [];
for (const f of pages) {
  const h = readFileSync(P + "news/" + f, "utf8");
  if (parsePage(h)) continue;
  let m = mainOf(h);
  if (!m) { console.warn("skipped (no <main>):", f); continue; }
  const date = (/<time datetime="([^"]+)"/.exec(m) || [, (/(\d{4}-\d\d-\d\d)\.html$/.exec(f) || [])[1]])[1];
  const rel = /<p class="related"><a href="([^"]+)"/.exec(m);
  m = m.replace(/<div class="back">[\s\S]*?<\/div>/, "").replace(/<p class="related">[\s\S]*?<\/p>/, "");
  m = intro(m).replace(/<div class="news-body">([\s\S]*?)<\/div>/, "$1");
  const meta = { type: "news", date: String(date || "").slice(0, 10) };
  if (rel) meta.article = rel[1].replace(/\.html$/, "");
  old.push({ f, meta, content: tidy(slots(m)) });
}
// oldest first, so the newest gets the highest number
old.sort((a, b) => {
  const ia = order.indexOf(a.f), ib = order.indexOf(b.f);
  if (ia >= 0 && ib >= 0) return ib - ia;
  return String(a.meta.date).localeCompare(String(b.meta.date));
});
for (const p of old) {
  p.meta.n = ++maxN;
  writeFileSync(P + "news/" + p.f, `<!doctype html>\n<html>\n<head>\n${metaComment(p.meta)}\n</head>\n<body>\n<!--content-->\n${p.content}\n<!--/content-->\n</body>\n</html>\n`);
}
console.log(`Converted ${old.length} old news page(s).`);
