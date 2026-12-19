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
function count(what, extra = {}) { api("POST", "/api/count", { what, ...extra }).catch(() => {}); }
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

function menuLink(href, text) {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  return a;
}

session.then(({ user }) => {
  const nav = document.getElementById("nav");
  if (!user) return nav.replaceChildren(menuLink("/login", "Log in"), menuLink("/signup", "Sign up"));
  const out = document.createElement("button");
  out.className = "link";
  out.textContent = "Log out";
  out.onclick = async () => {
    if (typeof push === "function") await push();
    try { await api("POST", "/api/logout"); localStorage.removeItem("startup-ai-key"); localStorage.removeItem("startup-ai-own-post"); sessionStorage.clear(); location.href = "/"; } catch (err) { alert(err.message); }
  };
  nav.replaceChildren(...(user.owner ? [menuLink("/stats", "Stats")] : []), ...(user.recovery ? [] : [menuLink("/recovery", "Get recovery code")]), menuLink("/app", "My startups"), out);
}).catch(() => {});
