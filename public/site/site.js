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
