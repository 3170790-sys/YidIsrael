const slots = [...document.querySelectorAll("[data-image-slot]")];
const byKey = new Map(slots.map(slot => [slot.dataset.imageSlot, slot]));
const status = document.getElementById("visual-status");
const save = document.getElementById("visual-save");
const page = document.getElementById("visual-page");
const pagePath = page.value;
const originalFigures = new Map();
for (const slot of slots) {
  const figure = slot.querySelector('img[src^="/assets/"]')?.closest("figure");
  if (figure) {
    const id = figure.querySelector("img").getAttribute("src").split("/").at(-1).replace(/\.jpg$/, "");
    originalFigures.set(id, figure.cloneNode(true));
  }
}
let state;
let dirty = false;
let busy = false;

async function api(action, options) {
  const reply = await fetch("/api/editor/images/" + action + "?page=" + encodeURIComponent(pagePath), options);
  const data = await reply.json();
  if (!reply.ok) throw new Error(data.error);
  return data;
}

function setBusy(value) {
  busy = value;
  save.disabled = busy || !dirty;
  page.disabled = busy;
  document.getElementById("main").inert = busy;
  if (busy) document.getElementById("main").setAttribute("aria-busy", "true");
  else document.getElementById("main").removeAttribute("aria-busy");
}

function change() {
  dirty = true;
  save.disabled = busy;
  status.textContent = "דו האסט נאכנישט געשפארט די טוישונגען.";
}

function button(text, action, label = text) {
  const element = document.createElement("button");
  element.type = "button";
  element.textContent = text;
  element.setAttribute("aria-label", label);
  if (action) element.addEventListener("click", action);
  return element;
}

function move(from, index, to, position) {
  if (busy || !byKey.has(to) || (from !== to && state.placements[to].length >= 12)) return;
  const list = state.placements[from];
  if (!list[index]) return;
  if (from === to && index < position) position--;
  if (from === to && index === position) return;
  const [image] = list.splice(index, 1);
  state.placements[to].splice(position, 0, image);
  render();
  change();
  byKey.get(to).children[position]?.scrollIntoView({ block: "nearest" });
}

function nudge(key, index, direction) {
  const list = state.placements[key];
  if (direction < 0 && index > 0) return move(key, index, key, index - 1);
  if (direction > 0 && index < list.length - 1) return move(key, index, key, index + 2);
  const position = slots.indexOf(byKey.get(key));
  const neighbor = slots[position + direction]?.dataset.imageSlot;
  if (neighbor) move(key, index, neighbor, direction < 0 ? state.placements[neighbor].length : 0);
}

function enableDrag(handle, key, index) {
  handle.addEventListener("pointerdown", event => {
    if (busy || event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const pointer = event.pointerId;
    let target;
    let x = event.clientX;
    let y = event.clientY;
    let frame;
    let last = 0;
    const highlight = () => {
      target?.slot.classList.remove("drop-target");
      const hit = document.elementFromPoint(x, y);
      const slot = hit?.closest("[data-image-slot]");
      target = undefined;
      if (!slot) return;
      const item = hit.closest("[data-image-index]");
      const index = item
        ? Number(item.dataset.imageIndex) + Number(y > item.getBoundingClientRect().top + item.offsetHeight / 2)
        : state.placements[slot.dataset.imageSlot].length;
      target = { slot, index };
      slot.classList.add("drop-target");
    };
    const scroll = time => {
      const elapsed = Math.min(30, time - (last || time));
      last = time;
      if (y < 145) window.scrollBy(0, -elapsed * .65);
      if (y > innerHeight - 75) window.scrollBy(0, elapsed * .65);
      highlight();
      frame = requestAnimationFrame(scroll);
    };
    const update = event => {
      if (event.pointerId !== pointer) return;
      x = event.clientX;
      y = event.clientY;
    };
    const finish = event => {
      if (event.pointerId !== pointer) return;
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", update);
      handle.removeEventListener("pointerup", finish);
      handle.removeEventListener("pointercancel", finish);
      handle.removeEventListener("lostpointercapture", finish);
      target?.slot.classList.remove("drop-target");
      if (event.type === "pointerup" && target) move(key, index, target.slot.dataset.imageSlot, target.index);
    };
    handle.addEventListener("pointermove", update);
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", finish);
    frame = requestAnimationFrame(scroll);
  });
}

function figureFor(image) {
  const original = originalFigures.get(image.id);
  if (original) return original.cloneNode(true);
  const builtIn = image.id === "knesset" || image.id === "jerusalem";
  const figure = document.createElement("figure");
  const picture = new Image();
  picture.src = builtIn ? "/assets/" + image.id + ".jpg" : "/site-images/" + image.id;
  picture.alt = image.alt;
  const caption = document.createElement("figcaption");
  caption.textContent = image.caption;
  caption.hidden = !image.caption;
  figure.append(picture, caption);
  return figure;
}

function renderItem(key, image, index) {
  const item = document.createElement("div");
  item.className = "visual-image";
  item.dataset.imageIndex = index;
  const figure = figureFor(image);
  const controls = document.createElement("div");
  controls.className = "visual-image-actions";
  const handle = button("⠿ שלעפ", null, "שלעפ צו אן אנדער פלאץ");
  handle.className = "visual-grab";
  enableDrag(handle, key, index);
  const up = button("↑ ארויף", () => nudge(key, index, -1));
  const down = button("↓ אראפ", () => nudge(key, index, 1));
  up.disabled = slots[0] === byKey.get(key) && index === 0;
  down.disabled = slots.at(-1) === byKey.get(key) && index === state.placements[key].length - 1;
  const remove = button("נעם אראפ", () => {
    if (busy) return;
    state.placements[key].splice(index, 1);
    render();
    change();
  });
  controls.append(handle, up, down, remove);
  item.append(figure, controls);
  if (/^[0-9a-f]{64}$/.test(image.id)) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "באשרייבונג און קרעדיט";
    details.append(summary);
    for (const [field, title] of [["alt", "באשרייב דאס בילד"], ["caption", "טעקסט אדער קרעדיט אונטערן בילד"]]) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      label.textContent = title;
      input.maxLength = 350;
      input.value = image[field];
      input.addEventListener("input", () => {
        image[field] = input.value;
        if (field === "alt") figure.querySelector("img").alt = input.value;
        else {
          const caption = figure.querySelector("figcaption");
          caption.textContent = input.value;
          caption.hidden = !input.value;
        }
        change();
      });
      label.append(input);
      details.append(label);
    }
    item.append(details);
  }
  return item;
}

function render() {
  for (const slot of slots) {
    const key = slot.dataset.imageSlot;
    const items = state.placements[key];
    const chooser = document.createElement("input");
    chooser.type = "file";
    chooser.accept = "image/*";
    chooser.hidden = true;
    chooser.addEventListener("change", () => {
      const file = chooser.files[0];
      if (file) upload(key, file);
    });
    const add = button("+ לייג א בילד דא", () => { if (!busy) chooser.click(); });
    add.className = "visual-add";
    add.disabled = items.length >= 12;
    slot.replaceChildren(...items.map((image, index) => renderItem(key, image, index)), add, chooser);
  }
}

async function upload(key, file) {
  setBusy(true);
  status.textContent = "לייגט ארויף דאס בילד…";
  try {
    const image = await portableImage(file);
    if (!image) throw new Error("דאס בילד האט זיך נישט געלאזט עפענען.");
    const { id } = await api("upload", { method: "POST", body: image });
    state.placements[key].push({ id, alt: "", caption: "" });
    render();
    change();
  } catch (error) {
    status.textContent = error instanceof DOMException ? "דאס בילד האט זיך נישט געלאזט עפענען. פרוביר א JPG אדער PNG." : error.message;
  } finally {
    setBusy(false);
  }
}

save.addEventListener("click", async () => {
  if (busy || !dirty) return;
  setBusy(true);
  status.textContent = "שפארט די בילדער…";
  try {
    const result = await api("save", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(state)
    });
    state.revision = result.revision;
    dirty = false;
    status.textContent = "געשפארט. די בילדער זענען אויפן זייטל.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    setBusy(false);
  }
});

page.addEventListener("change", () => {
  if (dirty && !confirm("אוועקגיין אן שפארן די טוישונגען?")) {
    page.value = pagePath;
    return;
  }
  dirty = false;
  location.assign(page.value + "?visual=1");
});

window.addEventListener("beforeunload", event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = "";
});

for (const link of document.querySelectorAll("header.mast a, main a")) {
  const url = new URL(link.href);
  if (url.origin !== location.origin || url.hash) continue;
  url.searchParams.set("visual", "1");
  link.href = url.href;
}

api("state").then(data => {
  state = data;
  render();
  status.textContent = "לייג א בילד וואו דו ווילסט. רוק עס מיט די פיילן, אדער שלעפ עס.";
}).catch(error => { status.textContent = error.message; });
