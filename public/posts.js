// The list of posts shown on the Analytics tab. Used by the app page (to add to it) and the analytics page.
// Signed in: saved to the account. Signed out: kept in this browser only.
const SITES = { x: "X", linkedin: "LinkedIn", reddit: "Reddit" };
const LOCAL_POSTS = "startup-ai-posts";
const localPosts = () => { try { return JSON.parse(localStorage.getItem(LOCAL_POSTS)) ?? []; } catch { return []; } };
const keepLocalPosts = (list) => localStorage.setItem(LOCAL_POSTS, JSON.stringify(list));
const today = () => new Date().toLocaleDateString("en-CA"); // like 2026-12-18

const postsReady = session.then(async ({ user }) => {
  if (!user) return { user, list: localPosts() };
  // Posts added before signing in move into the account.
  for (const post of localPosts()) {
    await api("PUT", "/api/posts/" + post.id, post);
    keepLocalPosts(localPosts().filter((p) => p.id !== post.id));
  }
  return { user, list: (await api("GET", "/api/posts")).posts };
});
postsReady.catch(() => {});

let saves = Promise.resolve(); // the saves still on their way
async function savePost(post) {
  const { user, list } = await postsReady;
  if (user) {
    const job = api("PUT", "/api/posts/" + post.id, post);
    saves = Promise.allSettled([saves, job]);
    await job;
  } else keepLocalPosts([...localPosts().filter((p) => p.id !== post.id), post]);
  if (!list.includes(post)) list.push(post);
}

async function removePost(post) {
  const { user, list } = await postsReady;
  if (user) await api("DELETE", "/api/posts/" + post.id);
  else keepLocalPosts(localPosts().filter((p) => p.id !== post.id));
  list.splice(list.indexOf(post), 1);
}

// Gets the list again, in case another tab added to it.
async function refreshPosts() {
  const { user, list } = await postsReady;
  await saves;
  list.splice(0, list.length, ...(user ? (await api("GET", "/api/posts")).posts : localPosts()));
}

const newPost = (startup, site, text, date = today()) => ({
  id: crypto.randomUUID(), at: Date.now(), startup, site, date, url: "", views: null, likes: null, replies: null,
  text: text.trim().split("\n")[0].slice(0, 200),
});

// Adds a post when someone opens it on a site. Opening the same one again that day doesn't add it twice.
async function logPost(startup, site, text) {
  const post = newPost(startup, site, text);
  if (!post.text) return;
  const { list } = await postsReady;
  if (list.some((p) => ["startup", "site", "date", "text"].every((k) => p[k] === post[k]))) return;
  count("open-" + site);
  countOnce("sent");
  list.push(post); // before saving, so a quick second click sees it
  try { await savePost(post); } catch (err) { list.splice(list.indexOf(post), 1); throw err; }
}

// ---------- Pasting a link: works out which post it belongs to ----------

// Which site a post's link is from, and the link without tracking bits. Nothing if it isn't a link to a post.
function readPostLink(text) {
  const found = text.trim().match(/^(?:https?:\/\/)?(\S+)$/i), url = found && URL.parse("https://" + found[1]);
  if (!url) return null;
  const host = url.hostname.replace(/^(www|old|new|m|mobile|[a-z]{2})\./, ""), path = url.pathname;
  const site = /^(x|twitter)\.com$/.test(host) && /\/status\/\d+/.test(path) ? "x"
    : (host === "linkedin.com" && /^\/(posts|feed\/update)\/./.test(path)) || (host === "lnkd.in" && path.length > 1) ? "linkedin"
    : (host === "reddit.com" && /\/(comments|s)\/./.test(path)) || (host === "redd.it" && path.length > 1) ? "reddit" : "";
  return site && { site, url: (url.origin + path).slice(0, 500) };
}

// Adds the link to the newest post on that site that doesn't have one. Returns what to tell the person.
let lastMatch = null;
async function matchLink(text, startup = null) { // only among one startup's posts, if its name is given
  const link = readPostLink(text);
  if (!link) return "That isn't a link to a post. Open your post, then copy its link.";
  const { list } = await postsReady;
  if (list.some((p) => p.url === link.url)) return "You already added that link.";
  const post = list.filter((p) => p.site === link.site && !p.url && (startup === null || p.startup === startup))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.at ?? 0) - (a.at ?? 0))[0];
  if (!post) return `None of your ${SITES[link.site]} posts need a link. If this is a new one, add it by hand below first.`;
  post.url = link.url;
  try { await savePost(post); } catch (err) { post.url = ""; throw err; }
  lastMatch = post;
  return `Added to your ${SITES[link.site]} post: "${post.text.slice(0, 60)}${post.text.length > 60 ? "…" : ""}"`;
}

// The paste box on the Analytics tab. It fills in as soon as something is pasted.
function setUpLinkBox(after = () => {}, startup = () => null) {
  const box = document.getElementById("pasteLink"), note = document.getElementById("pasteNote");
  const add = async () => {
    const text = box.value;
    if (!text.trim()) return;
    try {
      note.textContent = await matchLink(text, startup());
      if (/^(Added|You already)/.test(note.textContent)) box.value = "";
      after();
    } catch (err) { note.textContent = "Not saved. " + err.message; }
  };
  box.onpaste = () => setTimeout(add);
  box.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } };
}

// ---------- Adding copied links by themselves ----------
// Only if they turn it on in Analytics and the browser allows it. When they come back to the app, it checks if
// the last thing they copied is a link to a post that needs one. Anything else they copied is ignored and never saved.

const AUTO_LINK = "startup-ai-auto-link", LAST_LINK = "startup-ai-last-link";
const autoLinkOn = () => localStorage.getItem(AUTO_LINK) === "on";
const mayReadCopied = async () => {
  try { return (await navigator.permissions.query({ name: "clipboard-read" })).state === "granted"; } catch { return false; }
};

async function addCopiedLink(after) {
  if (!autoLinkOn() || !document.hasFocus() || !(await mayReadCopied())) return;
  const link = readPostLink(await navigator.clipboard.readText());
  if (!link || link.url === localStorage.getItem(LAST_LINK)) return;
  const { list } = await postsReady;
  if (list.some((p) => p.url === link.url) || !list.some((p) => p.site === link.site && !p.url)) return;
  localStorage.setItem(LAST_LINK, link.url); // so Undo sticks
  const message = await matchLink(link.url), post = lastMatch;
  after();
  showToast(message, async () => { post.url = ""; await savePost(post); after(); });
}

let toastTimer = 0;
function showToast(message, undo) {
  document.querySelector(".toast")?.remove();
  const toast = document.createElement("div"), button = document.createElement("button");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  button.className = "link";
  button.textContent = "Undo";
  button.onclick = () => { toast.remove(); undo().catch((err) => alert("Not undone. " + err.message)); };
  toast.append(message, button);
  document.body.append(toast);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.remove(), 12000);
}

// Runs when they come back to this tab.
function whenBack(after = () => {}) {
  let running = false;
  addEventListener("focus", async () => {
    if (running) return;
    running = true;
    try { await refreshPosts(); after(); await addCopiedLink(after); } catch (err) { console.warn("Couldn't check for new posts:", err.message); }
    running = false;
  });
}
