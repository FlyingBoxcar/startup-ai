const $ = (id) => document.getElementById(id);
const MEASURES = { views: "Views", likes: "Likes", replies: "Replies" };
const number = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 1 });
const plural = (n, word) => `${number(n)} ${word}${n === 1 ? "" : "s"}`;
let posts = [];

function make(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

// Accepts 1234, 1,234 and 1.2K. Blank means not filled in, which is different from 0.
function readNumber(text) {
  const s = text.trim().toLowerCase().replaceAll(",", "");
  if (!s) return null;
  const found = /^(\d+(?:\.\d+)?)([km]?)$/.exec(s);
  const n = found && Math.round(found[1] * ({ k: 1e3, m: 1e6 }[found[2]] ?? 1));
  if (!found || n > 1e9 || (!found[2] && found[1].includes("."))) throw new Error("Type a whole number, like 250 or 1.2K.");
  return n;
}

const shown = () => posts.filter((p) => !$("filter").value || p.startup === $("filter").value);
const sorted = () => shown().sort((a, b) => b.date.localeCompare(a.date) || a.site.localeCompare(b.site) || a.id.localeCompare(b.id));
const filled = (list, key) => list.filter((p) => p[key] !== null);
const total = (list, key) => filled(list, key).reduce((sum, p) => sum + p[key], 0);

function drawResults() {
  const list = shown(), key = $("measure").value, name = MEASURES[key].toLowerCase();
  $("totals").hidden = $("compare").hidden = !Object.keys(MEASURES).some((k) => filled(list, k).length);
  $("stats").replaceChildren(...[["Posts", list.length], ...Object.entries(MEASURES).map(([k, title]) =>
    [title, filled(list, k).length ? total(list, k) : null])].map(([title, n]) =>
    make("div", { className: "panel" }, make("p", { className: "soft", textContent: title }),
      make("p", { className: "big", textContent: n === null ? "–" : number(n) }))));

  // Average per post, counting only posts where the number is filled in.
  const rows = Object.entries(SITES).map(([site, title]) => {
    const some = filled(list.filter((p) => p.site === site), key);
    return { title, count: some.length, average: some.length ? total(some, key) / some.length : 0 };
  });
  const top = Math.max(...rows.map((r) => r.average));
  $("chartTitle").textContent = `Average ${name} per post`;
  $("chart").replaceChildren(...rows.map((r) => {
    const bar = make("span", { className: "mark" });
    bar.style.width = top ? `${r.average / top * 100}%` : "0";
    return make("div", { className: "barrow" }, make("strong", { textContent: r.title }),
      make("div", { className: "track" }, bar),
      make("span", { className: "value", textContent: r.count ? number(r.average) : "–" }),
      make("span", { className: "soft", textContent: r.count ? `from ${plural(r.count, "post")}` : "no numbers yet" }));
  }));

  const ranked = rows.filter((r) => r.count).sort((a, b) => b.average - a.average);
  const few = ranked.some((r) => r.count < 5) ? " It's only a few posts so far, so this could change." : "";
  $("insight").textContent = ranked.length < 2 ? `Fill in ${name} for posts on two sites to compare them.`
    : ranked[0].average === ranked[1].average ? `${ranked[0].title} and ${ranked[1].title} are tied.${few}`
    : `${ranked[0].title} gets you the most ${name}.${few}`;
}

async function attempt(job) {
  $("problem").hidden = true;
  try { await job(); } catch (err) { $("problem").textContent = "Not saved. " + err.message; $("problem").hidden = false; }
}

function findPost(post) {
  const words = post.text.replace(/["\u201c\u201d]/g, "").split(/\s+/).slice(0, 10).join(" "), q = encodeURIComponent;
  return post.site === "x" ? `https://x.com/search?q=${q(`"${words}"`)}&f=live`
    : post.site === "linkedin" ? `https://www.linkedin.com/search/results/content/?keywords=${q(words)}&postedBy=${q('["me"]')}&sortBy=${q('"date_posted"')}` // only their own posts
    : `https://www.reddit.com/search/?q=${q(words)}&sort=new`;
}

// Opens every post in the list, newest first. Without its link, a post opens as a search, same as clicking it.
const MOST_TABS = 10;
$("openPosts").onclick = () => {
  const list = sorted(), opening = list.slice(0, MOST_TABS);
  const blocked = opening.filter((post) => {
    const tab = window.open("", "_blank");
    if (!tab) return true;
    tab.opener = null;
    tab.location.href = post.url || findPost(post);
  }).length;
  const opened = opening.length - blocked, searches = opening.filter((p) => !p.url).length;
  $("openNote").textContent = blocked
    ? `Your browser opened ${opened} of ${opening.length}. Allow pop-ups for this site (in Chrome, click the icon left of the web address, then Site settings), then try again.`
    : [list.length > MOST_TABS ? `Opened your newest ${MOST_TABS} of ${list.length}.` : `Opened ${plural(opened, "post")}.`,
      searches ? `${searches} ${searches === 1 ? "has" : "have"} no link yet, so ${searches === 1 ? "it" : "they"} opened as a search.` : ""].filter(Boolean).join(" ");
};

function postRow(post) {
  const name = `${SITES[post.site]} post, ${post.text}`;
  // Both open the post. Without its link, they search the site for it instead.
  const link = make("a", { target: "_blank", rel: "noopener" });
  const title = make("a", { target: "_blank", rel: "noopener", textContent: post.text });
  const showLink = () => {
    link.href = title.href = post.url || findPost(post);
    link.textContent = post.url ? "See post" : `Find it on ${SITES[post.site]}`;
  };
  showLink();

  // Saves one box when they leave it. The old value comes back if it can't be saved.
  const field = (title, key, read, show, extra = {}) => {
    const box = make("input", { value: show(post[key]), autocomplete: "off", ...extra });
    box.setAttribute("aria-label", `${title}: ${name}`);
    box.onchange = () => attempt(async () => {
      box.setCustomValidity("");
      let value;
      try { value = read(box.value); } catch (err) { box.setCustomValidity(err.message); box.reportValidity(); return; }
      const old = post[key];
      post[key] = value;
      try { await savePost(post); } catch (err) { post[key] = old; box.value = show(old); throw err; }
      box.value = show(value);
      showLink();
      drawResults();
    });
    box.oninput = () => box.setCustomValidity("");
    return make("label", {}, make("span", { textContent: title }), box);
  };
  const readLink = (text) => {
    const s = text.trim();
    if (!s) return "";
    const url = URL.parse(/^https?:\/\//i.test(s) ? s : "https://" + s);
    if (!url?.hostname.includes(".")) throw new Error("Paste the link to your post.");
    return url.href;
  };
  const likes = post.site === "reddit" ? "Upvotes" : "Likes", replies = post.site === "x" ? "Replies" : "Comments";
  const asText = (n) => (n === null ? "" : number(n)), digits = { inputMode: "decimal", maxLength: 15, placeholder: "–" };
  const remove = make("button", { type: "button", className: "link", textContent: "Delete" });
  remove.setAttribute("aria-label", `Delete: ${name}`);
  remove.onclick = () => confirm("Delete this from your analytics? The real post stays up.") &&
    attempt(async () => { await removePost(post); draw(); });

  const when = new Date(post.date + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return make("article", { className: "post" },
    make("div", { className: "posthead" },
      make("p", { className: "soft", textContent: [SITES[post.site], post.startup, when].filter(Boolean).join(" · ") }),
      make("p", { className: "posttext" }, title),
      make("p", { className: "postlinks" }, link, remove)),
    make("div", { className: "numbers" },
      field("Views", "views", readNumber, asText, digits),
      field(likes, "likes", readNumber, asText, digits),
      field(replies, "replies", readNumber, asText, digits),
      field("Link", "url", readLink, (s) => s, { maxLength: 500, placeholder: "paste it here", inputMode: "url" })));
}

function draw() {
  const names = [...new Set(posts.map((p) => p.startup).filter(Boolean))].sort(), picked = $("filter").value;
  $("filter").replaceChildren(new Option("All startups", ""), ...names.map((n) => new Option(n, n)));
  $("filter").value = names.includes(picked) ? picked : "";
  $("filter").hidden = names.length < 2;
  const list = sorted();
  $("openPosts").hidden = !list.length;
  $("openPosts").textContent = list.length > MOST_TABS ? `Open newest ${MOST_TABS}` : "Open all posts";
  $("linkPanel").hidden = !posts.length;
  $("help").textContent = posts.length
    ? "Copy the numbers from each site. Delete any you didn't end up posting."
    : "Nothing here yet. When you send a post from the Posts tab, it shows up here.";
  $("list").replaceChildren(...list.map(postRow));
  drawResults();
}

setUpLinkBox(() => draw());
// Leaves the list alone while they're in the middle of typing in it.
whenBack(() => { if (!$("list").contains(document.activeElement)) draw(); });

const autoHelp = () => { $("autoNote").textContent = $("autoLink").checked ? "On. Copy your post's link, come back here or to the Posts tab, and it's added." : ""; };
$("autoLink").onchange = async () => {
  if ($("autoLink").checked) {
    try { await navigator.clipboard.readText(); } catch {} // makes the browser ask
    if (!(await mayReadCopied())) {
      $("autoLink").checked = false;
      $("autoNote").textContent = "Your browser didn't allow it. In Chrome, click the icon left of the web address, then Site settings, and set Clipboard to Allow. Safari and Firefox can't do this, so paste links instead.";
      return;
    }
  }
  localStorage.setItem(AUTO_LINK, $("autoLink").checked ? "on" : "off");
  autoHelp();
  addCopiedLink(draw).catch(() => {});
};
mayReadCopied().then((allowed) => { $("autoLink").checked = allowed && autoLinkOn(); autoHelp(); });
$("filter").onchange = draw;
$("measure").onchange = drawResults;
$("addSite").replaceChildren(...Object.entries(SITES).map(([id, title]) => new Option(title, id)));
$("addDate").value = $("addDate").max = today();
$("add").onsubmit = (e) => {
  e.preventDefault();
  attempt(async () => {
    const names = [...new Set(posts.map((p) => p.startup).filter(Boolean))];
    const post = newPost($("filter").value || (names.length === 1 ? names[0] : ""), $("addSite").value, $("addText").value, $("addDate").value);
    if (!post.text) return;
    await savePost(post);
    $("addText").value = "";
    draw();
  });
};

postsReady.then(({ user, list }) => {
  posts = list;
  $("signedOut").hidden = Boolean(user);
  $("page").hidden = false;
  draw();
}).catch(() => { $("loadError").hidden = false; });
