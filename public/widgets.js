// Makes the sections of the Analytics tab movable: drag the bar on top, or use the arrow keys on it.
// The layout is kept in this browser, so a phone and a computer can each have their own.
const LAYOUT = DASHBOARD ? "startup-ai-layout-dashboard" : "startup-ai-layout";
const board = $("widgets"), FIRST = [...board.children].map((w) => w.dataset.widget);
const ADDED = DASHBOARD ? .25 : 1000; // where added panels start: right under the startups on the dashboard, last on Analytics
const readLayout = () => { try { const l = JSON.parse(localStorage.getItem(LAYOUT)); return { order: l?.order ?? [], half: l?.half ?? [] }; } catch { return { order: [], half: [] }; } };
const widgets = () => [...board.children];
const visible = () => widgets().filter((w) => !w.hidden);

function keepLayout() {
  try { localStorage.setItem(LAYOUT, JSON.stringify({ order: widgets().map((w) => w.dataset.widget), half: widgets().filter((w) => w.classList.contains("half")).map((w) => w.dataset.widget) })); } catch {}
  $("resetLayout").hidden = false;
}

// Moves one widget next to another. Where the browser can, an iframe inside keeps running instead of reloading.
function place(widget, before) {
  if (before === widget || widget.nextElementSibling === before) return;
  if (board.moveBefore && widget.parentNode === board) board.moveBefore(widget, before); else board.insertBefore(widget, before);
}

function setHalf(widget, half) {
  widget.classList.toggle("half", half);
  const button = widget.querySelector(".size");
  button.textContent = half ? "Full width" : "Half width";
  button.setAttribute("aria-label", `${button.textContent}: ${widget.dataset.name}`);
}

function sortWidgets() {
  const { order, half } = readLayout();
  // Widgets that are new since they saved their layout: ours go where they'd normally be, added ones go last.
  const spot = (w) => { const i = order.indexOf(w.dataset.widget), usual = FIRST.indexOf(w.dataset.widget); return i >= 0 ? i : usual >= 0 ? usual - .5 : ADDED; };
  for (const widget of widgets().sort((a, b) => spot(a) - spot(b))) { if (board.lastElementChild !== widget) place(widget, null); setHalf(widget, half.includes(widget.dataset.widget)); }
}

// Where a widget would land: before or after the one under the pointer.
function landing(widget, x, y) {
  const over = document.elementFromPoint(x, y)?.closest("#widgets > *");
  if (!over || over === widget) return null;
  const box = over.getBoundingClientRect(), sideBySide = box.width < board.clientWidth * .75;
  return { over, after: sideBySide ? x > box.left + box.width / 2 : y > box.top + box.height / 2, side: sideBySide };
}

function startDrag(widget, bar, e) {
  if (e.button || e.target.closest(".size")) return;
  bar.setPointerCapture(e.pointerId);
  let target = null, x = e.clientX, y = e.clientY, moving = false, frame = 0;
  const startX = x, startY = y;
  const clear = () => widgets().forEach((w) => w.classList.remove("before", "after", "side"));
  const look = () => {
    target = landing(widget, x, y);
    clear();
    if (target) target.over.classList.add(target.after ? "after" : "before", ...(target.side ? ["side"] : []));
  };
  const scroll = () => { // near the top or bottom of the screen, keep scrolling
    const step = y < 70 ? -12 : y > innerHeight - 70 ? 12 : 0;
    if (step) { scrollBy(0, step); look(); }
    frame = requestAnimationFrame(scroll);
  };
  bar.onpointermove = (m) => {
    x = m.clientX; y = m.clientY;
    if (!moving && Math.hypot(x - startX, y - startY) < 6) return;
    if (!moving) { moving = true; widget.classList.add("dragging"); document.body.classList.add("moving"); frame = requestAnimationFrame(scroll); }
    look();
  };
  const stop = (drop) => {
    bar.onpointermove = bar.onpointerup = bar.onpointercancel = bar.onlostpointercapture = document.onkeydown = null;
    cancelAnimationFrame(frame);
    clear();
    widget.classList.remove("dragging");
    document.body.classList.remove("moving");
    if (!drop || !moving || !target) return;
    place(widget, target.after ? target.over.nextElementSibling : target.over);
    keepLayout();
    $("moved").textContent = `${widget.dataset.name} moved.`;
  };
  bar.onpointerup = () => stop(true);
  bar.onpointercancel = bar.onlostpointercapture = () => stop(false);
  document.onkeydown = (k) => { if (k.key === "Escape") stop(false); };
}

function addBar(widget) {
  const grip = make("button", { type: "button", className: "grip", title: "Drag to move" }, make("span", { textContent: "⠿" }));
  grip.setAttribute("aria-label", `Move ${widget.dataset.name}. Drag it or use the arrow keys.`);
  const size = make("button", { type: "button", className: "link size" });
  const bar = make("div", { className: "dragbar" }, grip, size);
  bar.onpointerdown = (e) => startDrag(widget, bar, e);
  size.onclick = () => { setHalf(widget, !widget.classList.contains("half")); keepLayout(); };
  grip.onkeydown = (e) => {
    const step = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const list = visible(), at = list.indexOf(widget), to = list[at + step];
    if (!to) return;
    place(widget, step < 0 ? to : to.nextElementSibling);
    keepLayout();
    grip.focus();
    widget.scrollIntoView({ block: "nearest" });
    $("moved").textContent = `${widget.dataset.name} is now ${at + step + 1} of ${list.length}.`;
  };
  widget.prepend(bar);
}

// For panels added later, like someone's other analytics.
function addWidget(widget) {
  addBar(widget);
  board.append(widget);
  sortWidgets();
}

$("resetLayout").onclick = () => {
  localStorage.removeItem(LAYOUT);
  const spot = (w) => { const i = FIRST.indexOf(w.dataset.widget); return i < 0 ? ADDED : i; };
  for (const widget of widgets().sort((a, b) => spot(a) - spot(b))) { if (board.lastElementChild !== widget) place(widget, null); setHalf(widget, false); }
  $("resetLayout").hidden = true;
  $("moved").textContent = "Layout reset.";
};
widgets().forEach(addBar);
sortWidgets();
$("resetLayout").hidden = !localStorage.getItem(LAYOUT);
