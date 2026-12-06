// Light/dark switch, the back button, and the edit button for the site owner.
(function () {
  var root = document.documentElement;
  document.addEventListener("click", function (e) {
    var back = e.target.closest && e.target.closest("[data-back]");
    if (back && !window.YI_EDIT) {
      // go back to where you were on this site; if you came from outside, go to the news
      var fromHere = false;
      try { fromHere = document.referrer && new URL(document.referrer).host === location.host; } catch (err) {}
      if (fromHere && history.length > 1) { e.preventDefault(); history.back(); }
      return;
    }
    var b = e.target.closest && e.target.closest(".theme-toggle");
    if (!b) return;
    var t = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", t);
    try { localStorage.setItem("yi-theme", t); } catch (err) {}
  });
  // after a save in the editor: show him his new version right away, and tell him when everyone sees it
  (function () {
    if (window.YI_EDIT) return;
    var pend = null;
    try { pend = JSON.parse(sessionStorage.getItem("yi-pending") || "null"); } catch (err) {}
    if (!pend || !pend.id) return;
    if (Date.now() - pend.t > 15 * 60 * 1000) { try { sessionStorage.removeItem("yi-pending"); } catch (err) {} return; }
    var bar = null, tries = 0, swapped = false;
    var here = location.pathname.replace(/\.html$/, "").replace(/\/+$/, "") || "/";
    var mine = pend.path && pend.url && here === (String(pend.url).replace(/\/+$/, "") || "/");
    function show(msg) {
      if (!bar) {
        bar = document.createElement("div");
        bar.setAttribute("style", "position:fixed;top:0;left:0;right:0;z-index:60;background:#1f7a3a;color:#fff;font:600 15px/1.4 Arial,sans-serif;padding:10px 16px;text-align:center;direction:ltr;box-shadow:0 2px 10px rgba(0,0,0,.2)");
        document.body.appendChild(bar);
      }
      bar.textContent = msg;
    }
    function hide(ms) { setTimeout(function () { if (bar) { bar.remove(); bar = null; } }, ms); }
    // the saved copy, straight from where it is stored, until the site has the new version
    function swapIn() {
      fetch("/edit/view?path=" + encodeURIComponent(pend.path), { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.ok ? r.text() : null; }).then(function (html) {
        if (!html) return;
        var doc = new DOMParser().parseFromString(html, "text/html");
        ['[data-editable="content"]', '[data-part="header"]', '[data-part="footer"]'].forEach(function (sel) {
          var from = doc.querySelector(sel), to = document.querySelector(sel);
          if (from && to) to.innerHTML = from.innerHTML;
        });
        if (doc.title) document.title = doc.title;
        swapped = true;
      }).catch(function () {});
    }
    function check() {
      fetch("/site/last-save.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : {}; }).then(function (j) {
        if (j && j.id === pend.id) {
          try { sessionStorage.removeItem("yi-pending"); } catch (err) {}
          if (!bar) return;
          if (swapped) { show("✓ Your change is live for everyone now."); hide(4000); }
          else { show("✓ Your change is live. Loading it now..."); location.reload(); }
          return;
        }
        if (++tries > 90) { show("✓ Your change is saved. The site is taking longer than usual to update for visitors."); hide(8000); return; }
        if (tries === 1 && mine) swapIn();
        show(mine ? "✓ Saved. You're seeing your new version. Visitors see it in 1 to 2 minutes." : "✓ Your change is saved. The site is updating now (1 to 2 minutes).");
        setTimeout(check, 8000);
      }).catch(function () { setTimeout(check, 8000); });
    }
    check();
  })();

  // search: one word finds that whole word; two or more words find them together, in that order
  var results = document.getElementById("search-results");
  var q = "";
  try { q = (new URLSearchParams(location.search).get("q") || "").trim(); } catch (err) {}
  document.querySelectorAll('input[name="q"]').forEach(function (i) { if (q && !i.value) i.value = q; });
  if (results && !window.YI_EDIT && q) runSearch(q, results);

  function norm(t) {
    return String(t).normalize("NFKD")
      .replace(/־/g, " ")
      .replace(/[֑-ׇ̀-ͯ]/g, "")
      .replace(/װ/g, "וו").replace(/ױ/g, "וי").replace(/ײ/g, "יי")
      .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function escH(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function fmt(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(d || "");
    if (!m) return "";
    var months = ["יאנואר", "פעברואר", "מערץ", "אפריל", "מאי", "יוני", "יולי", "אויגוסט", "סעפטעמבער", "אקטאבער", "נאוועמבער", "דעצעמבער"];
    var s = Number(m[3]) + " " + months[Number(m[2]) - 1] + " " + m[1];
    if (m[4]) { var h = Number(m[4]); s += " · " + (h % 12 || 12) + ":" + m[5] + " " + (h < 12 ? "AM" : "PM"); }
    return s;
  }
  // finds the query words in a row; gives back a short piece of text around them, the match marked
  function find(text, words) {
    var toks = text.split(/\s+/), flat = [];
    toks.forEach(function (tok, ti) { norm(tok).split(" ").forEach(function (w) { if (w) flat.push([w, ti]); }); });
    for (var i = 0; i + words.length <= flat.length; i++) {
      var ok = true;
      for (var j = 0; j < words.length; j++) if (flat[i + j][0] !== words[j]) { ok = false; break; }
      if (!ok) continue;
      var a = flat[i][1], b = flat[i + words.length - 1][1], from = Math.max(0, a - 14), to = Math.min(toks.length, b + 15), out = [];
      for (var k = from; k < to; k++) out.push(k >= a && k <= b ? "<mark>" + escH(toks[k]) + "</mark>" : escH(toks[k]));
      return (from > 0 ? "… " : "") + out.join(" ") + (to < toks.length ? " …" : "");
    }
    return null;
  }
  function runSearch(query, box) {
    var words = norm(query).split(" ").filter(Boolean);
    if (!words.length) return;
    box.innerHTML = "<p class=\"search-count\">זוכט…</p>";
    fetch("/site/search.json").then(function (r) { return r.json(); }).then(function (list) {
      var kinds = { n: "נייעס", f: "בליץ נייעס", a: "ארטיקל", c: "קאריקאטור", m: "חבר כנסת" }, found = [], members = [];
      list.forEach(function (e) {
        var inTitle = find(e.t, words), inText = find(e.x, words);
        if (!inTitle && !inText) return;
        // a member whose name was searched comes first, before the news about him
        if (e.k === "m" && inTitle) members.push({ e: e, snip: escH(e.x || "") });
        else found.push({ e: e, snip: inText || "" });
      });
      found = members.concat(found);
      var head = found.length ? "געפונען " + found.length + " פאר „" + escH(query) + "“" : "גארנישט געפונען פאר „" + escH(query) + "“";
      box.innerHTML = "<p class=\"search-count\">" + head + "</p><ul class=\"search-list\">" + found.map(function (f) {
        return "<li><a href=\"" + escH(f.e.u) + "\"><span class=\"search-meta\"><b>" + kinds[f.e.k] + "</b>" + (f.e.d ? " · " + fmt(f.e.d) : "") + "</span><strong>" + escH(f.e.t) + "</strong>" + (f.snip ? "<span class=\"search-snip\">" + f.snip + "</span>" : "") + "</a></li>";
      }).join("") + "</ul>";
    }).catch(function () { box.innerHTML = "<p class=\"search-count\">די זוך ארבעט נישט יעצט. פרובירט נאכאמאל.</p>"; });
  }

  // what this reader has read: kept only in this browser (nothing is sent anywhere).
  // Ticks on read articles, "you read 2 of 5" on folders, and the "I read it" button.
  (function () {
    var KEY = "yi-read";
    var read = {};
    try { (JSON.parse(localStorage.getItem(KEY) || "[]") || []).forEach(function (u) { read[u] = 1; }); } catch (err) {}
    var clean = function (u) { return String(u || "").replace(/\.html$/, "").replace(/\/+$/, "") || "/"; };
    function store() { try { localStorage.setItem(KEY, JSON.stringify(Object.keys(read).slice(-500))); } catch (err) {} }
    function paint() {
      document.querySelectorAll("[data-read-url]").forEach(function (el) {
        el.classList.toggle("is-read", !!read[clean(el.getAttribute("data-read-url"))]);
      });
      document.querySelectorAll("[data-folder-urls]").forEach(function (el) {
        var urls = [];
        try { urls = JSON.parse(el.getAttribute("data-folder-urls")) || []; } catch (err) {}
        var done = urls.filter(function (u) { return read[clean(u)]; }).length;
        var count = el.querySelector(".read-count");
        var bar = el.querySelector(".read-bar i");
        if (count) count.textContent = !done ? (urls.length === 1 ? "1 ארטיקל" : urls.length + " ארטיקלען") : done === urls.length ? "✓ דו האסט געליינט אלע " + urls.length : "דו האסט געליינט " + done + " פון " + urls.length;
        if (bar) bar.style.width = (urls.length ? Math.round((done / urls.length) * 100) : 0) + "%";
        el.classList.toggle("has-read", done > 0);
        el.classList.toggle("all-read", done > 0 && done === urls.length);
      });
      // on a folder page: the button goes to the first article not read yet
      var start = document.querySelector("[data-first-unread]");
      if (start) {
        var items = [].slice.call(document.querySelectorAll(".folder-list [data-read-url]"));
        var first = items.filter(function (li) { return !read[clean(li.getAttribute("data-read-url"))]; })[0];
        var anyRead = items.some(function (li) { return read[clean(li.getAttribute("data-read-url"))]; });
        if (first && anyRead) { start.href = first.getAttribute("data-read-url"); start.textContent = "ליין ווייטער"; }
        start.hidden = !first;
      }
      document.querySelectorAll("[data-read-toggle]").forEach(function (b) {
        var on = !!read[clean(b.getAttribute("data-read-toggle"))];
        b.setAttribute("aria-pressed", on ? "true" : "false");
        b.classList.toggle("is-read", on);
      });
    }
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-read-toggle]");
      if (!b) return;
      var u = clean(b.getAttribute("data-read-toggle"));
      if (read[u]) delete read[u]; else read[u] = 1;
      store();
      paint();
    });
    paint();
    // another tab marked something: show it here too
    window.addEventListener("storage", function (e) {
      if (e.key !== KEY) return;
      read = {};
      try { (JSON.parse(e.newValue || "[]") || []).forEach(function (u) { read[u] = 1; }); } catch (err) {}
      paint();
    });
    // coming back with the back button shows the page from memory: paint it again
    window.addEventListener("pageshow", function (e) { if (e.persisted) { try { read = {}; (JSON.parse(localStorage.getItem(KEY) || "[]") || []).forEach(function (u) { read[u] = 1; }); } catch (err) {} paint(); } });
  })();

  if (window.YI_EDIT || !/(?:^|;\s*)yi_editor=1/.test(document.cookie)) return;
  var path = document.querySelector('meta[name="yi:path"]');
  if (!path) return;
  var a = document.createElement("a");
  a.href = "/edit/open?path=" + encodeURIComponent(path.content);
  a.textContent = "✎ Edit this page";
  a.title = "Edit this page";
  a.setAttribute("style", "position:fixed;bottom:18px;left:18px;z-index:50;background:#1538b0;color:#fff;padding:12px 18px;border-radius:999px;font:700 16px/1 Arial,sans-serif;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.25)");
  document.body.appendChild(a);
})();

// a video shows its own picture while the player loads.
// A Google Drive video plays in the page's own player (also on phones, right in the page):
// the file comes through /api/video/<id>. If that ever fails, it falls back to Drive's
// player: inside the page on a computer, or a tap that opens it full-size on a phone.
(function () {
  var figs = document.querySelectorAll("figure.video");
  var phone = false;
  try { phone = window.matchMedia("(hover: none), (max-width: 700px)").matches; } catch (err) {}
  var PLAY = "\u05e9\u05e4\u05d9\u05dc\u05df \u05d3\u05d9 \u05d5\u05d5\u05d9\u05d3\u05e2\u05d0";
  function fallback(frame, vid, ifr, id, p) {
    if (!vid.parentNode) return;
    if (!phone) { frame.replaceChild(ifr, vid); return; }
    var a = document.createElement("a");
    a.className = "video-tap";
    a.href = "https://drive.google.com/file/d/" + id + "/preview";
    a.target = "_blank";
    a.rel = "noopener";
    a.setAttribute("aria-label", PLAY);
    a.innerHTML = '<span class="video-play" aria-hidden="true"></span>';
    frame.replaceChild(a, vid);
    frame.style.background = p ? '#000 url("' + p + '") center / cover no-repeat' : "#000";
  }
  for (var i = 0; i < figs.length; i++) {
    var fig = figs[i];
    var p = fig.getAttribute("data-poster") || "";
    if (!/^\/uploads\/[\w\/.-]+$/.test(p)) p = "";
    var frame = fig.querySelector(".frame");
    if (!frame) continue;
    if (p) frame.style.background = '#000 url("' + p + '") center / contain no-repeat';
    var ifr = frame.querySelector("iframe");
    var m = ifr && /^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/preview/.exec(ifr.getAttribute("src") || "");
    if (!m || window.YI_EDIT) continue;
    var vid = document.createElement("video");
    vid.className = "video-own";
    vid.controls = true;
    vid.preload = "none";
    vid.setAttribute("playsinline", "");
    vid.setAttribute("webkit-playsinline", "");
    vid.setAttribute("aria-label", PLAY);
    if (p) vid.poster = p;
    vid.src = "/api/video/" + m[1];
    (function (frame, vid, ifr, id, p) {
      vid.addEventListener("error", function () { fallback(frame, vid, ifr, id, p); });
    })(frame, vid, ifr, m[1], p);
    frame.replaceChild(vid, ifr);
  }
})();

// On a news item, flash or article: links to the people and ministries it talks about,
// taken from the ווער איז ווער page (/who). Each entry there has an id and data-names
// ("name|other spelling|..."), so editing that page keeps these links up to date.
(function () {
  if (window.YI_EDIT) return;
  var type = document.documentElement.getAttribute("data-type");
  if (!/^(news|article|cartoon)$/.test(type || "")) return;
  var box = document.querySelector('.story [data-editable="content"]');
  if (!box || !window.fetch || !window.DOMParser) return;
  var HE = "א-ת";
  function norm(t) {
    return String(t || "").replace(/[֑-ׇ]/g, "").replace(/[׳’‘`]/g, "'").replace(/[״“”]/g, '"').replace(/[־\-]/g, " ").replace(/\s+/g, " ");
  }
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  fetch("/who").then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
    if (!html) return;
    var doc = new DOMParser().parseFromString(html, "text/html");
    var text = " " + norm(box.textContent) + " ";
    var found = [];
    [].forEach.call(doc.querySelectorAll("[id][data-names]"), function (el) {
      var names = el.getAttribute("data-names").split("|");
      var at = -1;
      names.forEach(function (n) {
        n = norm(n).trim();
        if (n.length < 3) return;
        var m = new RegExp("(^|[^" + HE + "])" + escRe(n) + "(?![" + HE + "])").exec(text);
        if (m && (at < 0 || m.index < at)) at = m.index;
      });
      if (at < 0) return;
      var label = el.querySelector("b, .who-role");
      var own = el.querySelector("a.who-a");
      var name = label ? (label.firstChild && label.firstChild.nodeType === 3 ? label.firstChild.nodeValue : label.textContent) : names[0];
      found.push({ at: at, id: el.id, href: own ? own.getAttribute("href") : "", name: String(name).trim() });
    });
    if (!found.length) return;
    found.sort(function (a, b) { return a.at - b.at; });
    var div = document.createElement("div");
    div.className = "who-links";
    var head = document.createElement("span");
    head.textContent = "ווער איז ווער:";
    div.appendChild(head);
    found.slice(0, 10).forEach(function (f) {
      var a = document.createElement("a");
      a.href = f.href || "/who#" + f.id;
      a.textContent = f.name;
      div.appendChild(a);
    });
    box.parentNode.insertBefore(div, box.nextSibling);
  }).catch(function () {});
})();

// phones: the menu slides sideways, so bring the tab of this page into view
(function () {
  var cur = document.querySelector("nav a[aria-current]");
  var nav = cur && cur.parentNode;
  if (!nav || nav.scrollWidth <= nav.clientWidth + 2) return;
  var n = nav.getBoundingClientRect(), c = cur.getBoundingClientRect();
  if (c.left < n.left + 20) nav.scrollLeft -= (n.left + 20 - c.left);
  else if (c.right > n.right) nav.scrollLeft += (c.right - n.right + 20);
})();

// ווער איז ווער (/who) and the 25th Knesset page: search by name, and on /who
// a choice between the letter order and a view by party. Built here, not in the
// page, so the editor never saves it.
(function () {
  if (window.YI_EDIT) return;
  var lists = document.querySelectorAll(".who-section .who-names");
  if (!lists.length) return;
  var root = document.documentElement;
  var hasLetters = !!document.querySelector(".who-section .who-letter");
  var onWho = location.pathname.replace(/\/$/, "") === "/who";
  function norm(t) {
    return String(t || "").replace(/[֑-ׇ]/g, "").replace(/[׳’‘`']/g, "").replace(/[״“”"]/g, "").replace(/[־\-]/g, " ").replace(/\s+/g, " ").trim();
  }
  var MERGE = { "דגל התורה": "יהדות התורה", "חומת תורת ישראל": "יהדות התורה" };
  // the party view: inside each part (coalition, opposition) a group per party, the biggest first
  if (hasLetters) {
    [].forEach.call(document.querySelectorAll(".who-section"), function (sec) {
      var letters = sec.querySelectorAll(".who-letter");
      if (!letters.length) return;
      var groups = {}, order = [];
      [].forEach.call(sec.querySelectorAll(".who-letter .who-names > li"), function (li) {
        var p = li.querySelector(".who-party");
        var name = p ? p.textContent.trim() : "";
        var key = MERGE[name] || name;
        if (!groups[key]) { groups[key] = []; order.push(key); }
        var c = li.cloneNode(true);
        c.setAttribute("data-of", li.id);
        c.removeAttribute("id");
        groups[key].push(c);
      });
      order.sort(function (a, b) { return groups[b].length - groups[a].length; });
      var box = document.createElement("div");
      box.className = "who-parties";
      order.forEach(function (key) {
        var g = document.createElement("div");
        g.className = "who-party-group";
        var h = document.createElement("h3");
        h.textContent = key + " ";
        var n = document.createElement("span");
        n.textContent = "(" + groups[key].length + ")";
        h.appendChild(n);
        g.appendChild(h);
        var ul = document.createElement("ul");
        ul.className = "who-names";
        groups[key].forEach(function (li) { ul.appendChild(li); });
        g.appendChild(ul);
        box.appendChild(g);
      });
      var last = letters[letters.length - 1];
      last.parentNode.insertBefore(box, last.nextSibling);
    });
  }
  // the tools bar, above the first list of members
  var first = lists[0].closest(".who-section");
  var bar = document.createElement("div");
  bar.className = "who-tools";
  var input = document.createElement("input");
  input.type = "search";
  input.className = "who-find";
  input.placeholder = "זוך א חבר כנסת לויטן נאמען";
  input.setAttribute("aria-label", "זוך א חבר כנסת לויטן נאמען");
  input.setAttribute("enterkeyhint", "search");
  bar.appendChild(input);
  var setView = function () {};
  if (hasLetters) {
    var view = document.createElement("div");
    view.className = "who-view";
    view.setAttribute("role", "group");
    var bAbc = document.createElement("button");
    bAbc.type = "button";
    bAbc.textContent = "לויטן אלף בית";
    var bParty = document.createElement("button");
    bParty.type = "button";
    bParty.textContent = "לויט פארטיי";
    view.appendChild(bAbc);
    view.appendChild(bParty);
    bar.appendChild(view);
    setView = function (v, save) {
      var party = v === "party";
      root.classList.toggle("who-by-party", party);
      bParty.setAttribute("aria-pressed", party ? "true" : "false");
      bAbc.setAttribute("aria-pressed", party ? "false" : "true");
      if (save) try { localStorage.setItem("yi-who-view", party ? "party" : "abc"); } catch (e) {}
      if (input.value) find();
    };
    bAbc.addEventListener("click", function () { setView("abc", true); });
    bParty.addEventListener("click", function () { setView("party", true); });
    var saved = "abc";
    try { saved = localStorage.getItem("yi-who-view") || "abc"; } catch (e) {}
    if (location.hash === "#by-party") saved = "party";
    setView(saved, false);
  }
  var prev = document.createElement("a");
  prev.className = "who-prev";
  if (onWho) { prev.href = "/who/knesset-25"; prev.textContent = "די פריערדיגע כנסת (25סטע)"; }
  else { prev.href = "/who"; prev.textContent = "די יעצטיגע כנסת (26סטע)"; }
  bar.appendChild(prev);
  first.parentNode.insertBefore(bar, first);
  var none = document.createElement("p");
  none.className = "who-none who-hide";
  none.textContent = "קיינער מיט דעם נאמען.";
  bar.parentNode.insertBefore(none, bar.nextSibling);
  // search: every word typed must be in the name
  function find() {
    var words = norm(input.value).split(" ").filter(Boolean);
    var any = false;
    [].forEach.call(document.querySelectorAll(".who-section .who-names > li"), function (li) {
      var b = li.querySelector("b");
      var hay = " " + norm((li.getAttribute("data-names") || "") + " " + (b ? b.textContent : "")) + " ";
      var ok = words.every(function (w) { return hay.indexOf(w) >= 0; });
      li.classList.toggle("who-hide", !ok);
    });
    [].forEach.call(document.querySelectorAll(".who-letter, .who-party-group"), function (g) {
      g.classList.toggle("who-hide", !g.querySelector(".who-names > li:not(.who-hide)"));
    });
    // while searching, show only the lists, not the ministries and the long notes
    [].forEach.call(document.querySelectorAll(".who-section"), function (sec) {
      var has = sec.querySelector(".who-names");
      sec.classList.toggle("who-hide", words.length > 0 && (!has || !sec.querySelector(".who-names > li:not(.who-hide)")));
    });
    var scope = !hasLetters ? ".who-names" : root.classList.contains("who-by-party") ? ".who-parties .who-names" : ".who-letter .who-names";
    any = !!document.querySelector(".who-section " + scope + " > li:not(.who-hide)");
    none.classList.toggle("who-hide", !words.length || any);
  }
  input.addEventListener("input", find);
})();
