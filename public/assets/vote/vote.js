// The confidence-vote calculator on /vote (like ynet's "משביעים ממשלה").
// The page has <div id="vote-calc"></div>; this file draws everything inside it.
(function () {
  "use strict";

  // The 120 seats. Eisenkot's bloc (47) is expected to vote for, the rest of
  // the opposition (46) against; these five can go either way.
  var BLOC_FOR = 47; // ישר! 27, הדמוקרטים 8, ישראל ביתנו 7, יש עתיד 5
  var BLOC_AGAINST = 46; // ליכוד, ש"ס, הציונות הדתית, עוצמה יהודית, זהות
  var PARTIES = [
    { id: "raam", name: 'רע"ם', sub: "8 זיצן", seats: 8, vote: "abs" },
    { id: "joint", name: "הרשימה המשותפת", sub: "11 זיצן", seats: 11, vote: "abs" },
    { id: "utj", name: "יהדות התורה", sub: "5 זיצן", seats: 5, vote: "for" },
    { id: "ps", name: "פרוש און שטארק", sub: 'צוויי חברי כנסת פון יהדות התורה', seats: 2, vote: "for", plural: true },
    { id: "bennett", name: "בענעט", sub: "איין זיץ (ביחד)", seats: 1, vote: "against" }
  ];
  var DEFAULT = { parties: {}, blocAgainst: 2, blocAbs: 0, oppFor: 0, oppAbs: 0 };
  PARTIES.forEach(function (p) { DEFAULT.parties[p.id] = p.vote; });

  var state;
  var root = document.getElementById("vote-calc");
  if (!root) {
    // if the page's text was changed in the editor and the box got lost, put it back after the text
    var c = document.querySelector(".story-content");
    if (!c) return;
    root = document.createElement("div");
    root.id = "vote-calc";
    c.appendChild(root);
  }
  root.className = "vote-calc";

  function copy(s) { return JSON.parse(JSON.stringify(s)); }

  // ---- state in the address, so a reader can send his own picture of the vote ----
  var CODE = { "for": "f", abs: "a", against: "n" };
  var DECODE = { f: "for", a: "abs", n: "against" };
  function toHash(s) {
    return PARTIES.map(function (p) { return CODE[s.parties[p.id]]; }).join("") + "-" + [s.blocAgainst, s.blocAbs, s.oppFor, s.oppAbs].join(".");
  }
  function fromHash(h) {
    var m = /^#?([fan]{5})-(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h || "");
    if (!m) return null;
    var s = copy(DEFAULT);
    PARTIES.forEach(function (p, i) { s.parties[p.id] = DECODE[m[1][i]]; });
    s.blocAgainst = +m[2]; s.blocAbs = +m[3]; s.oppFor = +m[4]; s.oppAbs = +m[5];
    if (s.blocAgainst + s.blocAbs > BLOC_FOR || s.oppFor + s.oppAbs > BLOC_AGAINST) return null;
    return s;
  }
  state = fromHash(location.hash) || copy(DEFAULT);

  function totals(s) {
    var t = { "for": BLOC_FOR - s.blocAgainst - s.blocAbs + s.oppFor, against: BLOC_AGAINST - s.oppFor - s.oppAbs + s.blocAgainst, abs: s.blocAbs + s.oppAbs };
    PARTIES.forEach(function (p) { t[s.parties[p.id]] += p.seats; });
    return t;
  }

  // ---- the half circle of seats ----
  var W = 400, H = 214, CX = 200, CY = 204, ROWS = 5, R_IN = 82, R_OUT = 192;
  var seats = (function () {
    var radii = [], sum = 0, i;
    for (i = 0; i < ROWS; i++) { radii.push(R_IN + (R_OUT - R_IN) * i / (ROWS - 1)); sum += radii[i]; }
    var counts = radii.map(function (r) { return Math.round(120 * r / sum); });
    var diff = 120 - counts.reduce(function (a, b) { return a + b; }, 0);
    counts[ROWS - 1] += diff;
    var list = [];
    radii.forEach(function (r, ri) {
      var n = counts[ri];
      for (var j = 0; j < n; j++) {
        var a = Math.PI * j / (n - 1);
        list.push({ a: a, x: CX + r * Math.cos(a), y: CY - r * Math.sin(a), deg: 90 - a * 180 / Math.PI });
      }
    });
    // right to left, inner row first when two seats stand on the same line
    list.sort(function (p, q) { return p.a - q.a || Math.hypot(p.x - CX, p.y - CY) - Math.hypot(q.x - CX, q.y - CY); });
    return list;
  })();

  function seatKinds(s) {
    // from the right: abstain, for, against. Seats that break from their side get a ring.
    var t = totals(s);
    var kinds = [], i;
    for (i = 0; i < t.abs; i++) kinds.push(["abs", false]);
    var forBreak = s.oppFor + (s.parties.ps === "for" ? 2 : 0);
    for (i = 0; i < t["for"]; i++) kinds.push(["for", i >= t["for"] - forBreak]);
    for (i = 0; i < t.against; i++) kinds.push(["against", i < s.blocAgainst]);
    return kinds;
  }

  var NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }

  // ---- building the page ----
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  var head = el("div", "vc-head");
  var pills = el("div", "vc-pills");
  var pillFor = el("span", "vc-pill vc-for"), pillAbs = el("span", "vc-pill vc-abs"), pillAg = el("span", "vc-pill vc-against");
  pills.appendChild(pillFor); pills.appendChild(pillAbs); pills.appendChild(pillAg);
  head.appendChild(pills);

  var diffLabel = el("label", "vc-diff");
  var diffBox = el("input");
  diffBox.type = "checkbox";
  diffLabel.appendChild(diffBox);
  diffLabel.appendChild(document.createTextNode(" ווייז דעם חילוק פון די ציפערן ווי זיי שטייען יעצט"));
  head.appendChild(diffLabel);
  root.appendChild(head);

  var chartWrap = el("div", "vc-chart");
  var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "די 120 זיצן אין כנסת" });
  var seatEls = seats.map(function (p) {
    var r = svgEl("rect", { x: -6.2, y: -6.2, width: 12.4, height: 12.4, rx: 3, transform: "translate(" + p.x.toFixed(1) + " " + p.y.toFixed(1) + ") rotate(" + p.deg.toFixed(1) + ")" });
    svg.appendChild(r);
    return r;
  });
  chartWrap.appendChild(svg);
  var score = el("div", "vc-score");
  var scoreFor = el("b", "vc-n-for"), scoreAg = el("b", "vc-n-against");
  score.appendChild(scoreFor);
  score.appendChild(el("span", "vc-vs", "צו"));
  score.appendChild(scoreAg);
  chartWrap.appendChild(score);
  root.appendChild(chartWrap);

  var result = el("p", "vc-result");
  result.setAttribute("aria-live", "polite");
  root.appendChild(result);

  var ctl = el("div", "vc-controls");
  ctl.appendChild(el("h2", "vc-h", "טויש די שטימען"));
  ctl.appendChild(el("p", "vc-sub", "קלייב אויס ווי יעדע פארטיי שטימט, און זע צי די רעגירונג באקומט אמון."));
  var reset = el("button", "vc-reset", "צוריק צו די ציפערן ווי זיי שטייען יעצט");
  reset.type = "button";
  reset.addEventListener("click", function () { state = copy(DEFAULT); render(); });
  ctl.appendChild(reset);

  var rowBtns = {};
  var CHOICES = [["for", "פאר"], ["abs", "האלט זיך אפ"], ["against", "קעגן"]];
  PARTIES.forEach(function (p) {
    var row = el("div", "vc-row");
    var who = el("div", "vc-who");
    who.appendChild(el("strong", null, p.name));
    who.appendChild(el("span", null, p.sub));
    row.appendChild(who);
    var g = el("div", "vc-btns");
    g.setAttribute("role", "group");
    g.setAttribute("aria-label", p.name);
    rowBtns[p.id] = {};
    CHOICES.forEach(function (c) {
      var label = c[0] === "abs" && p.plural ? "האלטן זיך אפ" : c[1];
      var b = el("button", "vc-b vc-b-" + c[0], label);
      b.type = "button";
      b.addEventListener("click", function () { state.parties[p.id] = c[0]; render(); });
      g.appendChild(b);
      rowBtns[p.id][c[0]] = b;
    });
    row.appendChild(g);
    ctl.appendChild(row);
  });

  // the two boxes with + and - for members who break from their side
  var steppers = [];
  function stepBox(title, sub, fields) {
    var box = el("div", "vc-row vc-count");
    box.appendChild(el("strong", "vc-count-h", title));
    box.appendChild(el("span", "vc-count-sub", sub));
    var grid = el("div", "vc-steps");
    fields.forEach(function (f) {
      var cell = el("div", "vc-step");
      cell.appendChild(el("span", "vc-step-label", f.label));
      var line = el("div", "vc-step-line");
      var plus = el("button", "vc-pm", "+"), minus = el("button", "vc-pm", "−"), num = el("b", "vc-step-n");
      plus.type = minus.type = "button";
      plus.setAttribute("aria-label", "איינס מער: " + f.label);
      minus.setAttribute("aria-label", "איינס ווייניגער: " + f.label);
      plus.addEventListener("click", function () { if (state[f.key] + state[f.other] < f.max) { state[f.key]++; render(); } });
      minus.addEventListener("click", function () { if (state[f.key] > 0) { state[f.key]--; render(); } });
      line.appendChild(plus); line.appendChild(num); line.appendChild(minus);
      cell.appendChild(line);
      grid.appendChild(cell);
      steppers.push({ f: f, plus: plus, minus: minus, num: num });
    });
    box.appendChild(grid);
    ctl.appendChild(box);
  }
  stepBox("אנדערש שטימען אין אייזנקאט'ס בלאק", "פון די 47 חברי כנסת וואס מען ערווארט אז זיי וועלן שטימען פאר",
    [{ key: "blocAbs", other: "blocAgainst", max: BLOC_FOR, label: "האלטן זיך אפ אדער זענען נישט דא" },
     { key: "blocAgainst", other: "blocAbs", max: BLOC_FOR, label: "שטימען קעגן" }]);
  stepBox("אנדערש שטימען אין דער איבריגער אפאזיציע", 'ליכוד, ש"ס, הציונות הדתית, עוצמה יהודית און זהות (46 חברי כנסת וואס מען ערווארט אז זיי וועלן שטימען קעגן)',
    [{ key: "oppAbs", other: "oppFor", max: BLOC_AGAINST, label: "האלטן זיך אפ אדער זענען נישט דא" },
     { key: "oppFor", other: "oppAbs", max: BLOC_AGAINST, label: "שטימען פאר" }]);
  root.appendChild(ctl);

  diffBox.addEventListener("change", render);

  function delta(n, d) {
    if (!diffBox.checked || n === d) return "";
    return " (" + (n > d ? "+" : "−") + Math.abs(n - d) + ")";
  }

  function render() {
    var t = totals(state), d = totals(DEFAULT);
    pillFor.innerHTML = "";
    pillFor.appendChild(document.createTextNode("פאר "));
    pillFor.appendChild(el("b", null, t["for"] + delta(t["for"], d["for"])));
    pillAbs.innerHTML = "";
    pillAbs.appendChild(document.createTextNode("האלטן זיך אפ אדער נישט דא "));
    pillAbs.appendChild(el("b", null, t.abs + delta(t.abs, d.abs)));
    pillAg.innerHTML = "";
    pillAg.appendChild(document.createTextNode("קעגן "));
    pillAg.appendChild(el("b", null, t.against + delta(t.against, d.against)));

    var kinds = seatKinds(state);
    seatEls.forEach(function (r, i) {
      var k = kinds[i] || ["abs", false];
      r.setAttribute("class", "vc-seat vc-s-" + k[0] + (k[1] ? " vc-s-break" : ""));
    });
    scoreFor.textContent = t["for"];
    scoreAg.textContent = t.against;

    var pass = t["for"] > t.against;
    result.className = "vc-result " + (pass ? "vc-yes" : "vc-no");
    result.textContent = pass ? "✓ די רעגירונג באקומט אמון" : t["for"] === t.against ? "✗ גלייך: די רעגירונג באקומט נישט קיין אמון" : "✗ די רעגירונג באקומט נישט קיין אמון";

    PARTIES.forEach(function (p) {
      CHOICES.forEach(function (c) {
        var on = state.parties[p.id] === c[0];
        rowBtns[p.id][c[0]].classList.toggle("on", on);
        rowBtns[p.id][c[0]].setAttribute("aria-pressed", on ? "true" : "false");
      });
    });
    steppers.forEach(function (s) {
      s.num.textContent = state[s.f.key];
      s.minus.disabled = state[s.f.key] <= 0;
      s.plus.disabled = state[s.f.key] + state[s.f.other] >= s.f.max;
    });

    var same = toHash(state) === toHash(DEFAULT);
    reset.disabled = same;
    try { history.replaceState(null, "", same ? location.pathname + location.search : "#" + toHash(state)); } catch (e) {}
  }
  render();
})();
