const $ = (id) => document.getElementById(id);
const number = (n) => n.toLocaleString("en-US");
const niceDay = (day) => new Date(day + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
let data;

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

function drawRows(id, rows, empty) {
  const top = Math.max(...rows.map(([, n]) => n));
  $(id).replaceChildren(...(top > 0 ? rows.map(([title, n]) => {
    const bar = make("span", { className: "mark" });
    bar.style.width = `${n / top * 100}%`;
    return make("div", { className: "barrow" }, make("strong", { textContent: title }),
      make("div", { className: "track" }, bar), make("span", { className: "value", textContent: number(n) }));
  }) : [make("p", { className: "soft", textContent: empty })]));
}

function draw() {
  const length = Number($("range").value), end = Date.parse(data.today);
  const days = Array.from({ length }, (_, i) => new Date(end - (length - 1 - i) * 864e5).toISOString().slice(0, 10));
  const rows = data.rows.filter((r) => r.day >= days[0]);
  const total = (name) => rows.filter((r) => r.name === name).reduce((sum, r) => sum + r.n, 0);
  const on = new Map(rows.map((r) => [r.day + r.name, r.n])), at = (day, name) => on.get(day + name) ?? 0;

  const visits = total("visit");
  $("tiles").replaceChildren(...[["Visits", "visit"], ["Wrote posts", "wrote"], ["Opened a site to post", "sent"], ["Signed up", "signup"]].map(([title, name]) => {
    const n = total(name);
    return make("div", { className: "panel" }, make("p", { className: "soft", textContent: title }), make("p", { className: "big", textContent: number(n) }),
      make("p", { className: "soft", textContent: name === "visit" ? "" : visits ? `${n && n / visits < .01 ? "Under 1" : Math.round(n / visits * 100)}% of visits` : "" }));
  }));

  const top = Math.max(...days.map((day) => at(day, "visit")));
  const rest = visits ? `Busiest day: ${number(top)}. Point at or tap a bar to see its day.` : "No visits counted yet.";
  $("dayNote").textContent = rest;
  $("days").replaceChildren(...days.map((day) => {
    const n = at(day, "visit"), fill = make("span"), text = `${niceDay(day)}: ${number(n)} ${n === 1 ? "visit" : "visits"}`;
    fill.style.height = top ? `${n / top * 100}%` : "0";
    const column = make("div", { title: text }, fill);
    column.onpointerenter = column.onclick = () => { $("dayNote").textContent = text; };
    column.onpointerleave = (e) => { if (e.pointerType === "mouse") $("dayNote").textContent = rest; };
    return column;
  }));
  $("firstDay").textContent = niceDay(days[0]);
  $("lastDay").textContent = "Today";
  $("table").replaceChildren(...days.toReversed().map((day) => make("tr", {}, make("th", { scope: "row", textContent: niceDay(day) }),
    ...["visit", "wrote", "sent", "signup"].map((name) => make("td", { textContent: number(at(day, name)) })))));

  const from = [...new Set(rows.filter((r) => r.name.startsWith("from ")).map((r) => r.name))].map((name) => [name.slice(5), total(name)]).sort((a, b) => b[1] - a[1]);
  drawRows("sources", from.length > 12 ? [...from.slice(0, 11), ["Everything else", from.slice(11).reduce((sum, [, n]) => sum + n, 0)]] : from, "Nothing yet.");
  drawRows("sites", [["X", total("open-x")], ["LinkedIn", total("open-linkedin")], ["Reddit", total("open-reddit")]], "Nobody has opened a post yet.");
}

$("range").onchange = draw;
$("refExample").textContent = `${location.origin}/?ref=reddit`;
api("GET", "/api/stats").then((out) => { data = out; draw(); $("page").hidden = false; }).catch((err) => {
  $("problem").textContent = err.status === 403 ? "This page is only for the owner. Log in with the owner's account to see it." : err.message;
  $("problem").hidden = false;
});
