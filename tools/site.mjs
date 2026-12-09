// Shared site logic: reading pages, building the list of pages, and rendering
// every page from its own content. Used by tools/build.mjs (Node) and by the
// editor Worker (src/worker.js), so it must not use any Node-only APIs.

export const SITE_URL = "https://yidisrael.com";

const MONTHS = ["יאנואר", "פעברואר", "מערץ", "אפריל", "מיי", "יוני", "יולי", "אויגוסט", "סעפטעמבער", "אקטאבער", "נאוועמבער", "דעצעמבער"];

// the two sides a cartoon can come from
export const SIDES = { right: "פון רעכטס", left: "פון לינקס" };
export const isSide = (v) => v === "right" || v === "left";

export const LABELS = {
  news: "נייעס",
  latestNews: "לעצטע נייעס",
  allNews: "אלע נייעס",
  articles: "ארטיקלען",
  article: "ארטיקל",
  allArticles: "אלע ארטיקלען",
  readMore: "לייען מער",
  newsAboutThis: "נייעס וועגן דעם",
  skip: "גיי צום אינהאלט",
  theme: "ליכטיג אדער טונקל",
  join: "קומט אריין אין די וואטסעפ גרופע",
  flash: "בליץ נייעס",
  allFlash: "אלע בליץ נייעס",
  back: "צוריק",
  search: "זוכן",
  searchPlaceholder: "זוכט א נאמען אדער ווערטער",
  folder: "פאלדער",
  folders: "פאלדערס",
  otherArticles: "אנדערע ארטיקלען",
  part: (i, n) => `טייל ${i} פון ${n}`,
  count: (n) => (n === 1 ? "1 ארטיקל" : `${n} ארטיקלען`),
  nextPart: "דער קומענדיגער טייל",
  prevPart: "דער פריערדיגער טייל",
  startReading: "הייב אן ליינען",
  markRead: "איך האב עס געליינט",
  isRead: "דו האסט עס געליינט",
  notDone: "נאך נישט פארטיג",
  notDoneLong: "דער פאלדער איז נאך נישט פארטיג. עס קומען נאך ארטיקלען.",
  video: "ווידעא",
  cartoons: "קאריקאטורן",
  cartoon: "קאריקאטור",
  noCartoons: "עס זענען נאך נישט קיין קאריקאטורן. באלד קומען די ערשטע.",
  readTip: "ווען דו ענדיגסט א ארטיקל, דריק אונטן אויף „איך האב עס געליינט“, און דא וועסטו זען וויפיל דו האסט שוין געליינט.",
};

// short form of a long text, cut at a word, for titles and side lists
export const cutWords = (t, max) => (t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[\s,.:;\-–]+$/, "") + "…" : t);

// "2026-11-29" -> "29 נאוועמבער 2026", "2026-11-29T18:34" -> "29 נאוועמבער 2026 · 6:34 PM"
export function fmtTime(iso) {
  const t = /T(\d{2}):(\d{2})/.exec(iso || "");
  if (!t) return "";
  const h = Number(t[1]);
  return `${h % 12 || 12}:${t[2]} ${h < 12 ? "AM" : "PM"}`;
}
export function fmtDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "");
  if (!m) return "";
  const day = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  const time = fmtTime(iso);
  return time ? `${day} · ${time}` : day;
}
export const isDate = (v) => /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(String(v || ""));

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENT[e.toLowerCase()] ?? all;
  });
}

export const stripTags = (html) => decodeEntities(String(html).replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

export function attr(tag, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return m ? decodeEntities(m[2] ?? m[3] ?? "") : "";
}

// "index.html" -> "/", "news/a-2026-11-29.html" -> "/news/a-2026-11-29"
export function pathToUrl(path) {
  if (path === "index.html") return "/";
  return "/" + path.replace(/\.html$/, "").replace(/(^|\/)index$/, "$1");
}

export const normUrl = (u) => {
  let s = String(u || "").trim().replace(/^https?:\/\/(www\.)?yidisrael\.com/i, "");
  s = s.replace(/[?#].*$/, "").replace(/\.html$/, "").replace(/\/index$/, "/");
  return s || "/";
};

// ---- page files -----------------------------------------------------------

export function parsePage(html) {
  const m = /<!--meta (\{[\s\S]*?\})\s*-->/.exec(html);
  const c = /<!--content-->([\s\S]*?)<!--\/content-->/.exec(html);
  if (!m || !c) return null;
  return { meta: JSON.parse(m[1]), content: c[1].trim() };
}

export const metaComment = (meta) =>
  "<!--meta " + JSON.stringify(meta).replace(/--/g, "-\\u002d").replace(/</g, "\\u003c").replace(/>/g, "\\u003e") + " -->";

export function pageInfo(path, meta, content) {
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(content);
  const afterH1 = h1 ? content.slice(h1.index + h1[0].length) : content;
  const flashText = meta.flash ? stripTags(afterH1.replace(/<figure\b[\s\S]*?<\/figure>/gi, " ")).replace(/\s+/g, " ").trim() : "";
  // a flash update's heading is just the label, so its title is the start of its text
  const title = meta.title || (flashText ? cutWords(flashText, 90) : h1 ? stripTags(h1[1]) : "");
  const dekM = /<p\b[^>]*class="[^"]*\bdek\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(content) || /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(afterH1);
  const img = (content.match(/<img\b[^>]*>/gi) || []).map((t) => [t]).find((m) => !/data-placeholder/i.test(m[0]));
  // a video's own picture (saved by the editor), when the page has no picture
  const poster = (content.match(/<figure\b[^>]*>/gi) || []).map((t) => attr(t, "data-poster")).find((p) => /^\/uploads\/[\w\/.-]+\.(jpg|jpeg|png|webp)$/i.test(p) && !p.includes(".."));
  return {
    path,
    url: pathToUrl(path),
    type: meta.type || "page",
    title,
    dek: meta.description || (dekM ? stripTags(dekM[1]) : ""),
    date: meta.date || "",
    n: meta.n || 0,
    image: img ? attr(img[0], "src") : poster || "",
    imageAlt: img ? attr(img[0], "alt") : "",
    article: meta.article ? normUrl(meta.article) : "",
    ...(meta.type === "folder" ? { articles: folderUrls(meta.articles), ...(meta.inProgress ? { inProgress: true } : {}) } : {}),
    ...(meta.type === "cartoon" ? cartoonParts(content) : {}),
    ...(meta.type === "cartoon" && isSide(meta.side) ? { side: meta.side } : {}),
    ...videoParts(content),
    draft: !!meta.draft,
    flash: !!meta.flash,
    ...(meta.flash ? { text: flashText.slice(0, 700) } : {}),
  };
}

// the videos on a page: "video" for the label, and the Google Drive ones, which play
// through /api/video/<id> (only ids listed here are played, so it is not open to any file)
export const driveIds = (content) =>
  [...new Set([...String(content).matchAll(/<iframe\b[^>]*\ssrc="https:\/\/drive\.google\.com\/file\/d\/([\w-]{10,100})\/preview/gi)].map((m) => m[1]))];
function videoParts(content) {
  if (!/<figure\b[^>]*class="[^"]*\bvideo\b/i.test(content)) return {};
  const ids = driveIds(content).slice(0, 10);
  return { video: true, ...(ids.length ? { driveVideos: ids } : {}) };
}

// a cartoon's credit (the small line under its picture) and its explanation, for the cartoons page
function cartoonParts(content) {
  const cap = /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i.exec(content);
  const rest = content.replace(/<h1\b[\s\S]*?<\/h1>/i, " ").replace(/<figure\b[\s\S]*?<\/figure>/gi, " ");
  const paras = (rest.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []).map(stripTags).filter(Boolean);
  return { credit: cap ? stripTags(cap[1]).slice(0, 200) : "", text: paras.join("\n").slice(0, 1200) };
}

// the article addresses in a folder, cleaned, in order, each once
export const folderUrls = (list) => [...new Set((Array.isArray(list) ? list : []).map(normUrl).filter((u) => u !== "/"))].slice(0, 40);

const byNewest = (a, b) => (b.date || "").localeCompare(a.date || "") || (b.n || 0) - (a.n || 0);

export function sortManifest(list) {
  const order = { home: 0, "news-list": 1, "flash-list": 1, "article-list": 2, "cartoon-list": 2, search: 2, news: 3, cartoon: 3, folder: 4, article: 5, page: 6 };
  return [...list].sort((a, b) => (order[a.type] ?? 9) - (order[b.type] ?? 9) || byNewest(a, b) || a.path.localeCompare(b.path));
}

// "news" is the regular news; flash updates (meta.flash) are listed on their own.
export const newsOf = (manifest) => manifest.filter((p) => p.type === "news" && !p.draft && !p.flash).sort(byNewest);
export const flashOf = (manifest) => manifest.filter((p) => p.type === "news" && !p.draft && p.flash).sort(byNewest);
export const cartoonsOf = (manifest) => manifest.filter((p) => p.type === "cartoon" && !p.draft).sort(byNewest);
export const articlesOf = (manifest) => manifest.filter((p) => p.type === "article" && !p.draft).sort((a, b) => (a.n || 0) - (b.n || 0) || a.path.localeCompare(b.path));
// folders, in order of n (folder 1 first)
export const foldersOf = (manifest) => manifest.filter((p) => p.type === "folder" && !p.draft).sort((a, b) => (a.n || 0) - (b.n || 0) || a.path.localeCompare(b.path));
// the articles of one folder, in its order (drafts left out, except the page being shown)
export const folderMembers = (folder, manifest, path = "") =>
  (folder.articles || []).map((u) => manifest.find((p) => p.url === u && p.type === "article")).filter((p) => p && (!p.draft || p.path === path));
// the folder an article is in (the first one, if it is in more)
export const folderOfArticle = (url, manifest) =>
  manifest.filter((p) => p.type === "folder" && !p.draft).sort((a, b) => (a.n || 0) - (b.n || 0)).find((f) => (f.articles || []).includes(url));

// ---- theme ---------------------------------------------------------------

export const FONTS = {
  "Fb Trumpeldor": { files: [["/user-fonts/font-b33d569ef7b5f9fae4033159623f3a231846a162b64f6b082bccedf0f9e5eeb2", "opentype", 400]] },
  Shabtai: {
    files: [
      ["/user-fonts/font-288eeeb070c3880d6ffc0caf8fcc558502b890e7c41ce776c936bf6400a06d89", "opentype", 400],
      ["/user-fonts/font-424d652c72e6f604dcdc01143e99ed5358326906b090620efb07a58a46ffe3ee", "opentype", 700],
    ],
  },
  "November H": {
    files: [
      ["/user-fonts/font-bb83b8e95a556a3ba3ce3fc4c974c02b644c0ff853ba1ae66148cf63912affbd", "opentype", 400],
      ["/user-fonts/font-f6ee255b5b4c46450292140331e9973326a15f417074e87d7c072746086cbd1f", "opentype", 700],
    ],
  },
  Heebo: { builtIn: true },
  Rubik: { builtIn: true },
  "Noto Serif Hebrew": { builtIn: true },
  "Noto Sans Hebrew": { builtIn: true },
  Arial: { builtIn: true },
};

export const DEFAULT_THEME = {
  headingFont: "Fb Trumpeldor",
  bodyFont: "Noto Sans Hebrew",
  menuFont: "Shabtai",
  textSize: 16,
  storySize: 106,
  headlineSize: 100,
  menuSize: 100,
  headingWeight: 400,
  light: { paper: "#ffffff", surface: "#f4f6fb", ink: "#062651", muted: "#4b5b78", heading: "#1538b0", accent: "#e1b34d", link: "#1538b0", line: "#dde3ee", header: "#ffffff", headerText: "#062651" },
  dark: { paper: "#0c1424", surface: "#16213a", ink: "#e8edf7", muted: "#a7b3cc", heading: "#9db8ff", accent: "#e1b34d", link: "#9db8ff", line: "#2a3858", header: "#0c1424", headerText: "#e8edf7" },
  customFonts: [],
};

export const COLOR_KEYS = ["paper", "surface", "ink", "muted", "heading", "accent", "link", "line", "header", "headerText"];
// percent sizes the editor can change, with their limits
export const SIZE_KEYS = { storySize: [80, 180], headlineSize: [60, 160], menuSize: [70, 160] };
const isColor = (v) => /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v);
const isFontName = (v) => /^[\p{L}\p{N} ._-]{1,60}$/u.test(v);

export function cleanTheme(input) {
  const t = structuredClone(DEFAULT_THEME);
  if (!input || typeof input !== "object") return t;
  const custom = Array.isArray(input.customFonts) ? input.customFonts : [];
  t.customFonts = custom
    .filter((f) => f && isFontName(f.name) && /^\/fonts\/custom\/[a-z0-9._-]+\.(woff2|woff|otf|ttf)$/i.test(f.file))
    .slice(0, 30)
    .map((f) => ({ name: f.name, file: f.file, weight: [400, 700].includes(Number(f.weight)) ? Number(f.weight) : 400 }));
  const known = (n) => FONTS[n] || t.customFonts.some((f) => f.name === n);
  if (known(input.headingFont)) t.headingFont = input.headingFont;
  if (known(input.bodyFont)) t.bodyFont = input.bodyFont;
  if (known(input.menuFont)) t.menuFont = input.menuFont;
  const size = Number(input.textSize);
  if (size >= 12 && size <= 26) t.textSize = Math.round(size);
  for (const [k, [lo, hi]] of Object.entries(SIZE_KEYS)) {
    const v = Number(input[k]);
    if (v >= lo && v <= hi) t[k] = Math.round(v);
  }
  if ([300, 400, 500, 600, 700, 800].includes(Number(input.headingWeight))) t.headingWeight = Number(input.headingWeight);
  for (const mode of ["light", "dark"]) for (const k of COLOR_KEYS) if (isColor(input[mode]?.[k])) t[mode][k] = input[mode][k];
  return t;
}

const fontStack = (name) => `"${name}", "Heebo", Arial, sans-serif`;

export function renderTheme(theme) {
  const t = cleanTheme(theme);
  const faces = [];
  for (const [name, f] of Object.entries(FONTS)) {
    for (const [src, format, weight] of f.files || []) faces.push(`@font-face{font-family:"${name}";src:url("${src}") format("${format}");font-weight:${weight};font-display:swap}`);
  }
  for (const f of t.customFonts) {
    const fmt = { woff2: "woff2", woff: "woff", otf: "opentype", ttf: "truetype" }[f.file.split(".").pop().toLowerCase()];
    faces.push(`@font-face{font-family:"${f.name}";src:url("${f.file}") format("${fmt}");font-weight:${f.weight};font-display:swap}`);
  }
  const vars = (c) => COLOR_KEYS.map((k) => `--${k.replace(/[A-Z]/g, (x) => "-" + x.toLowerCase())}:${c[k]};`).join("");
  return [
    `/*theme ${JSON.stringify(t)} */`,
    "/* This file is written by the site editor. Colors and fonts for the whole site. */",
    ...faces,
    `:root{--font-body:${fontStack(t.bodyFont)};--font-head:${fontStack(t.headingFont)};--font-menu:${fontStack(t.menuFont)};--text-size:${t.textSize}px;--story-size:${t.storySize / 100}rem;--head-scale:${t.headlineSize / 100};--menu-size:${t.menuSize / 100}rem;--heading-weight:${t.headingWeight};color-scheme:light;${vars(t.light)}}`,
    `:root[data-theme="dark"]{color-scheme:dark;${vars(t.dark)}}`,
    "",
  ].join("\n");
}

export function parseTheme(css) {
  const m = /\/\*theme (\{[\s\S]*?\}) \*\//.exec(css || "");
  try {
    return cleanTheme(m ? JSON.parse(m[1]) : null);
  } catch {
    return cleanTheme(null);
  }
}

// ---- cleaning HTML that comes from the editor ------------------------------

const VIDEO_SRC = /^https:\/\/(www\.youtube-nocookie\.com\/embed\/[\w-]+|www\.youtube\.com\/embed\/[\w-]+|player\.vimeo\.com\/video\/\d+|drive\.google\.com\/file\/d\/[\w-]+\/preview)(\?[\w=&;.-]*)?$/;

export function cleanHtml(html) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|template|noscript|textarea|select|object|embed|form|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<\/?(script|style|template|noscript|textarea|select|object|embed|form|input|button|link|meta|base|frame|frameset|svg|math|html|head|body)\b[^>]*>/gi, "");
  s = s.replace(/<iframe\b[^>]*>(?:\s*<\/iframe\s*>)?/gi, (tag) => {
    const src = attr(tag, "src");
    if (!VIDEO_SRC.test(src)) return "";
    return `<iframe src="${esc(src)}" title="${esc(attr(tag, "title") || "video")}" loading="lazy" allow="autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  });
  s = s.replace(/<([a-z][a-z0-9]*)\b([^>]*)>/gi, (all, tag, rest) => {
    if (tag.toLowerCase() === "iframe") return all;
    const kept = [];
    const re = /([^\s"'=<>\/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g;
    let m;
    while ((m = re.exec(rest))) {
      const name = m[1].toLowerCase();
      let val = m[2] ?? "";
      if (/^["']/.test(val)) val = val.slice(1, -1);
      val = decodeEntities(val);
      if (name.startsWith("on") || ["srcdoc", "formaction", "contenteditable", "draggable", "spellcheck", "autofocus"].includes(name)) continue;
      if (!/^[a-z][a-z0-9:-]*$/.test(name)) continue;
      if (["href", "src", "xlink:href", "action", "poster", "cite"].includes(name)) {
        const v = val.replace(/[\u0000-\u0020]/g, "").toLowerCase();
        if (/^(javascript|vbscript|data|blob):/.test(v)) continue;
      }
      if (name === "style" && /expression|url\s*\(|@import|behavior/i.test(val)) continue;
      if (name === "class") val = val.split(/\s+/).filter((c) => c && !c.startsWith("yi-")).join(" ");
      if (name === "class" && !val) continue;
      kept.push(m[2] === undefined ? name : `${name}="${esc(val)}"`);
    }
    return `<${tag}${kept.length ? " " + kept.join(" ") : ""}>`;
  });
  return s.trim();
}

// ---- rendering -------------------------------------------------------------

const THEME_BOOT =
  "(function(){try{var t=localStorage.getItem('yi-theme');if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.setAttribute('data-theme',t)}catch(e){}})();";

const absUrl = (u) => (/^https?:\/\//.test(u) ? u : SITE_URL + (u.startsWith("/") ? u : "/" + u));

function headHtml(path, meta, info, site) {
  const isHome = path === "index.html";
  const title = isHome || !info.title ? site.name : `${info.title} | ${site.name}`;
  const desc = isHome ? site.description : info.dek || site.description;
  const ownImage = !isHome && info.image;
  const image = ownImage ? absUrl(info.image) : SITE_URL + site.shareImage;
  const ogTitle = isHome ? site.name : info.title || site.name;
  const lines = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(SITE_URL + info.url)}">`,
    `<meta property="og:site_name" content="${esc(site.name)}">`,
    `<meta property="og:type" content="${meta.type === "news" || meta.type === "article" ? "article" : "website"}">`,
    `<meta property="og:title" content="${esc(ogTitle)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(SITE_URL + info.url)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    ...(ownImage ? [] : ['<meta property="og:image:width" content="1200">', '<meta property="og:image:height" content="630">']),
    `<meta property="og:image:alt" content="${esc(ownImage ? info.imageAlt || info.title : site.shareImageAlt)}">`,
    `<meta property="og:locale" content="yi">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(ogTitle)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    ...(meta.draft ? ['<meta name="robots" content="noindex">'] : []),
    `<meta name="yi:path" content="${esc(path)}">`,
    `<link rel="icon" href="${esc(site.icon)}">`,
    `<link rel="apple-touch-icon" href="${esc(site.icon)}">`,
    '<link rel="stylesheet" href="/style.css">',
    '<link rel="stylesheet" href="/site/theme.css">',
    `<script>${THEME_BOOT}</script>`,
    '<script src="/site/site.js" defer></script>',
    // a page with its own tool (like the vote calculator on /vote) loads its files
    ...(meta.tool === "vote" ? ['<link rel="stylesheet" href="/assets/vote/vote.css?v=3">', '<script src="/assets/vote/vote.js?v=3" defer></script>'] : []),
  ];
  if (meta.date && meta.type === "news") lines.push(`<meta property="article:published_time" content="${esc(meta.date)}">`);
  return lines.join("\n");
}

const SUN = '<svg class="i-sun" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></g></svg>';
const SEARCH_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
const MOON = '<svg class="i-moon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z"/></svg>';

function sectionOf(type, path) {
  if (path === "who.html" || path.startsWith("who/")) return "/who";
  if (path === "vote.html") return "/vote";
  if (type === "flash-list") return "/flash";
  if (type === "news" || type === "news-list") return "/news";
  if (type === "article" || type === "article-list" || type === "folder") return "/articles";
  if (type === "cartoon" || type === "cartoon-list") return "/cartoons";
  if (type === "home") return "/";
  return "";
}

function markCurrent(nav, section) {
  let s = nav.replace(/\saria-current="[^"]*"/g, "");
  if (!section) return s;
  return s.replace(/<a\b([^>]*)>/gi, (tag, rest) => {
    const href = attr(tag, "href");
    return href && normUrl(href) === section ? `<a${rest} aria-current="page">` : tag;
  });
}

const headerHtml = (site, type, path) =>
  `<header class="mast"><div class="wrap mast-inner"><div class="mast-part" data-part="header">\n${markCurrent(site.header, sectionOf(type, path))}\n</div><form class="site-search" action="/search" role="search"><input type="search" name="q" placeholder="${LABELS.searchPlaceholder}" aria-label="${LABELS.search}" enterkeyhint="search"><button type="submit" aria-label="${LABELS.search}" title="${LABELS.search}">${SEARCH_ICON}</button></form><button class="theme-toggle" type="button" aria-label="${LABELS.theme}" title="${LABELS.theme}">${SUN}${MOON}</button></div></header>`;

const footerHtml = (site) => `<footer class="site-footer"><div class="wrap footer" data-part="footer">\n${site.footer}\n</div></footer>`;

const contentBlock = (cls, content) => `<div class="${cls}" data-editable="content">\n<!--content-->\n${content}\n<!--/content-->\n</div>`;

const timeTag = (d) => (d ? `<time datetime="${esc(d)}">${esc(fmtDate(d))}</time>` : "");

const PLAY_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l11-6.5z"/></svg>';
// the "video" label, on a picture (badge) or in a line of text (tag)
const videoBadge = (it) => (it.video ? `<span class="vid-badge">${PLAY_ICON}${LABELS.video}</span>` : "");
const videoTag = (it) => (it.video ? `<span class="vid-tag">${PLAY_ICON}${LABELS.video}</span>` : "");

function thumb(it, label) {
  if (it.image) return `<span class="thumb"><img src="${esc(it.image)}" alt="${esc(it.imageAlt)}" loading="lazy">${videoBadge(it)}</span>`;
  return `<span class="thumb thumb-empty" aria-hidden="true"><span>${esc(label)}</span>${videoBadge(it)}</span>`;
}

// a post or article with no picture shows no picture box at all, just its date, headline and text
const picOnly = (it) => (it.image ? thumb(it) : "");
const noPic = (it) => (it.image ? "" : " no-pic");

function newsCard(it, lead = false) {
  return `<article class="ncard${lead ? " ncard-lead" : ""}${noPic(it)}"><a href="${esc(it.url)}">${picOnly(it)}<span class="ncard-text">${timeTag(it.date)}${it.image ? "" : videoTag(it)}<h3>${esc(it.title)}</h3>${it.dek ? `<p>${esc(it.dek)}</p>` : ""}</span></a></article>`;
}

function miniItem(it, label) {
  return `<li${it.image ? "" : ' class="no-pic"'}><a href="${esc(it.url)}">${picOnly(it)}<span class="mini-text"><strong>${esc(it.title)}</strong>${it.date ? timeTag(it.date) : ""}${videoTag(it)}</span></a></li>`;
}

function articleCard(it) {
  return `<article class="acard${noPic(it)}" data-read-url="${esc(it.url)}"><a href="${esc(it.url)}">${picOnly(it)}${TICK}<span class="acard-text"><h3>${esc(it.title)}</h3>${it.dek ? `<p>${esc(it.dek)}</p>` : ""}</span></a></article>`;
}

// ---- folders and reading progress ----
// The numbers "you read 2 of 5" and the ticks are filled in by /site/site.js,
// from what this browser marked as read (kept only in the reader's own browser).
const FOLDER_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M3 6.5A2.5 2.5 0 0 1 5.5 4h4.2l2 2.2h6.8A2.5 2.5 0 0 1 21 8.7v8.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/></svg>';
const notDoneBadge = (f) => (f.inProgress ? `<span class="not-done">${LABELS.notDone}</span>` : "");
const TICK = '<span class="read-tick" aria-hidden="true"></span>';
const urlsAttr = (members) => esc(JSON.stringify(members.map((m) => m.url)));
const progress = (members) =>
  `<span class="read-progress" data-folder-urls="${urlsAttr(members)}"><span class="read-count">${esc(LABELS.count(members.length))}</span><span class="read-bar"><i></i></span></span>`;

function folderCard(f, manifest) {
  const members = folderMembers(f, manifest);
  return `<article class="fcard"><a href="${esc(f.url)}">${thumb(f, LABELS.folder)}<span class="fcard-text"><span class="fcard-label">${FOLDER_ICON}${LABELS.folder} · ${esc(LABELS.count(members.length))}${notDoneBadge(f)}</span><h3>${esc(f.title)}</h3>${f.dek ? `<p>${esc(f.dek)}</p>` : ""}${progress(members)}</span></a></article>`;
}

function folderMini(f, manifest) {
  const members = folderMembers(f, manifest);
  return `<li class="mini-folder"><a href="${esc(f.url)}">${thumb(f, LABELS.folder)}<span class="mini-text"><strong>${esc(f.title)}</strong><span class="mini-count">${FOLDER_ICON}${esc(LABELS.count(members.length))}${notDoneBadge(f)}</span></span></a></li>`;
}

// the list of a folder's articles, with ticks; "here" marks the article being read
function folderList(members, here = "") {
  return `<ol class="folder-list">${members
    .map((m, i) => `<li data-read-url="${esc(m.url)}"${m.url === here ? ' class="here" aria-current="page"' : ""}><a href="${esc(m.url)}"><span class="fl-n">${i + 1}</span>${thumb(m, LABELS.article)}<span class="fl-text"><strong>${esc(m.title)}</strong>${m.dek && !here ? `<span>${esc(m.dek)}</span>` : ""}</span>${TICK}</a></li>`)
    .join("")}</ol>`;
}

// the box under an article that is in a folder: all its parts, and the next one
function folderBox(folder, members, url) {
  const i = members.findIndex((m) => m.url === url);
  const prev = members[i - 1];
  const next = members[i + 1];
  const nav = prev || next
    ? `<div class="fb-nav">${prev ? `<a class="fb-prev" href="${esc(prev.url)}"><span>${LABELS.prevPart}</span><strong>${esc(prev.title)}</strong></a>` : "<span></span>"}${next ? `<a class="fb-next" href="${esc(next.url)}"><span>${LABELS.nextPart}</span><strong>${esc(next.title)}</strong></a>` : ""}</div>`
    : "";
  return `<section class="folder-box" aria-label="${esc(folder.title)}">${nav}<div class="fb-head"><a href="${esc(folder.url)}">${FOLDER_ICON}<strong>${esc(folder.title)}</strong>${notDoneBadge(folder)}</a>${progress(members)}</div>${folderList(members, url)}</section>`;
}

const readButton = (url) =>
  `<button class="read-mark" type="button" data-read-toggle="${esc(url)}" aria-pressed="false"><span class="rm-box" aria-hidden="true"></span><span class="rm-off">${LABELS.markRead}</span><span class="rm-on">${LABELS.isRead}</span></button>`;

// which side a cartoon comes from: a small colored circle and a word (blue = right, red = left)
const sideTag = (side) => (isSide(side) ? `<span class="lean lean-${side}"><i aria-hidden="true"></i>${SIDES[side]}</span>` : "");
const sideLegend = () => `<p class="lean-legend">${sideTag("right")}${sideTag("left")}</p>`;

// one cartoon on the cartoons page: the picture, the credit small under it, and the explanation
function cartoonItem(c) {
  const pic = c.image
    ? `<a class="cartoon-pic" href="${esc(c.url)}"><img src="${esc(c.image)}" alt="${esc(c.imageAlt || c.title)}" loading="lazy"></a>`
    : "";
  const text = (c.text || "").split("\n").filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join("");
  return `<article class="cartoon"><div class="cartoon-head"><div class="cartoon-meta">${timeTag(c.date)}${sideTag(c.side)}</div><h2><a href="${esc(c.url)}">${esc(c.title)}</a></h2></div>${pic}${c.credit ? `<p class="cartoon-credit">${esc(c.credit)}</p>` : ""}${text ? `<div class="cartoon-text">${text}</div>` : ""}</article>`;
}

const joinButton = (site) =>
  `<a class="whatsapp-join" href="${esc(site.whatsapp)}"><img src="/assets/whatsapp.svg" width="22" height="22" alt="">${LABELS.join}</a>`;

function flashItem(it, full = false) {
  const text = it.text || (it.dek && it.dek !== it.title ? it.dek : it.title);
  const cut = !full && text.length > 400;
  return `<li><a href="${esc(it.url)}">${timeTag(it.date)}<span>${videoTag(it)}${esc(cut ? cutWords(text, 380) : text)}</span>${cut ? `<em class="more">${LABELS.readMore}</em>` : ""}</a></li>`;
}

const flashBox = (flash, path, count = 8) => {
  const items = flash.filter((f) => f.path !== path).slice(0, count);
  return items.length ? sideBox(LABELS.flash, ["/flash", LABELS.allFlash], `<ul class="flash-list">${items.map((f) => flashItem(f)).join("")}</ul>`, "side-flash") : "";
};

const sideBox = (title, link, inner, cls = "") =>
  `<section class="side-box${cls ? " " + cls : ""}"><div class="side-head"><h2>${esc(title)}</h2>${link ? `<a href="${esc(link[0])}">${esc(link[1])}</a>` : ""}</div>${inner}</section>`;

export function renderPage(path, meta, content, ctx) {
  const { site, manifest } = ctx;
  const info = pageInfo(path, meta, content);
  const type = meta.type || "page";
  const news = newsOf(manifest);
  const flash = flashOf(manifest);
  const articles = articlesOf(manifest);
  const folders = foldersOf(manifest);
  const inFolder = new Set(folders.flatMap((f) => f.articles || []));
  const loose = articles.filter((a) => !inFolder.has(a.url));
  const join = `<div class="side-join">${joinButton(site)}</div>`;
  // folders first, then the articles that are not in a folder
  const articleBox = (exclude, count = 8) => {
    const items = [...folders.filter((f) => f.path !== exclude).map((f) => folderMini(f, manifest)), ...loose.filter((a) => a.path !== exclude).map((a) => miniItem(a, LABELS.article))];
    return sideBox(LABELS.articles, ["/articles", LABELS.allArticles], `<ul class="mini mini-plain">${items.slice(0, count).join("")}</ul>`);
  };
  // the side column: flash updates on top, articles under them
  // the box that points to the vote calculator on /vote, by the articles
  const voteBox = sideBox("די השבעה פון דער רעגירונג", null, `<a class="vote-link" href="/vote"><span class="vote-bar" aria-hidden="true"><i class="vb-for" style="flex:52"></i><i class="vb-abs" style="flex:19"></i><i class="vb-against" style="flex:49"></i></span><strong>באקומט אייזנקאט'ס רעגירונג באגלייבטקייט? רעכן אויס אליין</strong><span>צום רעכענער ←</span></a>`, "side-vote");
  const side = (extra = "", cls = "") => `<aside class="side${cls ? " " + cls : ""}">\n${join}\n${flashBox(flash, path)}\n${voteBox}\n${articleBox(path)}\n${extra}</aside>`;
  const backTo = path.startsWith("who/") ? "/who" : type === "article" || type === "folder" ? "/articles" : type === "cartoon" ? "/cartoons" : "/news";
  const back = `<p class="back"><a href="${backTo}" data-back>${LABELS.back}</a></p>`;
  let body;

  if (type === "home") {
    const [lead, ...rest] = news;
    body = `<main id="main" class="wrap home">
${contentBlock("home-intro", content)}
<div class="layout">
<div class="main-col">
<div class="section-head"><h2>${LABELS.latestNews}</h2><a href="/news">${LABELS.allNews}</a></div>
${lead ? newsCard(lead, true) : ""}
<div class="ngrid">${rest.slice(0, 8).map((n) => newsCard(n)).join("")}</div>
<p class="more"><a href="/news">${LABELS.allNews}</a></p>
</div>
${side()}
</div>
</main>`;
  } else if (type === "news-list" || type === "flash-list" || type === "article-list" || type === "cartoon-list" || type === "search") {
    let list;
    if (type === "search")
      list = `<form class="search-form" action="/search" role="search"><input type="search" name="q" placeholder="${LABELS.searchPlaceholder}" aria-label="${LABELS.search}" enterkeyhint="search"><button type="submit">${LABELS.search}</button></form>
<p class="search-help">איין ווארט געפינט דאס גאנצע ווארט. צוויי ווערטער אדער מער געפינען זיי צוזאמען, אין דעם סדר.</p>
<div class="search-results" id="search-results" aria-live="polite"></div>`;
    else if (type === "news-list") list = `<div class="ngrid">${news.map((n, i) => newsCard(n, i === 0)).join("")}</div>`;
    else if (type === "cartoon-list") {
      const cartoons = cartoonsOf(manifest);
      list = cartoons.length ? `<div class="cartoon-list">${cartoons.map(cartoonItem).join("")}</div>` : `<p class="empty-note">${LABELS.noCartoons}</p>`;
    } else if (type === "flash-list") list = `<ul class="flash-list flash-full">${flash.map((f) => flashItem(f, true)).join("")}</ul>`;
    else
      list =
        (folders.length ? `<div class="section-head"><h2>${LABELS.folders}</h2></div><div class="fgrid">${folders.map((f) => folderCard(f, manifest)).join("")}</div>` : "") +
        (loose.length ? `${folders.length ? `<div class="section-head"><h2>${LABELS.otherArticles}</h2></div>` : ""}<div class="agrid">${loose.map(articleCard).join("")}</div>` : "");
    const sideHtml = type === "flash-list"
      ? `<aside class="side">\n${join}\n${voteBox}\n${articleBox(path)}\n</aside>`
      : type === "article-list"
        ? `<aside class="side">\n${join}\n${flashBox(flash, path)}\n</aside>`
        : side();
    body = `<main id="main" class="wrap">
<div class="layout">
<div class="main-col">
${contentBlock("list-intro", content)}
${type === "article-list" ? voteBox.replace('class="side-box side-vote"', 'class="side-box side-vote vote-promo"') : ""}${type === "cartoon-list" ? sideLegend() : ""}${list}
</div>
${sideHtml}
</div>
</main>`;
  } else if (type === "news" || type === "article" || type === "cartoon") {
    const isNews = type === "news" || type === "cartoon";
    const folder = isNews ? null : folderOfArticle(info.url, manifest);
    const members = folder ? folderMembers(folder, manifest, path) : [];
    const part = members.findIndex((m) => m.path === path);
    const kicker = type === "cartoon"
      ? `<p class="kicker"><a href="/cartoons">${LABELS.cartoons}</a>${timeTag(meta.date)}${sideTag(meta.side)}</p>`
      : isNews
      ? `<p class="kicker"><a href="${info.flash ? "/flash" : "/news"}">${info.flash ? LABELS.flash : LABELS.news}</a>${timeTag(meta.date)}${videoTag(info)}</p>`
      : folder && part >= 0
        ? `<p class="kicker kicker-folder"><a href="${esc(folder.url)}">${FOLDER_ICON}${esc(folder.title)}</a><span>${esc(LABELS.part(part + 1, members.length))}</span>${videoTag(info)}</p>`
        : `<p class="kicker"><a href="/articles">${LABELS.article}</a>${videoTag(info)}</p>`;
    let after = isNews ? "" : readButton(info.url);
    if (folder && part >= 0) after += folderBox(folder, members, info.url);
    if (isNews && info.article) {
      const a = manifest.find((p) => p.url === info.article);
      if (a) after += `<a class="related-box" href="${esc(a.url)}"><span class="related-label">${LABELS.readMore}</span><strong>${esc(a.title)}</strong>${a.dek ? `<span>${esc(a.dek)}</span>` : ""}</a>`;
    }
    if (!isNews) {
      const about = [...news, ...flash].filter((n) => n.article === info.url).slice(0, 8);
      if (about.length) after += sideBox(LABELS.newsAboutThis, null, `<ul class="mini">${about.map((n) => miniItem(n, LABELS.news)).join("")}</ul>`);
    }
    after += `<div class="story-join">${joinButton(site)}</div>`;
    const sideNews = news.filter((n) => n.path !== path).slice(0, 5);
    const latest = sideBox(LABELS.latestNews, ["/news", LABELS.allNews], `<ul class="mini">${sideNews.map((n) => miniItem(n, LABELS.news)).join("")}</ul>`);
    body = `<main id="main" class="wrap">
${back}
<div class="layout">
<article class="story story-${type}${info.flash ? " story-flash" : ""}">
${kicker}
${contentBlock("story-content", content)}
${after}
</article>
${side(latest, "side-story")}
</div>
</main>`;
  } else if (type === "folder") {
    const members = folderMembers({ articles: info.articles }, manifest);
    const start = members[0]
      ? `<a class="start-reading" href="${esc(members[0].url)}" data-first-unread>${LABELS.startReading}</a>`
      : "";
    body = `<main id="main" class="wrap">
${back}
<div class="layout">
<div class="main-col folder-page">
<p class="kicker"><a href="/articles">${FOLDER_ICON}${LABELS.folder}</a><span>${esc(LABELS.count(members.length))}</span>${notDoneBadge(info)}</p>
${contentBlock("folder-intro", content)}
${info.inProgress ? `<p class="not-done-note">${LABELS.notDoneLong}</p>` : ""}
<div class="folder-progress">${progress(members)}${start}</div>
<p class="read-help">${LABELS.readTip}</p>
${folderList(members)}
</div>
${side()}
</div>
</main>`;
  } else {
    body = `<main id="main" class="wrap">
${back}
${contentBlock("story-content reading", content)}
</main>`;
  }

  return `<!doctype html>
<html lang="yi" dir="rtl" data-type="${esc(type)}">
<head>
${metaComment(meta)}
${headHtml(path, meta, info, site)}
</head>
<body>
<a class="skip" href="#main">${LABELS.skip}</a>
${headerHtml(site, type, path)}
${body}
${footerHtml(site)}
</body>
</html>
`;
}

// Replace or add one page in the manifest and keep it sorted.
export function updateManifest(manifest, entry) {
  const rest = manifest.filter((p) => p.path !== entry.path);
  return sortManifest([...rest, entry]);
}

export const LIST_PAGES = ["index.html", "news.html", "flash.html", "articles.html", "cartoons.html", "search.html"];

// ---- search ------------------------------------------------------------------
// public/site/search.json: one entry per published news item, flash update and
// article, with its whole text (picture credits left out). The search page reads it.
export function searchEntry(info, content) {
  if (info.draft) return null;
  // a member of the Knesset (/who/<name>): name, the short line under it and the posts held
  if (info.type === "page" && /^\/who\/[^/]+$/.test(info.url || "") && info.url !== "/who/knesset-25") {
    const dek = (content.match(/<p class="dek">([\s\S]*?)<\/p>/i) || [])[1] || "";
    const roles = (content.match(/<div class="mk-roles">([\s\S]*?)<\/div>/i) || [])[1] || "";
    const text = stripTags((dek + " " + roles.replace(/<h2\b[\s\S]*?<\/h2>/i, " ")).replace(/<\/li>/gi, ", ")).replace(/\s+/g, " ").replace(/[,\s]+$/, "").trim();
    return { u: info.url, t: info.title, d: "", k: "m", x: text };
  }
  if (!["news", "article", "cartoon"].includes(info.type)) return null;
  const text = stripTags(content.replace(/<figure\b[\s\S]*?<\/figure>/gi, " ").replace(/<h1\b[\s\S]*?<\/h1>/i, " ")).replace(/\s+/g, " ").trim();
  return { u: info.url, t: info.title, d: info.date || "", k: info.type === "article" ? "a" : info.type === "cartoon" ? "c" : info.flash ? "f" : "n", x: text };
}
export function updateSearch(list, url, entry) {
  const rest = (list || []).filter((e) => e.u !== url);
  if (entry) rest.push(entry);
  return rest.sort((a, b) => (b.d || "").localeCompare(a.d || "") || a.u.localeCompare(b.u));
}
export const searchJson = (list) => JSON.stringify(list) + "\n";

// Templates for a new page made from the editor.
export function newPageContent(type) {
  if (type === "folder")
    return `<h1>נייער פאלדער</h1>
<p class="dek">א קורצע שורה וואס די ארטיקלען אין דעם פאלדער ערקלערן.</p>
<figure class="pic lead" style="width:100%"><img src="/assets/placeholder.svg" alt="" data-placeholder="1"><figcaption>בילד: </figcaption></figure>`;
  if (type === "cartoon")
    return `<h1>נייער קאריקאטור</h1>
<figure class="pic lead" style="width:100%"><img src="/assets/placeholder.svg" alt="" data-placeholder="1"><figcaption class="credit">קאריקאטור: (דער צייכענער) · (וואו עס איז ארויס)</figcaption></figure>
<p>א קורצע ערקלערונג פון דעם קאריקאטור.</p>`;
  if (type === "news")
    return `<h1>נייער טיטל</h1>
<p class="dek">א קורצע שורה וואס זאגט וואס איז געשען.</p>
<figure class="pic lead" style="width:100%"><img src="/assets/placeholder.svg" alt="" data-placeholder="1"><figcaption>בילד: </figcaption></figure>
<p>שרייבט דא די נייעס.</p>`;
  return `<h1>נייער ארטיקל</h1>
<p class="dek">א קורצע שורה וואס דער ארטיקל ערקלערט.</p>
<h2>א קעפל</h2>
<p>שרייבט דא דעם ארטיקל.</p>`;
}
