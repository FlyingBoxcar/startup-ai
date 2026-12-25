// Optional panels on the Analytics tab: VS Code extension numbers, a Gumroad shortcut, and other pages in an iframe.
// Signed in: saved to the account. Signed out: kept in this browser only.
const LOCAL_EMBEDS = "startup-ai-embeds";
const localEmbeds = () => { try { return JSON.parse(localStorage.getItem(LOCAL_EMBEDS)) ?? []; } catch { return []; } };
const KINDS = {
  vscode: { label: "Your extension's Marketplace link", placeholder: "https://marketplace.visualstudio.com/items?itemName=...", help: "To find it: search for your extension on marketplace.visualstudio.com, open it, and copy the address at the top of your browser. Shows its downloads and rating." },
  gumroad: { help: "Gumroad doesn't stay logged in inside other sites, so this adds a button that opens your sales page." },
  sitestats: { help: "This site's numbers from your Stats page: real people, visits, time on site, accounts and sign-ups. Only you can see them." },
  page: { label: "The page's link, or its iframe code", placeholder: "https://...", help: "To find it: on the other site, look for a Share or Embed button and copy the link or code it gives you. If there isn't one, that site probably can't be shown here. Pages that need a login usually won't load." },
};
let embeds = [], embedUser = null;

async function saveEmbeds(list) {
  if (embedUser) await api("PUT", "/api/embeds", { list });
  else localStorage.setItem(LOCAL_EMBEDS, JSON.stringify(list));
  embeds = list;
}

// The extension a link is about, like "publisher.name". Works with its public page and its private manage pages.
function extensionOf(text) {
  const url = URL.parse(text), path = url?.pathname ?? "";
  const id = url?.hostname === "marketplace.visualstudio.com"
    ? url.searchParams.get("itemName") ?? /^\/manage\/publishers\/([^/]+)\/extensions\/([^/]+)/.exec(path)?.slice(1, 3).join(".")
    : url?.hostname === "open-vsx.org" ? /^\/extension\/([^/]+)\/([^/]+)/.exec(path)?.slice(1, 3).join(".") : null;
  return /^[\w-]{1,100}\.[\w.-]{1,100}$/.test(id ?? "") ? id : "";
}

// Turns what they pasted into something to save, or explains what's wrong with it.
function readEmbed(kind, text) {
  text = text.trim();
  // These sites can't be shown in an iframe, so use what works for them instead.
  const extension = extensionOf(text);
  if (extension) return { kind: "vscode", value: extension, title: extension };
  if (/^([\w-]+\.)?gumroad\.com$/.test(URL.parse(text)?.hostname ?? "")) kind = "gumroad";
  if (kind === "gumroad") return { kind, value: "", title: "Gumroad" };
  if (kind === "sitestats") return { kind, value: "", title: "Startup AI site stats" };
  if (kind === "vscode") {
    if (!/^[\w-]{1,100}\.[\w.-]{1,100}$/.test(text)) throw new Error("Paste the link to your extension's Marketplace page.");
    return { kind, value: text, title: text };
  }
  const code = /<iframe/i.test(text) ? new DOMParser().parseFromString(text, "text/html").querySelector("iframe")?.getAttribute("src") ?? "" : text;
  const url = URL.parse(code.startsWith("//") ? "https:" + code : code);
  if (url?.protocol !== "https:") throw new Error("Paste a link that starts with https://, or the iframe code.");
  if (url.hostname === location.hostname) throw new Error("That's this site. Paste a link to another one.");
  if (url.href.length > 2000) throw new Error("That link is too long.");
  return { kind, value: url.href, title: url.hostname.replace(/^www\./, "") };
}

async function marketplace(id) {
  const res = await fetch("https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery", {
    method: "POST", credentials: "omit", signal: AbortSignal.timeout(15000),
    headers: { Accept: "application/json;api-version=7.1-preview.1", "Content-Type": "application/json" },
    body: JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: id }] }], flags: 256 | 512 }), // numbers and newest version
  });
  if (!res.ok) throw new Error();
  const found = (await res.json()).results?.[0]?.extensions?.[0];
  if (!found) return null;
  const stat = (name) => found.statistics?.find((s) => s.statisticName === name)?.value ?? 0;
  return { name: found.displayName, version: found.versions?.[0]?.version, downloads: stat("install") + stat("downloadCount"), rating: stat("ratingcount") ? stat("averagerating") : null, ratings: stat("ratingcount") };
}
async function openVsx(id) {
  const [publisher, ...name] = id.split(".");
  const res = await fetch(`https://open-vsx.org/api/${publisher}/${name.join(".")}`, { credentials: "omit", signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error();
  return { downloads: (await res.json()).downloadCount ?? 0 };
}

const outside = (href, textContent) => make("a", { href, textContent, target: "_blank", rel: "noopener noreferrer" });
const tile = (title, value, note = "") => make("div", {}, make("p", { className: "soft", textContent: title }),
  make("p", { className: "big", textContent: value }), make("p", { className: "soft", textContent: note }));

// This site's own numbers, from the owner-only Stats page.
function fillSiteStats(body) {
  body.replaceChildren(make("p", { className: "soft", textContent: "Getting the numbers…" }));
  api("GET", "/api/stats").then(({ today, rows, accounts }) => {
    const since = new Date(Date.parse(today) - 6 * 864e5).toISOString().slice(0, 10);
    const total = (name) => rows.filter((r) => r.day >= since && r.name === name).reduce((sum, r) => sum + r.n, 0);
    const timed = total("timed"), s = timed ? Math.round(total("seconds") / timed) : 0;
    const time = !timed ? "–" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
    body.replaceChildren(make("div", { className: "embedtiles" },
      tile("Real people", number(total("person")), "last 7 days"), tile("Visits", number(total("visit")), "last 7 days"),
      tile("Time on site", time, "average per real visit"), tile("Accounts", number(accounts.total), "right now, without yours"),
      tile("Signed up", number(total("signup")), "last 7 days"), tile("Wrote posts", number(total("wrote")), "last 7 days")));
  }).catch((err) => body.replaceChildren(make("p", { className: "soft", textContent: err.status === 403 ? "Only the owner can see this. Log in with the owner's account." : "Couldn't load the numbers. Refresh to try again." })));
}

function fillVscode(embed, heading, body) {
  body.replaceChildren(make("p", { className: "soft", textContent: "Getting the numbers…" }));
  Promise.allSettled([marketplace(embed.value), openVsx(embed.value)]).then(([store, vsx]) => {
    const failed = (r) => r.status === "rejected", s = store.value, v = vsx.value;
    if (!failed(store) && !failed(vsx) && !s && !v) return body.replaceChildren(make("p", { textContent: "Couldn't find that extension. Check the link, remove this and add it again." }));
    if (s) heading.textContent = s.name;
    body.replaceChildren(make("div", { className: "embedtiles" },
      tile("VS Code Marketplace", s ? number(s.downloads) : "–", failed(store) ? "couldn't load" : s ? "installs and downloads" : "not listed there"),
      tile("Open VSX", v ? number(v.downloads) : "–", failed(vsx) ? "couldn't load" : v ? "downloads (Cursor and others)" : "not listed there"),
      tile("Rating", s?.rating ? `${number(s.rating)}/5` : "–", failed(store) ? "couldn't load" : s?.ratings ? `from ${plural(s.ratings, "rating")}` : "no ratings yet")),
    make("p", { className: "soft", textContent: `${s?.version ? `Version ${s.version}. ` : ""}The same person can be counted more than once, so real users are probably fewer.` }));
  });
}

// ---------- On the dashboard, an extension's numbers go inside its startup's card ----------
const inCard = (embed) => DASHBOARD && embed.kind === "vscode";
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
// The startup it was added to, or the one with the same name. Undefined when there isn't one.
const ownerOf = (embed) => allNames().find((name) => name === embed.startup)
  ?? allNames().find((name) => plain(name) && plain(name) === plain(embed.value.split(".").slice(1).join(".")));
const sameCard = (a, b) => inCard(a) && inCard(b) && a.value === b.value && ownerOf(a) === ownerOf(b);
const extensionBlocks = new Map(); // kept, so redrawing the cards doesn't get the numbers again

function extensionBlock(embed) {
  const heading = make("strong", { textContent: embed.title }), numbers = make("dl"), note = make("p", { className: "soft", textContent: "Getting the numbers…" });
  const remove = make("button", { type: "button", className: "link", textContent: "Remove" });
  remove.setAttribute("aria-label", `Remove ${embed.title}`);
  remove.onclick = async () => {
    if (!confirm("Remove this extension from your Dashboard and Analytics? Nothing changes on the Marketplace.")) return;
    try { await saveEmbeds(embeds.filter((e) => !sameCard(e, embed))); drawEvery(); showView(); showShortcut(); } catch (err) { alert("Not removed. " + err.message); }
  };
  Promise.allSettled([marketplace(embed.value), openVsx(embed.value)]).then(([store, vsx]) => {
    const failed = (r) => r.status === "rejected", s = store.value, v = vsx.value;
    if (!failed(store) && !failed(vsx) && !s && !v) { note.textContent = "Couldn't find that extension. Check the link, remove this and add it again."; return; }
    if (s) heading.textContent = s.name;
    numbers.replaceChildren(...[["VS Code Marketplace", s && number(s.downloads)], ["Open VSX", v && number(v.downloads)], ["Rating", s?.rating && `${number(s.rating)}/5`]]
      .map(([label, n]) => make("div", {}, make("dt", { textContent: label }), make("dd", { textContent: n || "–" }))));
    note.textContent = failed(store) || failed(vsx) ? "Some numbers couldn't load. Refresh to try again." : "Installs and downloads. The same person can count more than once.";
  });
  return make("div", { className: "extension" }, make("p", { className: "soft", textContent: "VS Code extension" }), heading, numbers, note,
    make("p", { className: "postlinks" }, outside("https://marketplace.visualstudio.com/items?itemName=" + encodeURIComponent(embed.value), "See page"),
      outside("https://marketplace.visualstudio.com/manage", "Full report"), remove));
}

// Runs each time the cards are drawn. Extensions without a startup get a card of their own.
function placeExtensions() {
  const list = embeds.filter(inCard), cards = $("everyList");
  cards.querySelectorAll(".extension").forEach((block) => block.remove());
  cards.querySelectorAll(".alone").forEach((card) => card.remove());
  for (const embed of list.filter((e, i) => list.findIndex((o) => sameCard(o, e)) === i)) {
    if (!extensionBlocks.has(embed.id)) extensionBlocks.set(embed.id, extensionBlock(embed));
    const block = extensionBlocks.get(embed.id), owner = ownerOf(embed);
    const card = owner === undefined ? null : [...cards.children].find((c) => c.dataset.startup === owner);
    if (card) card.append(block); else cards.append(make("article", { className: "startup alone" }, block));
  }
}

function embedPanel(embed) {
  const heading = make("h2", { textContent: embed.title }), body = make("div", { className: "embedbody" });
  const links = make("p", { className: "postlinks" });
  const remove = make("button", { type: "button", className: "link", textContent: "Remove" });
  remove.setAttribute("aria-label", `Remove ${embed.title}`);
  remove.onclick = async () => {
    if (!confirm("Remove this from your Analytics? Nothing changes on the other site.")) return;
    try { await saveEmbeds(embeds.filter((e) => e.id !== embed.id)); panel.remove(); showShortcut(); } catch (err) { alert("Not removed. " + err.message); }
  };
  if (embed.kind === "vscode") {
    fillVscode(embed, heading, body);
    links.append(outside("https://marketplace.visualstudio.com/items?itemName=" + encodeURIComponent(embed.value), "See page"),
      outside("https://marketplace.visualstudio.com/manage", "Full report"));
  } else if (embed.kind === "sitestats") {
    fillSiteStats(body);
    links.append(make("a", { href: "/stats", textContent: "Full stats" }));
  } else if (embed.kind === "gumroad") {
    body.append(make("p", { className: "soft", textContent: "Your sales, views and where buyers came from." }));
    links.append(outside("https://gumroad.com/dashboard/sales", "Open Gumroad sales"));
  } else {
    // It can run, but can't move this page somewhere else. Never allowed for this site's own pages (see readEmbed).
    const frame = make("iframe", { title: embed.title, loading: "lazy", referrerPolicy: "strict-origin" });
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox");
    if (URL.parse(embed.value)?.protocol === "https:" && URL.parse(embed.value).hostname !== location.hostname) frame.src = embed.value;
    body.append(frame, make("p", { className: "soft", textContent: "Blank or an error? That site doesn't allow being shown here. Open it instead." }));
    links.append(outside(embed.value, "Open"));
  }
  links.append(remove);
  const panel = make("section", { className: "panel embed" }, make("div", { className: "charthead" }, heading, links), body);
  panel.dataset.widget = "embed-" + embed.id;
  panel.dataset.name = embed.title;
  if (typeof embed.startup === "string") {
    panel.dataset.startup = embed.startup;
    if (DASHBOARD && embed.startup) body.before(make("p", { className: "soft", textContent: embed.startup })); // which startup it's for
  }
  return panel;
}

const showKind = () => {
  const kind = KINDS[$("embedKind").value];
  $("embedValueRow").hidden = !kind.label;
  $("embedLabel").textContent = kind.label ?? "";
  $("embedValue").placeholder = kind.placeholder ?? "";
  $("embedHelp").textContent = kind.help;
  $("embedError").hidden = true;
};
$("embedKind").onchange = showKind;
showKind();
$("embedForm").onsubmit = async (e) => {
  e.preventDefault();
  $("embedError").hidden = true;
  const button = $("embedForm").querySelector("button");
  button.disabled = true;
  try {
    const embed = { id: crypto.randomUUID(), ...readEmbed($("embedKind").value, $("embedValue").value), startup: viewing() };
    if (embeds.some((o) => o.kind === embed.kind && o.value === embed.value && (o.startup ?? null) === embed.startup)) throw new Error("You already added that.");
    if (embeds.length >= 12) throw new Error("You can add up to 12.");
    await saveEmbeds([...embeds, embed]);
    let panel;
    if (inCard(embed)) { drawEvery(); panel = extensionBlocks.get(embed.id) ?? $("every"); }
    else addWidget(panel = embedPanel(embed));
    showView();
    showShortcut();
    $("embedValue").value = "";
    $("embedBox").open = false;
    panel.scrollIntoView({ block: "nearest" });
  } catch (err) {
    $("embedError").textContent = err.message;
    $("embedError").hidden = false;
  }
  button.disabled = false;
};

$("addOther").onclick = () => {
  $("embedBox").open = true;
  $("embedBox").scrollIntoView({ block: "center" });
  $("embedKind").value = "vscode";
  showKind();
  $("embedValue").focus({ preventScroll: true });
};
// The shortcut at the top, until they've added something.
const showShortcut = () => { $("addOther").hidden = !DASHBOARD || embeds.length > 0; };

session.then(async ({ user }) => {
  embedUser = user;
  // Only the owner can add this site's own stats.
  if (user?.owner) $("embedKind").append(make("option", { value: "sitestats", textContent: "This site's stats (only you see it)" }));
  const local = localEmbeds();
  embeds = user ? (await api("GET", "/api/embeds")).list : local;
  if (user && local.length) {
    // Added before signing in: move them into the account.
    const extra = local.filter((e) => !embeds.some((o) => o.kind === e.kind && o.value === e.value && (o.startup ?? null) === (e.startup ?? null)));
    await saveEmbeds([...embeds, ...extra].slice(0, 12));
    localStorage.removeItem(LOCAL_EMBEDS);
  }
  embeds.filter((embed) => !inCard(embed)).forEach((embed) => addWidget(embedPanel(embed)));
  placeExtensions();
  postsReady.then(showView);
  showShortcut();
}).catch((err) => console.warn("Other analytics didn't load:", err.message));
