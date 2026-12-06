// The page at yidisrael.com/upload (only for the signed-in owner).
// Takes videos, PDF scans and pictures of any size.
// It cuts each file into pieces, sends them one by one with retries, then tells
// the Worker to put them together on GitHub. Progress is kept in the phone, so if
// the page is closed halfway, choosing the same file again carries on from there.

export const UPLOAD_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Send files</title>
<style>
:root{--blue:#1538b0;--navy:#062651;--muted:#4b5b78;--line:#d5dcea;--bg:#f4f6fb;--ok:#0a7a3d;--err:#b00020}
*{box-sizing:border-box}
body{margin:0;font:17px/1.5 Arial,Helvetica,sans-serif;background:var(--bg);color:var(--navy)}
main{max-width:560px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:1.6rem;margin:4px 0 4px;color:var(--blue)}
.muted{color:var(--muted);font-size:.92rem}
.card{background:#fff;border-radius:14px;box-shadow:0 6px 24px #06265118;padding:16px;margin-top:16px}
.pick{display:block;text-align:center;border:2px dashed var(--blue);border-radius:12px;padding:26px 12px;color:var(--blue);font-weight:700;font-size:1.15rem;cursor:pointer;background:#f7f9ff}
.pick input{display:none}
.file{border-top:1px solid var(--line);padding-top:14px;margin-top:14px}
.file:first-child{border-top:0;margin-top:0;padding-top:0}
.fname{font-weight:700;word-break:break-all}
textarea{width:100%;min-height:84px;font:inherit;padding:10px 12px;border:1px solid #b9c3d8;border-radius:8px;margin-top:8px;resize:vertical}
.bar{height:14px;background:#e6ebf5;border-radius:8px;overflow:hidden;margin-top:10px}
.bar i{display:block;height:100%;width:0;background:var(--blue);transition:width .3s}
.state{margin-top:6px;font-size:.95rem}
.done .bar i{background:var(--ok)}
.done .state{color:var(--ok);font-weight:700}
.bad .state{color:var(--err);font-weight:700}
.rm{float:right;background:none;border:0;color:var(--muted);font-size:1.4rem;line-height:1;cursor:pointer}
button.go{width:100%;margin-top:16px;font:700 1.15rem Arial,sans-serif;background:var(--blue);color:#fff;border:0;border-radius:10px;padding:14px;cursor:pointer}
button.go:disabled{background:#8a9bc9;cursor:default}
.note{margin-top:10px;font-size:.92rem;color:var(--muted);text-align:center}
.big{font-size:1.2rem;font-weight:700;color:var(--ok);text-align:center;margin-top:14px}
ul.recent{list-style:none;padding:0;margin:8px 0 0}
ul.recent li{padding:8px 0;border-top:1px solid var(--line);font-size:.95rem}
ul.recent li:first-child{border-top:0}
ul.recent b{word-break:break-all}
[dir=auto]{unicode-bidi:plaintext}
</style>
</head>
<body>
<main>
<h1>Send files</h1>
<div class="muted">Videos, PDF scans and pictures, any size. Pick the file, write what it is, press Send.</div>

<div class="card">
  <label class="pick" id="pickLabel">＋ Choose files<input type="file" id="pick" accept="video/*,image/*,application/pdf,.pdf" multiple></label>
  <div id="files"></div>
  <button class="go" id="go" disabled>Send</button>
  <div class="note" id="note">Keep this page open until it says Done.</div>
  <div class="big" id="big" hidden></div>
</div>

<div class="card">
  <b>Sent lately</b>
  <ul class="recent" id="recent"><li class="muted">Loading…</li></ul>
</div>
</main>

<script>
(function () {
  var FIRST_PIECE = 8 * 1024 * 1024, MIN_PIECE = 1024 * 1024;
  var list = [], busy = false, lock = null;
  var $ = function (id) { return document.getElementById(id); };

  function isPdf(f) { return /pdf/i.test(f.type) || /\.pdf$/i.test(f.name); }
  function mb(n) { return (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB"; }
  function keyOf(f) { return "yi_upload_" + f.name + "_" + f.size + "_" + f.lastModified; }
  function load(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function drop(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function readAsBuffer(blob) {
    if (blob.arrayBuffer) return blob.arrayBuffer();
    return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; r.readAsArrayBuffer(blob); });
  }
  function readAsBase64(blob) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result); ok(s.slice(s.indexOf(",") + 1)); };
      r.onerror = function () { no(r.error || new Error("The phone could not read the file.")); };
      r.readAsDataURL(blob);
    });
  }
  // the id git gives these bytes; the Worker checks GitHub got exactly them
  function gitSha(blob) {
    return readAsBuffer(new Blob(["blob " + blob.size + "\\0", blob])).then(function (buf) {
      return crypto.subtle.digest("SHA-1", buf);
    }).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
    });
  }

  function sendPiece(body, sha, onProgress) {
    return new Promise(function (ok, no) {
      var x = new XMLHttpRequest();
      x.open("POST", "/api/upload/part");
      x.setRequestHeader("content-type", "application/json");
      x.setRequestHeader("x-blob-sha", sha);
      x.timeout = 10 * 60 * 1000;
      x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () {
        var d = {}; try { d = JSON.parse(x.responseText); } catch (e) {}
        if (x.status === 200 && d.sha === sha) ok(d.sha);
        else { var err = new Error(d.error || ("Error " + x.status)); err.status = x.status; no(err); }
      };
      x.onerror = function () { var e = new Error("No connection"); e.status = 0; no(e); };
      x.ontimeout = function () { var e = new Error("Too slow"); e.status = 0; no(e); };
      x.send(body);
    });
  }

  function post(path, data) {
    return fetch(path, { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(data) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { if (!r.ok) { var e = new Error(d.error || ("Error " + r.status)); e.status = r.status; throw e; } return d; }); });
  }

  function render() {
    var box = $("files");
    box.innerHTML = "";
    list.forEach(function (it, i) {
      var div = document.createElement("div");
      div.className = "file" + (it.done ? " done" : "") + (it.bad ? " bad" : "");
      div.innerHTML = (busy || it.done ? "" : '<button class="rm" title="Take off">×</button>') +
        '<div class="fname">' + esc(it.file.name) + ' <span class="muted">(' + mb(it.file.size) + ')</span></div>' +
        '<textarea dir="auto" placeholder="' + (isPdf(it.file) ? "What is this? (which magazine, which issue)" : "What is this? (who, where, what about)") + '"' + (busy || it.done ? " disabled" : "") + '></textarea>' +
        '<div class="bar"><i></i></div><div class="state"></div>';
      var ta = div.querySelector("textarea");
      ta.value = it.desc;
      ta.oninput = function () { it.desc = ta.value; };
      var rm = div.querySelector(".rm");
      if (rm) rm.onclick = function () { list.splice(i, 1); render(); };
      it.el = div;
      box.appendChild(div);
      show(it);
    });
    $("go").disabled = busy || !list.some(function (it) { return !it.done; });
    $("go").textContent = busy ? "Sending…" : "Send";
    $("pickLabel").style.display = busy ? "none" : "";
  }

  function show(it) {
    if (!it.el) return;
    it.el.querySelector(".bar i").style.width = Math.min(100, it.pct || 0).toFixed(1) + "%";
    it.el.querySelector(".state").textContent = it.msg || "";
  }

  $("pick").onchange = function () {
    Array.prototype.forEach.call(this.files, function (f) {
      if (list.some(function (it) { return keyOf(it.file) === keyOf(f) && !it.done; })) return;
      var saved = load(keyOf(f));
      var it = { file: f, desc: (saved && saved.desc) || "", pct: 0, msg: "" };
      if (saved && saved.parts && saved.parts.length) {
        var got = saved.parts.reduce(function (a, p) { return a + p.size; }, 0);
        it.pct = got / f.size * 100;
        it.msg = "Started before: " + Math.floor(it.pct) + "% already sent. Press Send to finish.";
      }
      list.push(it);
    });
    this.value = "";
    $("big").hidden = true;
    render();
  };

  async function sendFile(it) {
    var f = it.file, k = keyOf(f);
    var saved = load(k) || {};
    var parts = saved.parts || [];
    var piece = saved.piece || FIRST_PIECE;
    var offset = parts.reduce(function (a, p) { return a + p.size; }, 0);
    store(k, { parts: parts, piece: piece, desc: it.desc });
    while (offset < f.size) {
      var end = Math.min(f.size, offset + piece);
      var blob = f.slice(offset, end);
      var tries = 0, sha;
      while (true) {
        try {
          it.msg = "Sending… " + Math.floor(offset / f.size * 100) + "%  (" + mb(offset) + " of " + mb(f.size) + ")";
          show(it);
          sha = await gitSha(blob);
          var b64 = await readAsBase64(blob);
          var body = new Blob(['{"encoding":"base64","content":"', b64, '"}'], { type: "application/json" });
          b64 = null;
          var start = offset, len = end - offset;
          await sendPiece(body, sha, function (frac) {
            it.pct = (start + len * frac) / f.size * 100;
            show(it);
          });
          break;
        } catch (e) {
          if (e.status === 401) throw new Error("You are signed out. Reload the page and sign in, then choose the same file again: it carries on from where it stopped.");
          tries++;
          if (tries >= 3 && piece > MIN_PIECE) {
            // smaller pieces go through bad connections better
            piece = Math.max(MIN_PIECE, Math.floor(piece / 2));
            end = Math.min(f.size, offset + piece);
            blob = f.slice(offset, end);
            store(k, { parts: parts, piece: piece, desc: it.desc });
          }
          if (tries >= 12) throw new Error("It keeps failing (" + e.message + "). Check the internet and press Send again: it carries on from where it stopped.");
          var secs = Math.min(30, 2 * tries);
          it.msg = "Connection problem, trying again in " + secs + " seconds… (" + Math.floor(offset / f.size * 100) + "% sent)";
          show(it);
          await wait(secs * 1000);
        }
      }
      parts.push({ sha: sha, size: end - offset });
      offset = end;
      it.pct = offset / f.size * 100;
      store(k, { parts: parts, piece: piece, desc: it.desc });
    }
    it.msg = "Putting it together…";
    show(it);
    var tries2 = 0;
    while (true) {
      try {
        var res = await post("/api/upload/finish", { name: f.name, size: f.size, type: f.type, description: it.desc, parts: parts });
        drop(k);
        return res;
      } catch (e) {
        if (e.status === 401) throw new Error("You are signed out. Reload the page and sign in, then choose the same file again.");
        if (e.status === 400 || ++tries2 >= 6) { if (e.status === 400) drop(k); throw e; }
        await wait(3000 * tries2);
      }
    }
  }

  $("go").onclick = async function () {
    if (busy) return;
    busy = true;
    $("big").hidden = true;
    render();
    try { if (navigator.wakeLock) lock = await navigator.wakeLock.request("screen"); } catch (e) {}
    var sent = 0, failed = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.done) continue;
      it.bad = false;
      it.el.classList.remove("bad");
      try {
        await sendFile(it);
        it.done = true;
        it.pct = 100;
        it.msg = "✓ Done. Claude has it.";
        sent++;
      } catch (e) {
        it.bad = true;
        it.msg = e.message || "Something went wrong.";
        failed++;
      }
      it.el.className = "file" + (it.done ? " done" : "") + (it.bad ? " bad" : "");
      show(it);
    }
    busy = false;
    try { if (lock) await lock.release(); } catch (e) {}
    lock = null;
    render();
    if (sent && !failed) { $("big").textContent = "✓ Done. " + (sent === 1 ? "The file was" : "All " + sent + " files were") + " sent."; $("big").hidden = false; }
    loadRecent();
  };

  document.addEventListener("visibilitychange", function () {
    if (busy && document.visibilityState === "visible" && navigator.wakeLock && !lock) navigator.wakeLock.request("screen").then(function (l) { lock = l; }).catch(function () {});
  });
  window.addEventListener("beforeunload", function (e) { if (busy) { e.preventDefault(); e.returnValue = ""; } });

  function loadRecent() {
    fetch("/api/upload/list", { credentials: "same-origin", cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var ul = $("recent");
      var u = d.uploads || [];
      if (!u.length) { ul.innerHTML = '<li class="muted">Nothing sent yet.</li>'; return; }
      ul.innerHTML = u.map(function (x) {
        return '<li><b>' + esc(x.name) + '</b> <span class="muted">' + esc(x.size) + ', ' + esc(x.time) + '</span>' + (x.description ? '<div dir="auto">' + esc(x.description) + '</div>' : "") + '</li>';
      }).join("");
    }).catch(function () { $("recent").innerHTML = '<li class="muted">Could not load the list.</li>'; });
  }
  loadRecent();
  render();
})();
</script>
</body>
</html>`;
