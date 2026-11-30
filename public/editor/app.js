const el = id => document.getElementById(id);
const themeLabels = {
  headingFont: "פאנט פאר קעפלעך", bodyFont: "פאנט פאר טעקסט",
  paper: "הינטערגרונט", ink: "טעקסט קאליר", headingInk: "קאליר פון די קעפלעך", accent: "קאליר פון לינקס און קנעפלעך"
};
const brandingLabels = {
  siteLogo: "לאגא", siteIcon: "אייקאן", homeLogo: "לאגא אויפן היים בלאט", homeOrder: "סדר אויפן היים בלאט"
};
let state;
const draft = { edits: {}, theme: {} };

async function api(path, options) {
  const response = await fetch("/api/editor/" + path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function option(label, value) {
  return new Option(label, value);
}

function value(key) {
  return draft.edits[key] ?? state.edits[key] ?? state.fields[key];
}

function theme(key) {
  return draft.theme[key] ?? state.theme[key];
}

function setDraft(type, key, input, original) {
  if (input === original) delete draft[type][key];
  else draft[type][key] = input;
  el("save").disabled = !Object.keys(draft.edits).length && !Object.keys(draft.theme).length;
}

function renderPage() {
  const group = state.groups[el("page").selectedIndex];
  el("published").href = group.route;
  const controls = group.fields.map(field => {
    const label = document.createElement("label");
    label.textContent = field.label;
    const input = document.createElement(field.kind === "long" ? "textarea" : "input");
    input.value = value(field.key);
    input.maxLength = field.kind === "long" ? 8000 : 2048;
    if (field.kind === "url") {
      input.type = "url";
      input.dir = "ltr";
      input.autocapitalize = "none";
    }
    input.addEventListener("input", () => setDraft("edits", field.key, input.value, state.edits[field.key] ?? state.fields[field.key]));
    label.append(input);
    return label;
  });
  el("fields").replaceChildren(...controls);
}

function renderFonts() {
  for (const key of ["headingFont", "bodyFont"]) {
    const choices = Object.entries(state.builtIn).map(([id, label]) => option(label, id));
    choices.push(...state.fonts.map(font => option(font.label, font.id)));
    el(key).replaceChildren(...choices);
    el(key).value = theme(key);
  }
}

function preview() {
  const sample = el("preview");
  const setFont = (selector, key) => {
    const name = theme(key);
    const target = sample.querySelector(selector);
    target.style.fontFamily = name === "system" ? "Arial, sans-serif" : '"' + name + '", Arial, sans-serif';
    if (name.startsWith("font-")) {
      const font = state.fonts.find(candidate => candidate.id === name);
      if (font && ![...document.fonts].some(face => face.family === name)) {
        const face = new FontFace(name, 'url("/user-fonts/' + name + '") format("' + font.format + '")');
        document.fonts.add(face);
        face.load().then(() => {
          const hasHebrew = document.createElement("canvas");
          const context = hasHebrew.getContext("2d");
          if (!context) return;
          context.font = '32px monospace';
          const fallback = context.measureText("אבגדהוזחטיכלמנסעפצקרשת").width;
          context.font = '32px "' + name + '", monospace';
          if (fallback === context.measureText("אבגדהוזחטיכלמנסעפצקרשת").width) {
            el("save-status").textContent = "דער פאנט האט מעגליך נישט קיין אידישע אותיות. קוק דעם ביישפיל.";
          }
        }).catch(() => { el("save-status").textContent = "דער פאנט האט זיך נישט געלאזט עפענען."; });
      }
    }
  };
  setFont("h3", "headingFont");
  setFont("p", "bodyFont");
  sample.style.background = theme("paper");
  sample.style.color = theme("ink");
  sample.style.setProperty("--heading-ink", theme("headingInk"));
  const customHeading = theme("headingFont").startsWith("font-");
  sample.style.setProperty("--heading-weight", customHeading ? "400" : "700");
  sample.style.setProperty("--preview-accent", theme("accent"));
}

async function showHistory() {
  const region = el("changes");
  region.textContent = "לאדט…";
  try {
    const entries = await api("history");
    if (!entries.length) {
      region.textContent = "עס זענען נאך נישטא קיין געשפארטע תיקונים.";
      return;
    }
    const labels = new Map(state.groups.flatMap(group => group.fields.map(field => [field.key, group.title + " · " + field.label])));
    region.replaceChildren(...entries.map(entry => {
      const block = document.createElement("article");
      block.className = "revision";
      const time = document.createElement("time");
      time.dateTime = entry.saved_at;
      time.textContent = new Date(entry.saved_at).toLocaleString();
      block.append(time);
      for (const change of entry.changes) {
        const line = document.createElement("details");
        const title = document.createElement("summary");
        title.textContent = labels.get(change.key) || themeLabels[change.key] || brandingLabels[change.key] || change.key;
        const before = document.createElement("p");
        const after = document.createElement("p");
        before.textContent = "פארדעם: " + change.before;
        after.textContent = "יעצט: " + change.after;
        line.append(title, before, after);
        block.append(line);
      }
      return block;
    }));
  } catch (error) {
    region.textContent = error.message;
  }
}

async function save() {
  const status = el("save-status");
  const button = el("save");
  button.disabled = true;
  el("controls").inert = true;
  status.textContent = "שפארט…";
  try {
    const data = await api("save", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ revision: state.revision, ...draft })
    });
    state.revision = data.revision;
    Object.assign(state.edits, draft.edits);
    Object.assign(state.theme, draft.theme);
    draft.edits = {};
    draft.theme = {};
    status.textContent = "געשפארט. די טוישונגען זענען שוין אויפן זייטל.";
    if (!el("history").hidden) await showHistory();
  } catch (error) {
    status.textContent = error.message;
    button.disabled = false;
  } finally {
    el("controls").inert = false;
  }
}

async function upload() {
  const file = el("fontFile").files[0];
  const status = el("save-status");
  if (!file) { status.textContent = "קלייב א פאנט פייל פון דיין טעלעפאן."; return; }
  if (file.size > 1024 * 1024) { status.textContent = "דער פייל איז צו גרויס. ביז 1 מעגאבייט."; return; }
  el("upload").disabled = true;
  status.textContent = "לייגט ארויף דעם פאנט…";
  try {
    const { font } = await api("font", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream", "X-Font-Filename": encodeURIComponent(file.name) },
      body: file
    });
    if (!state.fonts.some(item => item.id === font.id)) state.fonts.push(font);
    renderFonts();
    el("fontFile").value = "";
    status.textContent = "דער פאנט איז ארויפגעלייגט. קלייב אים פאר די קעפלעך אדער דעם טעקסט און שפאר.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    el("upload").disabled = false;
  }
}

function renderBrandingControls() {
  for (const key of ["siteLogo", "siteIcon"]) {
    const id = theme(key) || (key === "siteIcon" ? theme("siteLogo") : "");
    const image = el(key + "-preview");
    image.hidden = !id;
    if (id) image.src = "/site-images/" + id;
    else image.removeAttribute("src");
    el(key + "-remove").disabled = !theme(key);
  }
  el("homeLogo").checked = theme("homeLogo");
  el("homeOrder").value = theme("homeOrder");
}

async function uploadBranding(key) {
  const input = el(key + "-file");
  const file = input.files[0];
  const status = el("save-status");
  if (!file) { status.textContent = "קלייב א בילד פון דיין טעלעפאן."; return; }
  el("controls").inert = true;
  el("save").disabled = true;
  status.textContent = "לייגט ארויף דאס בילד…";
  try {
    const body = await portableImage(file);
    if (!body) throw new Error("דאס בילד האט זיך נישט געלאזט עפענען.");
    const { id } = await api("images/upload", { method: "POST", body });
    setDraft("theme", key, id, state.theme[key]);
    input.value = "";
    renderBrandingControls();
    status.textContent = "דאס בילד איז גרייט. דריק שפארן און ארויסגעבן.";
  } catch (error) {
    status.textContent = error instanceof DOMException ? "פרוביר א PNG אדער JPG בילד." : error.message;
  } finally {
    el("controls").inert = false;
    el("save").disabled = !Object.keys(draft.edits).length && !Object.keys(draft.theme).length;
  }
}

function setupBranding() {
  for (const key of ["siteLogo", "siteIcon"]) {
    el(key + "-upload").addEventListener("click", () => uploadBranding(key));
    el(key + "-remove").addEventListener("click", () => {
      setDraft("theme", key, "", state.theme[key]);
      renderBrandingControls();
    });
  }
  el("homeLogo").addEventListener("change", event => setDraft("theme", "homeLogo", event.target.checked, state.theme.homeLogo));
  el("homeOrder").addEventListener("change", event => setDraft("theme", "homeOrder", event.target.value, state.theme.homeOrder));
  renderBrandingControls();
}

async function start() {
  try {
    state = await api("state");
    el("page").replaceChildren(...state.groups.map(group => option(group.title, group.route)));
    el("page").addEventListener("change", renderPage);
    for (const form of document.querySelectorAll("form")) form.addEventListener("submit", event => event.preventDefault());
    for (const button of document.querySelectorAll("nav button")) {
      button.addEventListener("click", () => {
        for (const tab of document.querySelectorAll("nav button")) {
          tab.setAttribute("aria-pressed", String(tab === button));
          el(tab.value).hidden = tab !== button;
        }
        if (button.value === "history") showHistory();
      });
    }
    renderPage();
    renderFonts();
    setupBranding();
    for (const key of Object.keys(themeLabels)) {
      el(key).value = theme(key);
      el(key).addEventListener("input", () => {
        setDraft("theme", key, el(key).value, state.theme[key]);
        preview();
      });
    }
    preview();
    el("save").addEventListener("click", save);
    el("upload").addEventListener("click", upload);
    el("status").hidden = false;
    el("status").textContent = "";
    el("status").hidden = true;
    el("controls").hidden = false;
    el("actions").hidden = false;
  } catch (error) {
    el("status").textContent = error.message;
  }
}

start();
