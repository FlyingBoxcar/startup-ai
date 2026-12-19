// Shared by every page: talking to the server, and the menu at the top.
async function api(method, path, data) {
  let res;
  try {
    res = await fetch(path, {
      method,
      keepalive: method !== "GET",
      headers: method === "GET" ? {} : { "Content-Type": "application/json" },
      body: method === "GET" ? undefined : JSON.stringify(data ?? {}),
    });
  } catch { throw new Error("Can't reach the app right now."); }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || "Something went wrong."), { status: res.status });
  return out;
}

const session = api("GET", "/api/me");

// Adds one to today's totals on the server. Nothing about the person is sent.
const OWNER_HERE = "startup-ai-owner"; // set once the owner has logged in on this browser, so their own visits never count
function count(what, extra = {}) { try { if (localStorage.getItem(OWNER_HERE)) return; } catch {} api("POST", "/api/count", { what, ...extra }).catch(() => {}); }
// The same, but at most once per visit (in this tab, until it's closed).
function countOnce(what, extra) {
  try {
    if (sessionStorage.getItem("counted-" + what)) return;
    sessionStorage.setItem("counted-" + what, "1");
  } catch { return; }
  count(what, extra);
}
{
  const from = URL.parse(document.referrer)?.hostname ?? "";
  if (from !== location.hostname) countOnce("visit", { site: from, ref: new URLSearchParams(location.search).get("ref") ?? "" });
}

// Counts a visit as real once someone scrolls, taps, types or moves the mouse. Bots mostly don't.
{
  let first = {};
  try {
    const now = { site: URL.parse(document.referrer)?.hostname ?? "", ref: new URLSearchParams(location.search).get("ref") ?? "" };
    first = JSON.parse(sessionStorage.getItem("came-from")) ?? now; // where they were before their first page here
    sessionStorage.setItem("came-from", JSON.stringify(first));
  } catch {}
  const signs = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];
  const real = (e) => {
    if (!e.isTrusted || navigator.webdriver) return;
    signs.forEach((sign) => removeEventListener(sign, real));
    countOnce("real", { ...first, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  };
  let counted = false;
  try { counted = Boolean(sessionStorage.getItem("counted-visit")); } catch {}
  if (counted) signs.forEach((sign) => addEventListener(sign, real, { passive: true }));
}

// Adds up how long someone uses the site: only while it's on screen, and not after a minute of doing nothing.
// Sent when they leave or switch tabs, and only for visits counted as real.
{
  let used = 0, last = Date.now(), active = last;
  const tick = () => {
    const now = Date.now();
    if (!document.hidden && now - active < 60e3) used += Math.min(now - last, 2000);
    last = now;
  };
  for (const sign of ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"]) addEventListener(sign, (e) => { if (e.isTrusted) active = Date.now(); }, { passive: true });
  setInterval(tick, 1000);
  const send = () => {
    try {
      const seconds = Math.round(used / 1000);
      if (!seconds || !sessionStorage.getItem("counted-real")) return;
      used = 0;
      const first = !sessionStorage.getItem("counted-time");
      sessionStorage.setItem("counted-time", "1");
      count("time", { seconds, first });
    } catch {}
  };
  document.addEventListener("visibilitychange", () => { if (document.hidden) send(); else last = active = Date.now(); });
  addEventListener("pagehide", send);
}

function menuLink(href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  return a;
}

session.then(({ user }) => {
  if (user?.owner) try { localStorage.setItem(OWNER_HERE, "1"); } catch {}
  const nav = document.getElementById("nav");
  if (!user) return nav.replaceChildren(menuLink("/login", "Log in"), menuLink("/signup", "Sign up"));
  const out = document.createElement("button");
  out.className = "link";
  out.textContent = "Log out";
  out.onclick = async () => {
    if (typeof push === "function") await push();
    try { await api("POST", "/api/logout"); localStorage.removeItem("startup-ai-key"); localStorage.removeItem("startup-ai-own-post"); sessionStorage.clear(); location.href = "/"; } catch (err) { alert(err.message); }
  };
  nav.replaceChildren(...(user.owner ? [menuLink("/stats", "Stats")] : []), ...(user.recovery ? [] : [menuLink("/recovery", "Recovery code")]), menuLink("/app", "My startups"), out);
}).catch(() => {});
