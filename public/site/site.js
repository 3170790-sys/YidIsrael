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
      var kinds = { n: "נייעס", f: "בליץ נייעס", a: "ארטיקל" }, found = [];
      list.forEach(function (e) {
        var inTitle = find(e.t, words), inText = find(e.x, words);
        if (inTitle || inText) found.push({ e: e, snip: inText || "" });
      });
      var head = found.length ? "געפונען " + found.length + " פאר „" + escH(query) + "“" : "גארנישט געפונען פאר „" + escH(query) + "“";
      box.innerHTML = "<p class=\"search-count\">" + head + "</p><ul class=\"search-list\">" + found.map(function (f) {
        return "<li><a href=\"" + escH(f.e.u) + "\"><span class=\"search-meta\"><b>" + kinds[f.e.k] + "</b>" + (f.e.d ? " · " + fmt(f.e.d) : "") + "</span><strong>" + escH(f.e.t) + "</strong>" + (f.snip ? "<span class=\"search-snip\">" + f.snip + "</span>" : "") + "</a></li>";
      }).join("") + "</ul>";
    }).catch(function () { box.innerHTML = "<p class=\"search-count\">די זוך ארבעט נישט יעצט. פרובירט נאכאמאל.</p>"; });
  }

  if (window.YI_EDIT || !/(?:^|;\s*)yi_editor=1/.test(document.cookie)) return;
  var path = document.querySelector('meta[name="yi:path"]');
  if (!path) return;
  var a = document.createElement("a");
  a.href = "/edit/open?path=" + encodeURIComponent(path.content);
  a.textContent = "✎ Edit";
  a.title = "Edit this page";
  a.setAttribute("style", "position:fixed;bottom:18px;left:18px;z-index:50;background:#1538b0;color:#fff;padding:12px 18px;border-radius:999px;font:700 16px/1 Arial,sans-serif;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.25)");
  document.body.appendChild(a);
})();
