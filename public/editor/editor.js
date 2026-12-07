// The on-page editor for yidisrael.com. Loaded only on /edit/open pages.
(() => {
  "use strict";
  const B = window.YI_EDIT;
  if (!B) return;
  window.YI_EDITING = true;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid);
    return el;
  };

  const content = $('[data-editable="content"]');
  const header = $('[data-part="header"]');
  const footer = $('[data-part="footer"]');
  const regions = { content, header, footer };
  const regionList = Object.values(regions).filter(Boolean);
  if (!content) return;

  const pageUrl = B.path === "index.html" ? "/" : "/" + B.path.replace(/\.html$/, "");
  const meta = readMeta();
  const uploads = new Map(); // id -> { blob, path }
  let theme = null;
  let themeDirty = false;
  let metaDirty = false;
  let shareUpload = null; // a new picture for sharing the homepage link
  let saving = false;

  function readMeta() {
    for (const n of document.head.childNodes) {
      if (n.nodeType === 8 && n.data.trim().startsWith("meta ")) {
        try {
          return JSON.parse(n.data.trim().slice(5));
        } catch {}
      }
    }
    return { type: "page" };
  }

  // ---------- start editing ----------
  document.execCommand("defaultParagraphSeparator", false, "p");
  for (const r of regionList) {
    r.contentEditable = "true";
    r.classList.add("yi-region");
  }
  for (const img of $$("img", content)) img.setAttribute("draggable", "false");
  document.documentElement.classList.add("yi-editing");

  // ---------- undo / redo ----------
  const state = () => regionList.map((r) => r.innerHTML);
  const initial = state();
  let current = initial;
  const undoStack = [];
  let redoStack = [];
  let inputTimer = null;

  function checkpoint() {
    clearTimeout(inputTimer);
    const now = state();
    if (now.some((v, i) => v !== current[i])) {
      undoStack.push(current);
      if (undoStack.length > 120) undoStack.shift();
      current = now;
      redoStack = [];
    }
    refreshDirty();
  }
  function apply(s) {
    regionList.forEach((r, i) => (r.innerHTML = s[i]));
    current = s;
    deselect();
    refreshDirty();
  }
  function undo() {
    checkpoint();
    if (!undoStack.length) return;
    redoStack.push(current);
    apply(undoStack.pop());
  }
  function redo() {
    checkpoint();
    if (!redoStack.length) return;
    undoStack.push(current);
    apply(redoStack.pop());
  }
  for (const r of regionList) {
    r.addEventListener("input", () => {
      clearTimeout(inputTimer);
      inputTimer = setTimeout(checkpoint, 700);
      refreshDirty();
    });
  }

  // a picture that is only selected (yellow frame) is not a change
  const plain = (s) => s.replace(/\s*\byi-sel\b/g, "").replace(/\sclass=""/g, "");
  const changed = () => state().some((v, i) => plain(v) !== plain(initial[i])) || themeDirty || metaDirty || !!shareUpload;
  function refreshDirty() {
    const c = changed();
    saveBtn.classList.toggle("yi-attention", c);
    if (c && saveBtn.classList.contains("yi-saved")) {
      saveBtn.classList.remove("yi-saved");
      saveBtn.textContent = "💾 Save";
    }
  }
  window.addEventListener("beforeunload", (e) => {
    if (changed() && !saving) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // ---------- selection ----------
  let savedRange = null;
  const inRegion = (node) => regionList.some((r) => r.contains(node));
  document.addEventListener("selectionchange", () => {
    const s = getSelection();
    if (s.rangeCount && inRegion(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
  });
  function restore() {
    if (!savedRange) return false;
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(savedRange);
    return true;
  }
  function exec(cmd, val = null) {
    checkpoint();
    if (!restore()) return toast("First click on the text you want to change.");
    document.execCommand(cmd, false, val);
    checkpoint();
  }
  function execCss(cmd, val) {
    checkpoint();
    if (!restore()) return toast("First click on the text you want to change.");
    document.execCommand("styleWithCSS", false, true);
    document.execCommand(cmd, false, val);
    document.execCommand("styleWithCSS", false, false);
    checkpoint();
  }
  // font size and font family: execCommand only knows <font>, so swap it for a span
  function wrapStyle(prop, value) {
    checkpoint();
    if (!restore()) return toast("First click on the text you want to change.");
    if (getSelection().isCollapsed) return toast("Select the text first (with your finger or the mouse).");
    if (prop === "fontSize") document.execCommand("fontSize", false, "7");
    else document.execCommand("fontName", false, "yi-mark");
    const sel = prop === "fontSize" ? 'font[size="7"]' : 'font[face="yi-mark"]';
    for (const f of $$(sel)) {
      const span = document.createElement("span");
      if (value) span.style[prop] = value;
      span.append(...f.childNodes);
      f.replaceWith(span);
      for (const inner of $$("span", span)) inner.style[prop] = "";
    }
    checkpoint();
  }

  // ---------- toolbar ----------
  const btn = (label, title, onclick, cls = "") =>
    h("button", { type: "button", class: "yi-btn " + cls, title, "aria-label": title, onmousedown: (e) => e.preventDefault(), onclick }, label);
  const sel = (title, options, onchange) => {
    const s = h("select", { class: "yi-select", title, "aria-label": title, onchange: (e) => { onchange(e.target.value); e.target.selectedIndex = 0; } });
    for (const [v, l] of options) s.append(new Option(l, v));
    return s;
  };
  const colorPick = (label, title, onpick) => {
    const input = h("input", { type: "color", value: "#1538b0", oninput: (e) => onpick(e.target.value) });
    return h("label", { class: "yi-btn yi-color", title }, label, input);
  };

  const saveBtn = btn("💾 Save", "Save", () => save(), "yi-primary");
  const status = h("div", { class: "yi-msg", role: "status", hidden: true });
  const fonts = () => [...(B.fonts || []), ...((theme && theme.customFonts) || []).map((f) => f.name)];
  const fontSelect = sel("Font", [["", "Font"]], (v) => v && wrapStyle("fontFamily", v === "default" ? "" : `"${v}"`));
  function fillFonts() {
    fontSelect.length = 1;
    fontSelect.append(new Option("Same as the rest", "default"));
    for (const f of fonts()) fontSelect.append(new Option(f, f));
  }

  const bar = h(
    "div",
    { class: "yi-bar", dir: "rtl" },
    h("div", { class: "yi-row" },
      saveBtn,
      btn("✕ Done", "Done, back to the page", () => exit()),
      h("span", { class: "yi-sep" }),
      btn("↶", "Undo", undo),
      btn("↷", "Redo", redo),
      h("span", { class: "yi-sep" }),
      sel("Paragraph style", [["", "Style"], ["p", "Normal text"], ["h2", "Big heading"], ["h3", "Small heading"], ["blockquote", "Quote"]], (v) => v && exec("formatBlock", "<" + v + ">")),
      btn(h("b", {}, "B"), "Bold", () => exec("bold")),
      btn(h("i", {}, "I"), "Italic", () => exec("italic")),
      btn(h("u", {}, "U"), "Underline", () => exec("underline")),
      sel("Text size", [["", "Size"], ["0.8em", "Small"], ["", "Normal"], ["1.25em", "Big"], ["1.6em", "Bigger"], ["2.2em", "Huge"]], (v) => wrapStyle("fontSize", v)),
      fontSelect,
      colorPick("A", "Text color", (c) => execCss("foreColor", c)),
      colorPick("🖍", "Highlight", (c) => execCss("hiliteColor", c)),
      btn("⇥", "Align right", () => exec("justifyRight")),
      btn("≡", "Center", () => exec("justifyCenter")),
      btn("⇤", "Align left", () => exec("justifyLeft")),
      btn("•", "Bullet list", () => exec("insertUnorderedList")),
      btn("1.", "Numbered list", () => exec("insertOrderedList")),
      btn("🔗", "Link", () => linkDialog()),
      btn("⌫", "Clear formatting", () => exec("removeFormat")),
      h("span", { class: "yi-sep" }),
      btn("🖼 Picture", "Add a picture", () => pickImages((files) => files.forEach((f) => insertPicture(f)))),
      btn("▶ Video", "Add a video", () => videoDialog()),
      B.path === "index.html" && $(".hero-pic", content) ? btn("🏠 Homepage images", "Computer banner, phone banner and the share picture", () => homeImagesPanel()) : null,
      meta.type === "folder" ? btn("📁 Folder articles", "Which articles are in this folder, and in what order", () => folderPanel()) : null,
      btn("⚙ Page settings", "Page settings: date, time, flash, article", () => pagePanel()),
      btn("🎨 Site design", "Colors, fonts and sizes for the whole site", () => designPanel()),
      btn("＋ New page", "New page", () => newPageDialog())
    ),
    status
  );
  if (meta.draft) bar.prepend(h("div", { class: "yi-try yi-draft" }, "This page is not published yet. You can publish it when you save."));
  document.body.prepend(bar);
  const fitBar = () => (document.documentElement.style.setProperty("--yi-bar", bar.offsetHeight + "px"));
  fitBar();
  addEventListener("resize", fitBar);

  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === "s") { e.preventDefault(); save(); }
    else if (k === "z" && !e.shiftKey && inRegion(e.target)) { e.preventDefault(); undo(); }
    else if ((k === "y" || (k === "z" && e.shiftKey)) && inRegion(e.target)) { e.preventDefault(); redo(); }
  });

  // messages show on their own line under the toolbar, so they can be seen on a phone too
  let toastTimer;
  function toast(msg, ms = 4000) {
    clearTimeout(toastTimer);
    status.textContent = msg || "";
    status.hidden = !msg;
    status.className = "yi-msg" + (/^✓/.test(msg || "") ? " yi-ok" : /^✗/.test(msg || "") ? " yi-err" : "");
    fitBar();
    if (msg && ms) toastTimer = setTimeout(() => toast(""), ms);
  }

  // ---------- dialogs ----------
  function modal(title, body, actions) {
    const box = h("div", { class: "yi-modal", role: "dialog", "aria-modal": "true", dir: "ltr" });
    const close = () => box.remove();
    const panel = h("div", { class: "yi-panel" }, h("div", { class: "yi-panel-head" }, h("h2", { text: title }), h("button", { type: "button", class: "yi-x", "aria-label": "Close", onclick: close }, "✕")), body);
    if (actions) panel.append(h("div", { class: "yi-actions" }, actions(close)));
    box.append(panel);
    box.addEventListener("mousedown", (e) => { if (e.target === box) close(); });
    document.body.append(box);
    const first = panel.querySelector("input, select, textarea");
    if (first) setTimeout(() => first.focus(), 30);
    return close;
  }
  const field = (label, input, hint) => h("label", { class: "yi-field" }, h("span", { text: label }), input, hint ? h("small", { text: hint }) : null);

  // ---------- links ----------
  function linkDialog(existing) {
    checkpoint();
    const a = existing || (savedRange && closest(savedRange.startContainer, "a"));
    const url = h("input", { type: "url", dir: "ltr", placeholder: "https://", value: a ? a.getAttribute("href") || "" : "" });
    const text = h("input", { type: "text", value: a ? a.textContent : savedRange ? savedRange.toString() : "" });
    const blank = h("input", { type: "checkbox" });
    if (a && a.target === "_blank") blank.checked = true;
    const pages = h("select", { onchange: (e) => { if (e.target.value) url.value = e.target.value; } }, new Option("Or pick a page on the site", ""));
    for (const p of B.articles || []) pages.append(new Option(p.title, p.url));
    pages.append(new Option("News", "/news"), new Option("Flash updates", "/flash"), new Option("Articles", "/articles"), new Option("Home", "/"));
    modal(
      a ? "Change link" : "Add a link",
      h("div", {}, field("Where it goes", url, "A full link like https://..., or /news"), pages, field("Link text", text), h("label", { class: "yi-check" }, blank, " Open in a new tab")),
      (close) => [
        a ? h("button", { type: "button", class: "yi-btn", onclick: () => { a.replaceWith(...a.childNodes); checkpoint(); close(); } }, "Remove link") : null,
        h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => {
          const href = url.value.trim();
          if (!/^(https?:\/\/|\/|mailto:|tel:|#)/i.test(href)) return toast("The link must start with https:// or /");
          if (a) {
            a.setAttribute("href", href);
            if (text.value.trim() && text.value !== a.textContent) a.textContent = text.value;
            setTarget(a, blank.checked);
          } else {
            restore();
            const s = getSelection();
            if (!s.rangeCount || !inRegion(s.anchorNode)) { close(); return toast("First click in the text where the link should go."); }
            const r = s.getRangeAt(0);
            const link = h("a", { href }, text.value.trim() || r.toString() || href);
            setTarget(link, blank.checked);
            r.deleteContents();
            r.insertNode(link);
            s.removeAllRanges();
          }
          checkpoint();
          close();
        } }, "OK"),
      ]
    );
  }
  function setTarget(a, blank) {
    if (blank) { a.target = "_blank"; a.rel = "noopener"; }
    else { a.removeAttribute("target"); a.removeAttribute("rel"); }
  }
  const closest = (node, s) => (node && (node.nodeType === 1 ? node : node.parentElement)?.closest(s)) || null;

  // clicks: links don't navigate while editing; pictures get selected
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a");
    if (a && inRegion(a)) {
      e.preventDefault();
      if (!e.target.closest("img")) return linkPop(a);
    }
    if (a && !inRegion(a) && !bar.contains(a) && !e.target.closest(".yi-modal, .yi-pop, .yi-imgbar")) {
      // a link outside the editable parts (lists, side column): a page on this site opens in the editor
      if (a.target === "_blank") return;
      const ed = editHref(a);
      e.preventDefault();
      return leave(ed || a.href);
    }
    const fig = e.target.closest("figure");
    const img = e.target.closest("img");
    if (fig && content.contains(fig) && !e.target.closest("figcaption")) {
      if (img && img.dataset.placeholder) {
        select(fig);
        return pickImages((files) => files[0] && replacePicture(fig, files[0]));
      }
      return select(fig);
    }
    if (img && inRegion(img)) return select(img);
    if (!e.target.closest(".yi-imgbar, .yi-pop, .yi-modal, .yi-bar")) { deselect(); closeLinkPop(); }
  }, true);

  // the editor address for a link to one of the site's own pages, or null
  function editHref(a) {
    let u;
    try { u = new URL(a.getAttribute("href") || "", location.href); } catch { return null; }
    if (u.origin !== location.origin) return null;
    if (/^\/(edit|api|uploads|assets|site|site-images|user-fonts|fonts|editor|search)(\/|$)/.test(u.pathname)) return null;
    if (/\.(?!html$)[a-z0-9]{2,5}$/i.test(u.pathname)) return null;
    return "/edit/open?url=" + encodeURIComponent(u.pathname);
  }

  // go somewhere else; if something isn't saved, ask first
  function leave(url, replace) {
    deselect();
    closeLinkPop();
    checkpoint();
    const go = () => {
      saving = true;
      if (replace) location.replace(url);
      else location.href = url;
    };
    if (!changed()) return go();
    modal("You haven't saved", h("p", {}, "Save your changes first?"), (c) => [
      h("button", { type: "button", class: "yi-btn", onclick: () => c() }, "Keep editing"),
      h("button", { type: "button", class: "yi-btn", onclick: () => { c(); go(); } }, "Don't save"),
      h("button", { type: "button", class: "yi-btn yi-primary", onclick: async () => { c(); if (await save()) go(); } }, "Save and go"),
    ]);
  }

  let pop = null;
  function closeLinkPop() { if (pop) pop.remove(); pop = null; }
  function linkPop(a) {
    closeLinkPop();
    const r = a.getBoundingClientRect();
    pop = h("div", { class: "yi-pop", dir: "rtl" },
      h("span", { class: "yi-pop-url", dir: "ltr", text: a.getAttribute("href") || "" }),
      editHref(a)
        ? h("button", { type: "button", class: "yi-btn", onclick: () => { closeLinkPop(); leave(editHref(a)); } }, "✎ Go to page")
        : h("button", { type: "button", class: "yi-btn", onclick: () => window.open(a.href, "_blank", "noopener") }, "Open"),
      h("button", { type: "button", class: "yi-btn", onclick: () => { closeLinkPop(); linkDialog(a); } }, "Change"),
      h("button", { type: "button", class: "yi-btn", onclick: () => { checkpoint(); a.replaceWith(...a.childNodes); checkpoint(); closeLinkPop(); } }, "Remove"));
    pop.style.top = Math.min(innerHeight - 60, r.bottom + 6) + "px";
    pop.style.left = Math.max(8, Math.min(innerWidth - 330, r.left)) + "px";
    document.body.append(pop);
  }

  // ---------- pictures ----------
  function pickImages(cb, accept = "image/*") {
    const input = h("input", { type: "file", accept, multiple: accept === "image/*", style: "display:none" });
    input.addEventListener("change", () => { cb([...input.files]); input.remove(); });
    document.body.append(input);
    input.click();
  }

  // opt.max: longest side; opt.box: [w, h] exact size (fills it, or fits it on white if the shape is far off); opt.jpeg: always JPEG
  async function shrink(file, opt = {}) {
    const url = URL.createObjectURL(file);
    try {
      const pic = new Image();
      pic.src = url;
      await pic.decode();
      const W = pic.naturalWidth, H = pic.naturalHeight;
      const c = document.createElement("canvas");
      let dx = 0, dy = 0, dw, dh;
      if (opt.box) {
        const [bw, bh] = opt.box;
        const close = Math.abs(W / H / (bw / bh) - 1) < 0.08;
        const k = close ? Math.max(bw / W, bh / H) : Math.min(bw / W, bh / H);
        dw = W * k; dh = H * k; dx = (bw - dw) / 2; dy = (bh - dh) / 2;
        c.width = bw; c.height = bh;
      } else {
        const f = Math.min(1, (opt.max || 1600) / Math.max(W, H));
        c.width = dw = Math.max(1, Math.round(W * f));
        c.height = dh = Math.max(1, Math.round(H * f));
      }
      const ctx = c.getContext("2d");
      if (opt.jpeg || opt.box) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
      ctx.drawImage(pic, dx, dy, dw, dh);
      const encode = (type, q) => new Promise((res) => c.toBlob(res, type, q));
      let blob = opt.jpeg ? null : await encode("image/webp", 0.85);
      let ext = "webp";
      if (!blob || blob.type !== "image/webp") {
        ctx.globalCompositeOperation = "destination-over";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, c.width, c.height);
        blob = await encode("image/jpeg", 0.85);
        ext = "jpg";
      }
      return { blob, ext, w: c.width, h: c.height };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function uploadPath(name, ext, dir) {
    const d = new Date();
    const base = (name || "").toLowerCase().replace(/\.[a-z0-9]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "picture";
    const rand = Math.random().toString(36).slice(2, 8);
    if (dir === "fonts") return `fonts/custom/${base}-${rand}.${ext}`;
    return `uploads/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${base}-${rand}.${ext}`;
  }

  async function prepare(file, opt) {
    toast("Preparing the picture...", 0);
    const { blob, ext, w, h: ht } = await shrink(file, opt);
    const id = "u" + Math.random().toString(36).slice(2, 10);
    uploads.set(id, { blob, path: uploadPath((opt && opt.name) || file.name, ext) });
    toast("");
    return { id, src: URL.createObjectURL(blob), w, h: ht };
  }

  // ---------- homepage images: computer banner, phone banner, share picture ----------
  const shareMeta = () => document.head.querySelector('meta[property="og:image"]');
  function shareSrc() {
    if (shareUpload && uploads.get(shareUpload)) return URL.createObjectURL(uploads.get(shareUpload).blob);
    const m = shareMeta();
    if (!m) return "";
    let p = m.content;
    try { p = new URL(m.content, location.href).pathname; } catch {}
    return p.startsWith("/uploads/") ? "/edit/raw" + p : p;
  }
  function homeImagesPanel() {
    const slots = [
      { label: "Computer banner", hint: "Shows on computers. A wide picture, about 2172 × 724, with white space on the right for the name and text.", sel: ".hero-desktop", opt: { max: 2400, name: "banner-computer" } },
      { label: "Phone banner", hint: "Shows on phones. A tall picture, about 1122 × 1402, with white space at the top for the name and text.", sel: ".hero-mobile", opt: { max: 1600, name: "banner-phone" } },
      { label: "Share preview", hint: "The picture WhatsApp and others show when the homepage link is shared. About 1200 × 630. It gets a new name each time, so the new one shows.", share: true },
    ];
    const rows = slots.map((s) => {
      const fig = s.sel ? $(s.sel, content) : null;
      const img = fig ? $("img", fig) : null;
      if (s.sel && !img) return null;
      const thumb = h("img", { src: s.share ? shareSrc() : img.src, alt: "", style: "display:block;width:100%;max-height:170px;object-fit:contain;background:#eef2fa;border:1px solid #cdd6ea;border-radius:8px" });
      const replace = h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => pickImages(async (files) => {
        const f = files[0];
        if (!f || !f.type.startsWith("image/")) return;
        if (s.share) {
          const r = await prepare(f, { box: [1200, 630], jpeg: true, name: "share-preview" });
          if (shareUpload) uploads.delete(shareUpload);
          shareUpload = r.id;
          thumb.src = r.src;
          refreshDirty();
        } else {
          checkpoint();
          const r = await prepare(f, s.opt);
          img.src = r.src;
          img.dataset.upload = r.id;
          img.setAttribute("width", r.w);
          img.setAttribute("height", r.h);
          img.removeAttribute("data-placeholder");
          checkpoint();
          thumb.src = r.src;
        }
        toast("OK. Press Save to put it on the site.", 8000);
      }) }, "Replace");
      return h("div", { style: "margin-bottom:18px" }, h("h3", { text: s.label }), thumb, h("p", { class: "yi-muted", style: "margin:6px 0", text: s.hint }), replace);
    });
    modal("Homepage images", h("div", {}, rows), (close) => [h("button", { type: "button", class: "yi-btn", onclick: close }, "Close")]);
  }

  function blockAtCaret() {
    const s = getSelection();
    let node = s.rangeCount && content.contains(s.anchorNode) ? s.anchorNode : savedRange && content.contains(savedRange.startContainer) ? savedRange.startContainer : null;
    if (!node) return null;
    let el = node.nodeType === 1 ? node : node.parentElement;
    while (el && el.parentElement !== content && !(el.parentElement && el.parentElement.matches("section, .chapter, .intro-text, blockquote") && content.contains(el.parentElement))) el = el.parentElement;
    return el && el !== content ? el : null;
  }

  function placeFigure(fig, where) {
    checkpoint();
    const at = where || blockAtCaret();
    if (at) at.after(fig);
    else {
      const h1 = $("h1", content);
      const dek = $(".dek", content);
      (dek || h1) ? (dek || h1).after(fig) : content.prepend(fig);
    }
    checkpoint();
    select(fig);
    fig.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  async function insertPicture(file, where) {
    if (!file.type.startsWith("image/")) return;
    const { id, src } = await prepare(file);
    const img = h("img", { src, alt: "", "data-upload": id, draggable: "false" });
    const fig = h("figure", { class: "pic", style: "width:100%" }, img, h("figcaption", {}, "בילד: "));
    placeFigure(fig, where);
  }

  async function replacePicture(target, file) {
    const img = target.tagName === "IMG" ? target : $("img", target);
    if (!img) return;
    checkpoint();
    const { id, src } = await prepare(file);
    img.src = src;
    img.dataset.upload = id;
    delete img.dataset.placeholder;
    img.removeAttribute("data-placeholder");
    checkpoint();
    select(target);
  }

  // paste: keep the text, drop the outside formatting; pasted pictures become uploads
  for (const r of regionList) {
    r.addEventListener("paste", (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (files.length && r === content) {
        e.preventDefault();
        files.forEach((f) => insertPicture(f));
        return;
      }
      const text = e.clipboardData?.getData("text/plain");
      if (text != null) {
        e.preventDefault();
        document.execCommand("insertText", false, text);
      }
    });
    r.addEventListener("drop", (e) => {
      const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
      if (!files.length || r !== content) return;
      e.preventDefault();
      const target = dropTarget(e.clientX, e.clientY);
      files.forEach((f) => insertPicture(f, target ? target.el : null));
    });
  }

  // ---------- the picture toolbar ----------
  let selected = null;
  const imgbar = h("div", { class: "yi-imgbar", dir: "rtl", hidden: true });
  document.body.append(imgbar);

  function deselect() {
    if (selected) selected.classList.remove("yi-sel");
    selected = null;
    imgbar.hidden = true;
  }

  function select(el) {
    closeLinkPop();
    if (selected) selected.classList.remove("yi-sel");
    selected = el;
    el.classList.add("yi-sel");
    getSelection().removeAllRanges();
    renderImgbar();
  }

  function renderImgbar() {
    const el = selected;
    if (!el) return;
    const isFig = el.tagName === "FIGURE";
    const isVideo = isFig && el.classList.contains("video");
    const img = isFig ? $("img", el) : el;
    const width = parseInt(el.style.width) || 100;
    const range = h("input", { type: "range", min: 15, max: 100, step: 5, value: width, oninput: (e) => { el.style.width = e.target.value + "%"; label.textContent = e.target.value + "%"; } , onchange: checkpoint });
    const label = h("span", { class: "yi-w", text: width + "%" });
    const layout = (cls, w) => () => {
      checkpoint();
      el.classList.remove("float-start", "float-end", "center");
      if (cls) el.classList.add(cls);
      if (w) el.style.width = w + "%";
      checkpoint();
      renderImgbar();
    };
    const on = (c) => (c ? el.classList.contains(c) : !["float-start", "float-end", "center"].some((x) => el.classList.contains(x)));
    const b = (text, title, fn, active) => h("button", { type: "button", class: "yi-btn" + (active ? " yi-on" : ""), title, "aria-label": title, onmousedown: (e) => e.preventDefault(), onclick: fn }, text);
    imgbar.replaceChildren(
      ...(isFig
        ? [
            h("span", { class: "yi-lab", text: "Size" }), range, label,
            b("▭", "Full width", layout("", 100), on("") && width === 100),
            b("◧ Right", "Right, text goes around", layout("float-start", Math.min(width, 50)), on("float-start")),
            b("▣ Center", "Center", layout("center", Math.min(width, 70)), on("center")),
            b("◨ Left", "Left, text goes around", layout("float-end", Math.min(width, 50)), on("float-end")),
            b("▲", "Move up", () => move(-1)),
            b("▼", "Move down", () => move(1)),
            dragHandle(el),
          ]
        : []),
      ...(!isVideo && img ? [b("🔄 Replace", "Replace picture", () => pickImages((f) => f[0] && replacePicture(el, f[0]))), b("✎ Description", "Picture description (for blind readers and Google)", () => altDialog(img))] : []),
      ...(isFig && !$("figcaption", el) ? [b("+ Credit", "Add credit line", () => { checkpoint(); el.append(h("figcaption", {}, "בילד: ")); checkpoint(); renderImgbar(); })] : []),
      b("🗑", "Delete", () => { checkpoint(); el.remove(); deselect(); checkpoint(); }),
      b("✕", "Close", deselect)
    );
    imgbar.hidden = false;
  }

  function altDialog(img) {
    const input = h("input", { type: "text", value: img.getAttribute("alt") || "" });
    modal("What is in the picture?", field("Short description", input, "Not shown on the page. It helps Google and blind readers."), (close) => [
      h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => { checkpoint(); img.setAttribute("alt", input.value.trim()); checkpoint(); close(); } }, "OK"),
    ]);
  }

  // blocks a picture can be moved between
  const BLOCKS = "p, h1, h2, h3, h4, figure, ul, ol, blockquote, aside, section > *, .intro-text > *, div.actions, hr";
  function blocks() {
    return $$(BLOCKS, content).filter((b) => b !== selected && !(selected && selected.contains(b)) && !(b.parentElement && b.parentElement.closest("figure, li")));
  }
  function move(dir) {
    const el = selected;
    checkpoint();
    const list = $$(BLOCKS, content).filter((b) => !el.contains(b) && b !== el && !b.closest("figure, li"));
    const all = [...list, el].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const i = all.indexOf(el);
    const other = all[i + dir];
    if (!other) return;
    if (dir < 0) other.before(el);
    else other.after(el);
    checkpoint();
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function dropTarget(x, y) {
    let best = null;
    for (const b of blocks()) {
      const r = b.getBoundingClientRect();
      if (!r.height) continue;
      if (y >= r.top && y <= r.bottom && x >= r.left - 40 && x <= r.right + 40) {
        if (!best || b.contains(best.el) === false) best = { el: b, after: y > r.top + r.height / 2 };
      }
    }
    if (best) return best;
    // nearest one above or below
    let dist = Infinity;
    for (const b of blocks()) {
      const r = b.getBoundingClientRect();
      if (!r.height) continue;
      const d = Math.min(Math.abs(y - r.top), Math.abs(y - r.bottom));
      if (d < dist) { dist = d; best = { el: b, after: y > r.top + r.height / 2 }; }
    }
    return best;
  }

  function dragHandle(el) {
    const handle = h("button", { type: "button", class: "yi-btn yi-drag", title: "Drag to move (hold and pull)", "aria-label": "Drag to move" }, "✥ Drag");
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      checkpoint();
      handle.setPointerCapture(e.pointerId);
      const line = h("div", { class: "yi-dropline" });
      document.body.append(line);
      const ghost = h("div", { class: "yi-ghost" }, "🖼");
      document.body.append(ghost);
      let target = null;
      const moveTo = (ev) => {
        ghost.style.top = ev.clientY + 8 + "px";
        ghost.style.left = ev.clientX + 8 + "px";
        target = dropTarget(ev.clientX, ev.clientY);
        if (target) {
          const r = target.el.getBoundingClientRect();
          line.style.top = (target.after ? r.bottom : r.top) + scrollY - 2 + "px";
          line.style.left = r.left + scrollX + "px";
          line.style.width = r.width + "px";
          line.hidden = false;
        } else line.hidden = true;
        if (ev.clientY < 90) scrollBy(0, -14);
        else if (ev.clientY > innerHeight - 60) scrollBy(0, 14);
      };
      const up = () => {
        handle.removeEventListener("pointermove", moveTo);
        line.remove();
        ghost.remove();
        if (target) {
          if (target.after) target.el.after(el);
          else target.el.before(el);
          checkpoint();
          select(el);
        }
      };
      handle.addEventListener("pointermove", moveTo);
      handle.addEventListener("pointerup", up, { once: true });
      handle.addEventListener("pointercancel", up, { once: true });
    });
    return handle;
  }

  // ---------- video ----------
  function videoDialog() {
    checkpoint();
    const url = h("input", { type: "text", dir: "ltr", placeholder: "Paste a YouTube, Vimeo or Google Drive link" });
    const tip = h("p", { class: "yi-muted" }, "Google Drive: in Drive, tap Share, set General access to \"Anyone with the link\", then Copy link and paste it here. Otherwise readers can't play it.");
    modal("Add a video", h("div", {}, field("YouTube, Vimeo or Google Drive link", url), tip), (close) => [
      h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => {
        const src = embedUrl(url.value.trim());
        if (!src) return toast("That is not a YouTube, Vimeo or Google Drive video link.");
        const fig = h("figure", { class: "pic video", style: "width:100%" }, h("div", { class: "frame" }, h("iframe", { src, title: "video", loading: "lazy", allowfullscreen: true, allow: "autoplay; accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" })), h("figcaption", {}, ""));
        close();
        placeFigure(fig);
      } }, "Insert"),
    ]);
  }
  function embedUrl(u) {
    // a pasted embed code: take the link out of it
    const code = /\ssrc\s*=\s*["']([^"']+)["']/i.exec(u);
    if (code) u = code[1].replace(/&amp;/g, "&");
    let m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{6,})/.exec(u);
    if (m) return "https://www.youtube-nocookie.com/embed/" + m[1];
    // Vimeo: vimeo.com/ID, vimeo.com/ID/HASH (unlisted), player.vimeo.com/video/ID?h=HASH,
    // vimeo.com/channels/x/ID, vimeo.com/showcase/x/video/ID, vimeo.com/manage/videos/ID ...
    if (/(^|[\/.])vimeo\.com\//i.test(u)) {
      const path = u.replace(/^[a-z]+:\/\//i, "").replace(/^[^\/]*/, "").split(/[?#]/)[0];
      const parts = path.split("/").filter(Boolean);
      const v = parts.findIndex((p) => /^videos?$/i.test(p) && /^\d{3,}$/.test(parts[parts.indexOf(p) + 1] || ""));
      const i = v >= 0 && /^\d{3,}$/.test(parts[v + 1] || "") ? v + 1 : parts.findIndex((p) => /^\d{3,}$/.test(p));
      if (i >= 0) {
        const hm = /[?&]h=([0-9a-f]{6,})/i.exec(u);
        const hash = hm ? hm[1] : /^[0-9a-f]{6,}$/i.test(parts[i + 1] || "") ? parts[i + 1] : "";
        return "https://player.vimeo.com/video/" + parts[i] + (hash ? "?h=" + hash : "");
      }
    }
    // Google Drive: drive.google.com/file/d/ID/view, .../open?id=ID, .../uc?id=ID
    m = /(?:drive|docs)\.google\.com\/(?:a\/[^\/]+\/)?(?:file\/d\/|(?:open|uc)\?(?:.*&)?id=)([\w-]{10,})/.exec(u);
    if (m) return "https://drive.google.com/file/d/" + m[1] + "/preview";
    return "";
  }

  // ---------- page settings ----------
  function pagePanel() {
    const rows = [h("p", { class: "yi-muted" }, "Page address: ", h("span", { dir: "ltr", text: "yidisrael.com" + pageUrl }))];
    let date, article, flash, side;
    if (meta.type === "news") {
      const v = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(meta.date || "") ? meta.date : meta.date ? meta.date + "T12:00" : "";
      date = h("input", { type: "datetime-local", value: v });
      flash = h("input", { type: "checkbox" });
      flash.checked = !!meta.flash;
      article = h("select", {}, new Option("— None —", ""));
      for (const a of B.articles || []) article.append(new Option(a.title, a.url));
      article.value = meta.article || "";
      rows.push(
        field("Date and time (as sent on WhatsApp)", date),
        h("label", { class: "yi-check" }, flash, " Flash update (shows in the flash column on the side, not in the main news list)"),
        field("Article that explains this news", article, 'Shows under the news as "לייען מער".')
      );
    } else if (meta.type === "cartoon") {
      const v = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(meta.date || "") ? meta.date : meta.date ? meta.date + "T12:00" : "";
      date = h("input", { type: "datetime-local", value: v });
      side = h("select", {}, new Option("— Not set —", ""), new Option("From the right (blue circle)", "right"), new Option("From the left (red circle)", "left"));
      side.value = meta.side === "right" || meta.side === "left" ? meta.side : "";
      rows.push(
        field("Date and time", date, "The cartoons page shows the newest first."),
        field("Which side is it from?", side, "Shows a blue circle for the right or a red circle for the left, next to the date."),
        h("p", { class: "yi-muted" }, "Put the cartoon picture at the top, the cartoonist and where it came from in the small line under it, and a short explanation under that.")
      );
    } else {
      rows.push(h("p", { class: "yi-muted" }, "The page's headline and first line also show in the lists and when the link is shared on WhatsApp."));
      if (meta.type === "folder")
        rows.push(h("p", { class: "yi-muted" }, "The folder's picture is the first picture on the page. Change it with the picture tools. The articles in it are under 📁 Folder articles."));
      if (meta.type === "article") {
        const f = (B.folders || []).find((x) => (x.articles || []).includes(pageUrl));
        rows.push(h("p", { class: "yi-muted" }, f ? `This article is in the folder "${f.title}". To take it out or move it, open that folder's page and press 📁 Folder articles.` : "This article is not in a folder. To put it in one, open the folder's page and press 📁 Folder articles."));
      }
    }
    if (meta.draft) rows.push(h("p", { class: "yi-muted" }, "This page is not published yet. You can publish it when you save."));
    modal("Page settings", h("div", {}, rows), (close) => [
      h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => {
        if (date && date.value) meta.date = date.value;
        if (flash) { if (flash.checked) meta.flash = true; else delete meta.flash; }
        if (article) { if (article.value) meta.article = article.value; else delete meta.article; }
        if (side) { if (side.value) meta.side = side.value; else delete meta.side; }
        metaDirty = true;
        refreshDirty();
        close();
        toast("OK. It will be saved when you press Save.");
      } }, "OK"),
    ]);
  }

  // ---------- a folder's articles ----------
  function folderPanel() {
    const list = [...(meta.articles || [])];
    const titleOf = (u) => (B.articles || []).find((a) => a.url === u)?.title || u;
    const rowsBox = h("div", { class: "yi-flist" });
    const add = h("select", {});
    const move = (i, d) => { [list[i], list[i + d]] = [list[i + d], list[i]]; draw(); };
    function draw() {
      rowsBox.replaceChildren(
        ...(list.length
          ? list.map((u, i) =>
              h("div", { class: "yi-frow" },
                h("span", { class: "yi-fnum", text: String(i + 1) }),
                h("span", { class: "yi-ftitle", dir: "rtl", text: titleOf(u) }),
                h("button", { type: "button", class: "yi-btn", title: "Move up", "aria-label": "Move up", disabled: i === 0, onclick: () => move(i, -1) }, "↑"),
                h("button", { type: "button", class: "yi-btn", title: "Move down", "aria-label": "Move down", disabled: i === list.length - 1, onclick: () => move(i, 1) }, "↓"),
                h("button", { type: "button", class: "yi-btn", title: "Take out of the folder", "aria-label": "Take out of the folder", onclick: () => { list.splice(i, 1); draw(); } }, "✕")))
          : [h("p", { class: "yi-muted" }, "No articles in this folder yet. Add them below.")])
      );
      add.replaceChildren(
        new Option("— Choose an article to add —", ""),
        ...(B.articles || []).filter((a) => !list.includes(a.url)).map((a) => new Option(a.title + (a.draft ? " (not published yet)" : ""), a.url))
      );
    }
    add.addEventListener("change", () => { if (add.value) { list.push(add.value); draw(); } });
    const notDone = h("input", { type: "checkbox" });
    notDone.checked = !!meta.inProgress;
    draw();
    modal("Folder articles",
      h("div", {}, h("p", { class: "yi-muted" }, "Readers see the articles in this order. Number 1 is read first."), rowsBox, field("Add an article", add, "It goes at the end. Move it up with ↑."),
        h("label", { class: "yi-check" }, notDone, ' Not done yet (shows "נאך נישט פארטיג", because more articles are coming). Untick it when the folder is done.')),
      (close) => [
        h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => {
          meta.articles = list;
          if (notDone.checked) meta.inProgress = true; else delete meta.inProgress;
          metaDirty = true;
          refreshDirty();
          close();
          toast("OK. It will be saved when you press Save.");
        } }, "OK"),
      ]);
  }

  // ---------- colors, fonts and sizes ----------
  const COLOR_LABELS = { header: "Header background", headerText: "Menu text", paper: "Page background", surface: "Boxes", ink: "Text", muted: "Gray text", heading: "Headlines", accent: "Accent lines", link: "Links", line: "Borders" };
  const kebab = (k) => k.replace(/[A-Z]/g, (x) => "-" + x.toLowerCase());
  const DEFAULT_SIZES = { textSize: 16, storySize: 115, headlineSize: 100, menuSize: 100 };
  async function loadTheme() {
    if (theme) return theme;
    const css = await (await fetch("/site/theme.css", { cache: "no-store" })).text();
    const m = /\/\*theme (\{[\s\S]*?\}) \*\//.exec(css);
    theme = m ? JSON.parse(m[1]) : null;
    if (!theme) throw new Error("no theme");
    theme.customFonts = theme.customFonts || [];
    if (!theme.menuFont) theme.menuFont = theme.bodyFont;
    for (const [k, v] of Object.entries(DEFAULT_SIZES)) if (theme[k] == null) theme[k] = v;
    const cs = getComputedStyle(document.documentElement);
    for (const mode of ["light", "dark"]) {
      theme[mode] = theme[mode] || {};
      if (!theme[mode].header) theme[mode].header = theme[mode].paper || "#ffffff";
      if (!theme[mode].headerText) theme[mode].headerText = theme[mode].ink || cs.getPropertyValue("--ink").trim() || "#062651";
    }
    fillFonts();
    return theme;
  }
  loadTheme().catch(() => {});
  fillFonts();

  function previewTheme() {
    if (!theme) return;
    let st = $("#yi-theme-live");
    if (!st) { st = h("style", { id: "yi-theme-live" }); document.head.append(st); }
    const vars = (c) => Object.entries(c).map(([k, v]) => `--${kebab(k)}:${v};`).join("");
    const faces = theme.customFonts.filter((f) => f.preview).map((f) => `@font-face{font-family:"${f.name}";src:url("${f.preview}");font-weight:${f.weight}}`).join("");
    const stack = (n) => `"${n}", "Heebo", Arial, sans-serif`;
    st.textContent = `${faces}:root{--font-body:${stack(theme.bodyFont)};--font-head:${stack(theme.headingFont)};--font-menu:${stack(theme.menuFont || theme.bodyFont)};--text-size:${theme.textSize}px;--story-size:${theme.storySize / 100}rem;--head-scale:${theme.headlineSize / 100};--menu-size:${theme.menuSize / 100}rem;--heading-weight:${theme.headingWeight};${vars(theme.light)}}:root[data-theme="dark"]{${vars(theme.dark)}}`;
  }

  async function designPanel() {
    try { await loadTheme(); } catch { return toast("Couldn't load the design settings. Please try again."); }
    const before = JSON.stringify(theme);
    const change = () => { themeDirty = true; previewTheme(); refreshDirty(); };
    const colorRow = (mode) =>
      h("div", { class: "yi-colors" }, h("h3", { text: mode === "light" ? "Light mode ☀" : "Dark mode ☾" }),
        ...Object.keys(COLOR_LABELS).map((k) => field(COLOR_LABELS[k], h("input", { type: "color", value: theme[mode][k] || "#ffffff", oninput: (e) => { theme[mode][k] = e.target.value; change(); } }))),
        h("button", { type: "button", class: "yi-btn", onclick: () => { document.documentElement.setAttribute("data-theme", mode); } }, "Show me"));
    const fontSel = (key) => {
      const s = h("select", { onchange: (e) => { theme[key] = e.target.value; change(); } });
      for (const f of fonts()) s.append(new Option(f, f));
      s.value = theme[key];
      return s;
    };
    const slider = (key, min, max, unit) => {
      const out = h("span", { class: "yi-w", text: theme[key] + unit });
      const r = h("input", { type: "range", min, max, step: 1, value: theme[key], oninput: (e) => { theme[key] = Number(e.target.value); out.textContent = theme[key] + unit; change(); } });
      return h("div", { class: "yi-slider" }, r, out);
    };
    const weight = h("select", { onchange: (e) => { theme.headingWeight = Number(e.target.value); change(); } }, ...[[300, "Thin"], [400, "Normal"], [600, "Semi-bold"], [700, "Bold"], [800, "Extra bold"]].map(([v, l]) => new Option(l, v)));
    weight.value = String(theme.headingWeight);
    const uploadFont = h("button", { type: "button", class: "yi-btn", onclick: () => pickImages(async (files) => {
      const f = files[0];
      if (!f) return;
      const ext = (f.name.split(".").pop() || "").toLowerCase();
      if (!["woff2", "woff", "otf", "ttf"].includes(ext)) return toast("A font file must be woff2, woff, otf or ttf.");
      if (f.size > 4_000_000) return toast("That font file is too big.");
      const name = (prompt("Name for this font:", f.name.replace(/\.[^.]+$/, "")) || "").trim().replace(/[^\p{L}\p{N} ._-]/gu, "").slice(0, 60);
      if (!name) return;
      const id = "f" + Math.random().toString(36).slice(2, 10);
      const path = uploadPath(f.name, ext, "fonts");
      uploads.set(id, { blob: f, path, font: true });
      theme.customFonts = theme.customFonts.filter((c) => c.name !== name);
      theme.customFonts.push({ name, file: "/" + path, weight: 400, preview: URL.createObjectURL(f), upload: id });
      change();
      close();
      designPanel();
    }, ".woff2,.woff,.otf,.ttf") }, "⬆ Upload a font");
    const close = modal("Site design: colors, fonts and sizes",
      h("div", { class: "yi-design" },
        h("h3", { text: "Sizes" }),
        h("div", { class: "yi-grid2" },
          field("Text size (whole site)", slider("textSize", 12, 24, "px")),
          field("News and article text", slider("storySize", 80, 180, "%")),
          field("Headline size", slider("headlineSize", 60, 160, "%")),
          field("Menu size", slider("menuSize", 70, 160, "%"))),
        h("button", { type: "button", class: "yi-btn", onclick: () => { Object.assign(theme, DEFAULT_SIZES); change(); close(); designPanel(); } }, "Sizes like the first site"),
        h("h3", { text: "Fonts" }),
        h("div", { class: "yi-grid2" }, field("Headline font", fontSel("headingFont")), field("Text font", fontSel("bodyFont")), field("Menu font", fontSel("menuFont")), field("Headline weight", weight)),
        uploadFont,
        h("h3", { text: "Colors" }),
        h("div", { class: "yi-grid2" }, colorRow("light"), colorRow("dark"))),
      (c) => [
        h("button", { type: "button", class: "yi-btn", onclick: () => { theme = JSON.parse(before); themeDirty = before !== JSON.stringify(theme) && themeDirty; previewTheme(); c(); } }, "Undo changes"),
        h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => { c(); if (themeDirty) toast("OK. It will be saved when you press Save."); } }, "OK"),
      ]);
  }

  // ---------- new page ----------
  function newPageDialog() {
    const type = h("select", {}, new Option("News", "news"), new Option("Flash update", "flash"), new Option("Article", "article"), new Option("Folder (a few articles on one subject)", "folder"), new Option("Cartoon", "cartoon"));
    const slug = h("input", { type: "text", dir: "ltr", placeholder: "e.g. herzog-meeting" });
    modal("New page", h("div", {}, field("Kind of page", type), field("Short English name for the address (optional)", slug, "It becomes part of the link, for example yidisrael.com/news/herzog-meeting-2026-11-30")), (close) => [
      h("button", { type: "button", class: "yi-btn yi-primary", onclick: async () => {
        if (changed() && !confirm("You haven't saved this page. Continue anyway?")) return;
        close();
        toast("Making the new page...", 0);
        try {
          const flash = type.value === "flash";
          const r = await api("/api/new", { type: flash ? "news" : type.value, flash, slug: slug.value });
          saving = true;
          location.href = "/edit/open?path=" + encodeURIComponent(r.path);
        } catch (err) { toast(err.message, 9000); }
      } }, "Create"),
    ]);
  }

  // ---------- saving ----------
  async function api(url, body) {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) throw new Error(data.error || "Something went wrong (" + res.status + ").");
    return data;
  }

  const toBase64 = (blob) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });

  function cleanRegion(region) {
    const copy = region.cloneNode(true);
    for (const el of $$(".yi-sel", copy)) el.classList.remove("yi-sel");
    for (const img of $$("img[data-placeholder]", copy)) (img.closest("figure") || img).remove();
    for (const el of $$("[draggable]", copy)) el.removeAttribute("draggable");
    for (const el of $$("[contenteditable]", copy)) el.removeAttribute("contenteditable");
    for (const el of $$("font", copy)) el.replaceWith(...el.childNodes);
    for (const sp of $$("span", copy)) if (!sp.attributes.length) sp.replaceWith(...sp.childNodes);
    const used = new Set();
    for (const img of $$("img[data-upload]", copy)) {
      const u = uploads.get(img.dataset.upload);
      if (u) { img.setAttribute("src", "/" + u.path); used.add(img.dataset.upload); }
      img.removeAttribute("data-upload");
    }
    for (const n of [...copy.childNodes]) if (n.nodeType === 8) n.remove();
    return { html: copy.innerHTML.replace(/\/edit\/raw\//g, "/").trim(), used };
  }

  function askPublish() {
    return new Promise((resolve) => {
      const close = modal("Publish?", h("p", {}, "This page is not published yet. Once you publish it, it shows in the news and article lists."), (c) => [
        h("button", { type: "button", class: "yi-btn", onclick: () => { c(); resolve(false); } }, "Just save, don't publish yet"),
        h("button", { type: "button", class: "yi-btn yi-primary", onclick: () => { c(); resolve(true); } }, "Publish"),
      ]);
      void close;
    });
  }

  async function save() {
    if (saving) return false;
    checkpoint();
    deselect();
    let publish = false;
    if (meta.draft) publish = await askPublish();
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = "⏳ Saving...";
    toast("Saving...", 0);
    let ok = false;
    try {
      const body = { path: B.path, sha: B.sha };
      const c = cleanRegion(content);
      body.content = c.html;
      const used = new Set(c.used);
      const now = state();
      const idx = regionList.indexOf(header);
      if (header && now[idx] !== initial[idx]) { const r = cleanRegion(header); body.header = r.html; r.used.forEach((u) => used.add(u)); }
      const fdx = regionList.indexOf(footer);
      if (footer && now[fdx] !== initial[fdx]) { const r = cleanRegion(footer); body.footer = r.html; r.used.forEach((u) => used.add(u)); }
      if (metaDirty) body.meta = { date: meta.date || "", article: meta.article || "", flash: !!meta.flash, ...(meta.type === "cartoon" ? { side: meta.side || "" } : {}), ...(meta.type === "folder" ? { articles: meta.articles || [], inProgress: !!meta.inProgress } : {}) };
      if (themeDirty && theme) {
        body.theme = { ...theme, customFonts: theme.customFonts.map(({ name, file, weight }) => ({ name, file, weight })) };
        for (const f of theme.customFonts) if (f.upload) used.add(f.upload);
      }
      if (publish) body.publish = true;
      const share = shareUpload && uploads.get(shareUpload);
      if (share) { body.shareImage = share.path; used.add(shareUpload); }
      body.files = [];
      for (const id of used) {
        const u = uploads.get(id);
        if (u) body.files.push({ path: u.path, data: await toBase64(u.blob) });
      }
      const r = await api("/api/save", body);
      B.sha = r.sha || B.sha;
      // pictures are in GitHub now; show them from there until the site is rebuilt
      for (const img of $$("img[data-upload]")) {
        const u = uploads.get(img.dataset.upload);
        if (u && used.has(img.dataset.upload)) { img.src = "/edit/raw/" + u.path; img.removeAttribute("data-upload"); }
      }
      if (share) {
        const m = shareMeta();
        if (m) m.content = location.origin + "/" + share.path;
        shareUpload = null;
      }
      for (const id of used) uploads.delete(id);
      if (theme) for (const f of theme.customFonts) delete f.upload;
      if (publish) { delete meta.draft; $$(".yi-draft").forEach((e) => e.remove()); fitBar(); }
      const s = state();
      regionList.forEach((_, i) => (initial[i] = s[i]));
      themeDirty = false;
      metaDirty = false;
      refreshDirty();
      try { if (r.saveId) sessionStorage.setItem("yi-pending", JSON.stringify({ id: r.saveId, t: Date.now(), path: B.path, url: r.url || pageUrl })); } catch {}
      toast(r.draft ? "✓ Saved (not published yet)." : "✓ Saved. Visitors see it in 1 to 2 minutes. Keep editing, or press Done.", 10000);
      ok = true;
    } catch (err) {
      toast("✗ Not saved: " + err.message, 20000);
    } finally {
      saving = false;
      saveBtn.disabled = false;
      saveBtn.textContent = ok ? "✓ Saved" : "💾 Save";
      saveBtn.classList.toggle("yi-saved", ok);
      refreshDirty();
    }
    return ok;
  }

  // Done: close the editor and show the normal page
  function exit() {
    leave(pageUrl, true);
  }
})();
