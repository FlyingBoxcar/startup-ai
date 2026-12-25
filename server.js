import { createServer } from "node:http";
import { readFile, mkdir, readdir, rename, rm, chmod } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID, scrypt as scryptCb, createHash, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync, backup } from "node:sqlite";

const scrypt = promisify(scryptCb);
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const PORT = Number(process.env.PORT) || 4321;
const HOST = process.env.HOST || "127.0.0.1"; // only this computer, unless HOST is set
const SITE_URL = (process.env.SITE_URL || `http://localhost:${PORT}`).replace(/\/+$/, ""); // the address people visit
const HTTPS = SITE_URL.startsWith("https://"); // true once the site is online
const { RESEND_API_KEY, MAIL_FROM, CONTACT_EMAIL, IP_HEADER, OWNER_EMAIL } = process.env; // explained in .env.example
const MAIL_URL = process.env.MAIL_URL || "https://api.resend.com/emails";
const RESET_MINUTES = 60;
const SESSION_DAYS = 30;

const DB_FILE = process.env.DB_FILE || here("data.db");
const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS resets (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS startups (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL, updated INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS startups_user ON startups(user_id);
  CREATE TABLE IF NOT EXISTS posts (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, id TEXT NOT NULL,
    data TEXT NOT NULL, PRIMARY KEY (user_id, id));
  CREATE TABLE IF NOT EXISTS embeds (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS stats (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name));
`);
if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === "recovery")) db.exec("ALTER TABLE users ADD COLUMN recovery TEXT");
const run = (sql, ...args) => db.prepare(sql).run(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);

const fail = (status, message) => Object.assign(new Error(message), { status });
const sha = (s) => createHash("sha256").update(s).digest("hex");

// ---------- Passwords and sessions ----------

async function hashPassword(password, salt = randomBytes(16).toString("hex")) {
  return `${salt}:${(await scrypt(password, salt, 64)).toString("hex")}`;
}
async function checkPassword(password, stored) {
  const mine = await hashPassword(password, stored.split(":")[0]);
  return timingSafeEqual(Buffer.from(mine), Buffer.from(stored));
}
const NOBODY = await hashPassword(randomUUID()); // so a wrong email takes as long as a wrong password

// A recovery code lets someone pick a new password without email. It's long and random, so a plain hash is enough.
const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // none that look alike
const newCode = () => Array.from(randomBytes(20), (b) => CODE_LETTERS[b % 32]).join("").match(/.{4}/g).join("-");
const hashCode = (code) => sha("recovery " + String(code ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1"));

const cookie = (value, seconds) =>
  `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${HTTPS ? "; Secure" : ""}`;

function startSession(res, userId) {
  const token = randomBytes(32).toString("base64url");
  run("DELETE FROM sessions WHERE expires < ?", Date.now());
  run("INSERT INTO sessions VALUES (?, ?, ?)", sha(token), userId, Date.now() + SESSION_DAYS * 864e5);
  res.setHeader("Set-Cookie", cookie(token, SESSION_DAYS * 86400));
}
const tokenOf = (req) => /(?:^|;\s*)session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
function userOf(req) {
  const token = tokenOf(req);
  return token && one(`SELECT users.id, users.email, users.recovery IS NOT NULL AS recovery FROM sessions JOIN users ON users.id = user_id
    WHERE token = ? AND expires > ?`, sha(token), Date.now());
}

// Slows down password guessing: a limited number of tries per 15 minutes.
const tries = new Map();
function limit(key, max) {
  const now = Date.now();
  if (tries.size > 10000) for (const [k, t] of tries) if (t.until < now) tries.delete(k);
  let t = tries.get(key);
  if (!t || t.until < now) tries.set(key, t = { n: 0, until: now + 15 * 60e3 });
  if (++t.n > max) throw fail(429, "Too many tries. Wait 15 minutes and try again.");
}

// Online, requests come through the host, which passes on the visitor's address in a header.
const ipOf = (req) => (IP_HEADER && req.headers[IP_HEADER.toLowerCase()]?.split(",").at(-1).trim()) || req.socket.remoteAddress;

// ---------- Stats: daily totals only, nothing about who did what ----------

// To count people once a day, visitors are told apart by a scrambled mix of their address and browser.
// It's only in memory, and is thrown away each day. A restart forgets it too, so someone can be counted again.
let seen = { day: "", salt: "", who: new Set() };
function firstToday(req) {
  if (seen.day !== today()) seen = { day: today(), salt: randomUUID(), who: new Set() };
  const id = sha(seen.salt + ipOf(req) + (req.headers["user-agent"] ?? ""));
  return !seen.who.has(id) && Boolean(seen.who.add(id));
}
const deviceOf = (req) => { const ua = req.headers["user-agent"] ?? ""; return /ipad|tablet|android(?!.*mobile)/i.test(ua) ? "Tablet" : /mobi|iphone|android/i.test(ua) ? "Phone" : "Computer"; };
// "America/New_York" to "New York, America". Only real time zones are kept.
function placeOf(zone) {
  try { zone = new Intl.DateTimeFormat("en", { timeZone: String(zone) }).resolvedOptions().timeZone; } catch { return "Unknown"; }
  const parts = zone.replaceAll("_", " ").split("/");
  return parts.length > 1 ? `${parts.at(-1)}, ${parts[0]}` : "Unknown";
}

const EVENTS = ["visit", "real", "time", "wrote", "sent", "open-x", "open-linkedin", "open-reddit"]; // the ones browsers may send
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|facebookexternalhit|curl|wget|python|axios/i;
const isOwner = (user) => Boolean(user && OWNER_EMAIL && user.email === OWNER_EMAIL.trim().toLowerCase());
const today = () => new Date().toISOString().slice(0, 10);

function count(name, n = 1) {
  run("INSERT INTO stats VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET n = n + excluded.n", today(), name, n);
}
// Where a visit came from: the ?ref= name on the link if it has one, otherwise the site it was on.
const KNOWN = [["X", /^(t\.co|(.+\.)?(x|twitter)\.com)$/], ["LinkedIn", /^(lnkd\.in|(.+\.)?linkedin\.(com|android))$/], ["Reddit", /^(redd\.it|(.+\.)?reddit\.com)$/],
  ["Google", /^(.+\.)?google\.[a-z.]+$/], ["Bing", /^(.+\.)?bing\.com$/], ["DuckDuckGo", /^(.+\.)?duckduckgo\.com$/],
  ["Facebook", /^(.+\.)?facebook\.com$/], ["Instagram", /^(.+\.)?instagram\.com$/], ["YouTube", /^(youtu\.be|(.+\.)?youtube\.com)$/]];
function sourceOf(input, start = "from ") {
  const ref = String(input.ref ?? "").toLowerCase(), site = String(input.site ?? "").toLowerCase();
  const name = /^[a-z0-9][\w-]{0,39}$/.test(ref) ? `Link: ${ref}`
    : !site ? "Direct or unknown"
    : KNOWN.find(([, hosts]) => hosts.test(site))?.[0] ?? (/^[a-z0-9.-]{1,60}$/.test(site) ? site.replace(/^www\./, "") : "Other");
  // Anyone can send made-up names, so only so many different ones are kept each day.
  const key = start + name;
  const room = one("SELECT 1 FROM stats WHERE day = ? AND name = ?", today(), key)
    || one("SELECT count(*) AS n FROM stats WHERE day = ? AND name LIKE ?", today(), start + "%").n < 50;
  return room ? key : start + "Other";
}

// ---------- Password reset emails ----------

async function sendReset(email, link) {
  if (!RESEND_API_KEY || !MAIL_FROM) return console.log(`Password reset link (email isn't set up yet): ${link}`);
  const res = await fetch(MAIL_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: MAIL_FROM, to: [email], subject: "Reset your Startup AI password",
      text: `Use this link to pick a new password. It works once, for ${RESET_MINUTES} minutes:\n\n${link}\n\nDidn't ask for this? Ignore this email and your password stays the same.`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Reset email wasn't sent: ${res.status} ${(await res.text()).slice(0, 300)}`);
}

// ---------- Backups ----------

// A copy of the database every day, keeping the newest 7.
const BACKUPS = process.env.BACKUP_DIR || join(dirname(DB_FILE), "backups");
async function backUp() {
  try {
    await mkdir(BACKUPS, { recursive: true, mode: 0o700 });
    const file = join(BACKUPS, `data-${new Date().toISOString().slice(0, 10)}.db`);
    const list = async () => (await readdir(BACKUPS)).filter((f) => /^data-\d{4}-\d\d-\d\d\.db$/.test(f)).sort();
    if ((await list()).some((f) => join(BACKUPS, f) === file)) return;
    await rm(file + ".part", { force: true });
    await backup(db, file + ".part");
    await chmod(file + ".part", 0o600);
    await rename(file + ".part", file); // so a half-finished copy never looks like a good one
    for (const old of (await list()).slice(0, -7)) await rm(join(BACKUPS, old));
  } catch (err) { console.error("Backup failed:", err); }
}

// ---------- API ----------

const LIMITS = { name: 40, who: 60, what: 100, why: 200, link: 200, icp: 5000, offer: 5000, post: 10000, postTitle: 300, x: 5000, linkedin: 5000, redditTitle: 300, reddit: 10000 };
function cleanStartup(b) {
  const data = { goal: b.goal === "users" ? "users" : "feedback", shown: b.shown === true, edited: b.edited === true, icpEdited: b.icpEdited === true, offerEdited: b.offerEdited === true };
  for (const [k, max] of Object.entries(LIMITS)) data[k] = typeof b[k] === "string" ? b[k].slice(0, max) : "";
  return JSON.stringify(data);
}
// A post on the Analytics tab. The numbers are typed in by the person; null means not filled in.
function cleanPost(b) {
  const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  if (!["x", "linkedin", "reddit"].includes(b.site) || !/^\d{4}-\d\d-\d\d$/.test(b.date)) throw fail(400, "Bad request.");
  const data = { startup: text(b.startup, 40), site: b.site, date: b.date, text: text(b.text, 200), url: /^https?:\/\//i.test(b.url) ? text(b.url, 500) : "" };
  data.at = Number.isSafeInteger(b.at) && b.at > 0 ? b.at : 0; // when it was added, to tell apart posts from the same day
  for (const k of ["views", "likes", "replies"]) data[k] = Number.isInteger(b[k]) && b[k] >= 0 && b[k] <= 1e9 ? b[k] : null;
  return JSON.stringify(data);
}
// The other dashboards someone added to their Analytics tab.
function cleanEmbeds(list) {
  if (!Array.isArray(list) || list.length > 12) throw fail(400, "You can add up to 12.");
  return JSON.stringify(list.map((e) => {
    const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const good = e && (e.kind === "gumroad" || e.kind === "sitestats" || (e.kind === "vscode" && /^[\w-]{1,100}\.[\w.-]{1,100}$/.test(e.value))
      || (e.kind === "page" && (e.value === "/stats?embed=1" || (typeof e.value === "string" && e.value.length <= 2000 && URL.parse(e.value)?.protocol === "https:"))));
    if (!good) throw fail(400, "Bad request.");
    return { id: text(e.id, 64), kind: e.kind, value: e.kind === "gumroad" || e.kind === "sitestats" ? "" : e.value, title: text(e.title, 60),
      startup: typeof e.startup === "string" ? e.startup.slice(0, 40) : null }; // null shows it with every startup
  }));
}
function credentials(b) {
  const email = String(b.email ?? "").trim().toLowerCase(), password = String(b.password ?? "");
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fail(400, "Enter a real email address.");
  if (password.length > 200) throw fail(400, "That password is too long.");
  return { email, password };
}
const signedIn = (user) => { if (!user) throw fail(401, "Log in first."); return user; };

const routes = {
  "GET /api/me": ({ user }) => ({
    user: user ? { email: user.email, owner: isOwner(user), recovery: user.recovery } : null,
    mail: Boolean(RESEND_API_KEY && MAIL_FROM),
    startups: user ? all("SELECT id, data FROM startups WHERE user_id = ? ORDER BY updated DESC", user.id)
      .map((s) => ({ id: s.id, data: JSON.parse(s.data) })) : [],
  }),
  "POST /api/signup": async ({ req, res, input }) => {
    const { email, password } = credentials(input);
    if (password.length < 8) throw fail(400, "Use at least 8 characters for your password.");
    limit("signup " + ipOf(req), 20);
    const id = randomUUID(), hash = await hashPassword(password);
    const added = run("INSERT INTO users (id, email, password, created) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", id, email, hash, Date.now());
    if (!added.changes) throw fail(409, "That email already has an account. Log in instead.");
    startSession(res, id);
    if (!isOwner({ email })) count("signup");
    return {};
  },
  "POST /api/count": ({ req, user, input }) => {
    if (!EVENTS.includes(input.what)) throw fail(400, "Bad request.");
    if (isOwner(user) || BOTS.test(req.headers["user-agent"] ?? "bot")) return {};
    limit("count from " + ipOf(req), 100);
    if (input.what === "time") { // seconds since this visit last reported
      if (!Number.isInteger(input.seconds) || input.seconds < 1) throw fail(400, "Bad request.");
      count("seconds", Math.min(input.seconds, 3600));
      if (input.first === true) count("timed"); // visits that have a time, for the average
      return {};
    }
    count(input.what);
    if (input.what === "visit") count(sourceOf(input));
    if (input.what === "real" && firstToday(req)) { // someone who scrolled, tapped, typed or moved the mouse
      count("person");
      count(sourceOf(input, "person from "));
      count("person on " + deviceOf(req));
      count("person in " + placeOf(input.zone));
    }
    return {};
  },
  "GET /api/stats": ({ user }) => {
    // Only the owner. On this computer, before an owner is set, anyone using it can look.
    if (!isOwner(user) && (HTTPS || OWNER_EMAIL)) throw fail(403, "Only the owner can see this.");
    const since = new Date(Date.now() - 89 * 864e5).toISOString().slice(0, 10);
    const accounts = all(`SELECT email, created, (SELECT count(*) FROM startups WHERE user_id = users.id) AS startups,
      (SELECT count(*) FROM posts WHERE user_id = users.id) AS posts FROM users ORDER BY created DESC`)
      .filter((a) => !isOwner(a)).map(({ created, startups, posts }) => ({ created, startups, posts })); // no emails
    return { today: today(), rows: all("SELECT day, name, n FROM stats WHERE day >= ? ORDER BY day", since), accounts: { total: accounts.length, list: accounts.slice(0, 100) } };
  },
  "POST /api/login": async ({ req, res, input }) => {
    const { email, password } = credentials(input);
    limit("login from " + ipOf(req), 50);
    limit("login " + email, 10);
    const found = one("SELECT id, password FROM users WHERE email = ?", email);
    const ok = await checkPassword(password, found?.password ?? NOBODY);
    if (!found || !ok) throw fail(401, "Wrong email or password.");
    tries.delete("login " + email);
    startSession(res, found.id);
    return {};
  },
  // Makes a new code and cancels the old one. Asks for the password, so someone at an unlocked computer can't take one.
  "POST /api/recovery": async ({ user, input }) => {
    limit("recovery " + signedIn(user).id, 10);
    const { password } = one("SELECT password FROM users WHERE id = ?", user.id), code = newCode();
    if (!(await checkPassword(String(input.password ?? "").slice(0, 200), password))) throw fail(403, "Wrong password.");
    run("UPDATE users SET recovery = ? WHERE id = ?", hashCode(code), user.id);
    return { code };
  },
  "POST /api/recover": async ({ req, res, input }) => {
    const { email, password } = credentials(input);
    if (password.length < 8) throw fail(400, "Use at least 8 characters for your password.");
    limit("recover from " + ipOf(req), 20);
    limit("recover " + email, 10);
    const hash = await hashPassword(password), code = newCode(); // a code works once, so they get a new one
    const found = one("UPDATE users SET password = ?, recovery = ? WHERE email = ? AND recovery = ? RETURNING id", hash, hashCode(code), email, hashCode(input.code));
    if (!found) throw fail(400, "That email and recovery code don't match.");
    run("DELETE FROM sessions WHERE user_id = ?", found.id); // logs out every device
    run("DELETE FROM resets WHERE user_id = ?", found.id);
    tries.delete("login " + email);
    startSession(res, found.id);
    return { code };
  },
  "POST /api/forgot": ({ req, input }) => {
    const { email } = credentials(input);
    if (HTTPS && !(RESEND_API_KEY && MAIL_FROM)) throw fail(503, "Password reset isn't available right now.");
    limit("forgot from " + ipOf(req), 10);
    limit("forgot " + email, 3);
    const found = one("SELECT id FROM users WHERE email = ?", email);
    if (found) {
      const token = randomBytes(32).toString("base64url");
      run("DELETE FROM resets WHERE expires < ?", Date.now());
      run("INSERT INTO resets VALUES (?, ?, ?)", sha(token), found.id, Date.now() + RESET_MINUTES * 60e3);
      // Not waited for, so the answer doesn't show whether that email has an account.
      sendReset(email, `${SITE_URL}/reset#${token}`).catch((err) => console.error(err.message));
    }
    return {};
  },
  "POST /api/reset": async ({ req, res, input }) => {
    const password = String(input.password ?? ""), token = sha(String(input.token ?? ""));
    if (password.length < 8) throw fail(400, "Use at least 8 characters for your password.");
    if (password.length > 200) throw fail(400, "That password is too long.");
    limit("reset from " + ipOf(req), 20);
    const hash = await hashPassword(password);
    const used = one("DELETE FROM resets WHERE token = ? AND expires > ? RETURNING user_id", token, Date.now());
    if (!used) throw fail(400, "This link has expired or was already used. Ask for a new one.");
    run("UPDATE users SET password = ? WHERE id = ?", hash, used.user_id);
    run("DELETE FROM resets WHERE user_id = ?", used.user_id);
    run("DELETE FROM sessions WHERE user_id = ?", used.user_id); // logs out every device
    tries.delete("login " + one("SELECT email FROM users WHERE id = ?", used.user_id).email);
    startSession(res, used.user_id);
    return {};
  },
  "POST /api/logout": ({ req, res }) => {
    run("DELETE FROM sessions WHERE token = ?", sha(tokenOf(req) ?? ""));
    res.setHeader("Set-Cookie", cookie("", 0));
    return {};
  },
  "DELETE /api/account": ({ user, res }) => {
    run("DELETE FROM users WHERE id = ?", signedIn(user).id);
    res.setHeader("Set-Cookie", cookie("", 0));
    return {};
  },
  "POST /api/startups": ({ user, input }) => {
    signedIn(user);
    if (one("SELECT count(*) AS n FROM startups WHERE user_id = ?", user.id).n >= 50) throw fail(400, "You can save up to 50 startups.");
    const id = randomUUID();
    run("INSERT INTO startups VALUES (?, ?, ?, ?)", id, user.id, cleanStartup(input), Date.now());
    return { id };
  },
  "PUT /api/startups/:id": ({ user, id, input }) => {
    const done = run("UPDATE startups SET data = ?, updated = ? WHERE id = ? AND user_id = ?", cleanStartup(input), Date.now(), id, signedIn(user).id);
    if (!done.changes) throw fail(404, "That startup was deleted.");
    return { id };
  },
  "DELETE /api/startups/:id": ({ user, id }) => {
    run("DELETE FROM startups WHERE id = ? AND user_id = ?", id, signedIn(user).id);
    return {};
  },
  "GET /api/posts": ({ user }) => ({
    posts: all("SELECT id, data FROM posts WHERE user_id = ?", signedIn(user).id).map((p) => ({ ...JSON.parse(p.data), id: p.id })),
  }),
  "PUT /api/posts/:id": ({ user, id, input }) => {
    signedIn(user);
    const data = cleanPost(input);
    if (id.length > 64) throw fail(400, "Bad request.");
    if (!one("SELECT 1 FROM posts WHERE user_id = ? AND id = ?", user.id, id)
      && one("SELECT count(*) AS n FROM posts WHERE user_id = ?", user.id).n >= 1000) throw fail(400, "You can track up to 1,000 posts.");
    run("INSERT INTO posts VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET data = excluded.data", user.id, id, data);
    return {};
  },
  "GET /api/embeds": ({ user }) => ({
    list: JSON.parse(one("SELECT data FROM embeds WHERE user_id = ?", signedIn(user).id)?.data ?? "[]"),
  }),
  "PUT /api/embeds": ({ user, input }) => {
    run("INSERT INTO embeds VALUES (?, ?) ON CONFLICT DO UPDATE SET data = excluded.data", signedIn(user).id, cleanEmbeds(input.list));
    return {};
  },
  "DELETE /api/posts/:id": ({ user, id }) => {
    run("DELETE FROM posts WHERE id = ? AND user_id = ?", id, signedIn(user).id);
    return {};
  },
};

const HTML = "text/html; charset=utf-8", JS = "text/javascript; charset=utf-8";
const pages = {
  "/": ["index.html", HTML], "/app": ["app.html", HTML], "/profile": ["app.html", HTML], "/analytics": ["analytics.html", HTML], "/dashboard": ["analytics.html", HTML],
  "/login": ["account.html", HTML], "/signup": ["account.html", HTML],
  "/forgot": ["account.html", HTML], "/reset": ["account.html", HTML], "/recover": ["account.html", HTML], "/recovery": ["account.html", HTML], "/privacy": ["privacy.html", HTML], "/stats": ["stats.html", HTML],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/common.js": ["common.js", JS], "/app.js": ["app.js", JS], "/ai.js": ["ai.js", JS], "/account.js": ["account.js", JS],
  "/posts.js": ["posts.js", JS], "/analytics.js": ["analytics.js", JS], "/stats.js": ["stats.js", JS], "/embeds.js": ["embeds.js", JS], "/widgets.js": ["widgets.js", JS],
};

async function readInput(req) {
  // Browsers can't send this from another site without permission, which blocks forged requests.
  if (req.headers["content-type"] !== "application/json") throw fail(415, "Not allowed.");
  if (req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw fail(403, "Not allowed.");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 100_000) throw fail(413, "That's too long.");
    chunks.push(chunk);
  }
  let input;
  try { input = JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { throw fail(400, "Bad request."); }
  if (!input || typeof input !== "object") throw fail(400, "Bad request.");
  return input;
}

const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' https://openrouter.ai https://marketplace.visualstudio.com https://open-vsx.org; frame-src 'self' https:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
  res.setHeader("Cache-Control", "no-store");
  if (HTTPS) res.setHeader("Strict-Transport-Security", "max-age=31536000");
  const send = (status, data) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  };
  try {
    const path = req.url.split("?")[0];
    if (req.method === "GET" && Object.hasOwn(pages, path)) {
      const [file, type] = pages[path];
      let content = await readFile(here("public/" + file));
      if (path === "/privacy") content = content.toString().replace("{{contact}}", () => (CONTACT_EMAIL ? `Email ${escapeHtml(CONTACT_EMAIL)}.`
        : `<a href="https://github.com/FlyingBoxcar/startup-ai/issues">Ask on GitHub</a>. Anyone can read what's posted there, so leave out private info.`));
      res.writeHead(200, { "Content-Type": type });
      return res.end(content);
    }
    const [, kind, id] = /^\/api\/(startups|posts)\/([\w-]+)$/.exec(path) ?? [];
    const key = `${req.method} ${id ? `/api/${kind}/:id` : path}`;
    if (!Object.hasOwn(routes, key)) throw fail(404, "Page not found.");
    const input = req.method === "GET" ? {} : await readInput(req);
    send(200, await routes[key]({ req, res, id, input, user: userOf(req) }));
  } catch (err) {
    if (!err.status) console.error(err);
    send(err.status ?? 500, { error: err.status ? err.message : "Something went wrong. Try again." });
  }
}).listen(PORT, HOST, () => {
  console.log(`Startup AI is running: ${SITE_URL}`);
  if (HTTPS) for (const name of ["RESEND_API_KEY", "MAIL_FROM", "CONTACT_EMAIL", "IP_HEADER", "OWNER_EMAIL"])
    if (!process.env[name]) console.warn(`Not set yet: ${name} (see .env.example)`);
});

await backUp();
setInterval(backUp, 3600e3).unref();

// Hosts stop the app this way on every update: finish what's open, then close the database.
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => {
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 5000).unref();
});
