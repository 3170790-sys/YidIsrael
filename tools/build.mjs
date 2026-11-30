// Rebuilds every page of the site from its own content (between <!--content-->
// and <!--/content-->) plus site/site.json, and writes site/manifest.json.
// Run: node tools/build.mjs   (no packages needed)
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePage, pageInfo, renderPage, sortManifest, renderTheme, parseTheme, searchEntry, updateSearch, searchJson } from "./site.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(ROOT, "public");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (name.endsWith(".html")) out.push(full);
  }
  return out;
}

const site = JSON.parse(readFileSync(join(ROOT, "site/site.json"), "utf8"));
const pages = [];
for (const file of walk(PUBLIC)) {
  const path = relative(PUBLIC, file).split("\\").join("/");
  const html = readFileSync(file, "utf8");
  const parsed = parsePage(html);
  if (parsed) pages.push({ path, file, html, ...parsed });
}

const manifest = sortManifest(pages.map((p) => pageInfo(p.path, p.meta, p.content)));
let changed = 0;
for (const p of pages) {
  const out = renderPage(p.path, p.meta, p.content, { site, manifest });
  if (out !== p.html) {
    writeFileSync(p.file, out);
    changed++;
  }
}
writeFileSync(join(PUBLIC, "site/manifest.json"), JSON.stringify(manifest, null, 1) + "\n");

// the search page's index: every published news item, flash update and article
let search = [];
for (const p of pages) {
  const info = manifest.find((m) => m.path === p.path);
  search = updateSearch(search, info.url, searchEntry(info, p.content));
}
writeFileSync(join(PUBLIC, "site/search.json"), searchJson(search));

const themeFile = join(PUBLIC, "site/theme.css");
const theme = existsSync(themeFile) ? readFileSync(themeFile, "utf8") : "";
const themeOut = renderTheme(parseTheme(theme));
if (themeOut !== theme) writeFileSync(themeFile, themeOut);

console.log(`Built ${pages.length} pages (${changed} changed).`);
