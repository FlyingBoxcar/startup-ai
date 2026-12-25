const $ = (id) => document.getElementById(id);
const INFO = ["name", "who", "what", "why", "link"];
const POSTS = ["x", "linkedin", "redditTitle", "reddit"];
const SINGLE = ["post", "postTitle"]; // the Post one thing widget
const DEFINITIONS = ["icp", "offer"];
const DRAFTS = [...DEFINITIONS, ...POSTS, ...SINGLE];
const form = $("info");

// ---------- Cleaning up what they typed so it fits in a sentence ----------

const lowerFirst = (s) => s.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase());
const upperFirst = (s) => s.replace(/^./, (c) => c.toUpperCase());
const tidy = (id) => $(id).value.trim().replace(/[.,\s]+$/, "");

// "Their problem" from the ICP, or nothing if it isn't filled in yet.
const problemIn = (icp) => icp.match(/^Their problem: (?!\[)(.+)$/m)?.[1].trim() ?? "";

// Turns "What does it do?" into a full sentence, however they started it.
function whatItDoes() {
  const s = lowerFirst(tidy("what").replace(/[!?]+$/, "")), first = s.split(/\s+/)[0].toLowerCase();
  if (!s) return "";
  if (/^(it|it's|its|this|we|i|you|they)$/.test(first)) return upperFirst(s).replace(/^Its /, "It's ") + ".";
  if (/^(a|an|the|like)$/.test(first)) return `It's ${s}.`;
  if (/\b(app|site|website|tool|game|store|shop|service|platform|marketplace|newsletter|bot|extension)$/i.test(s)) return `It's ${/^[aeiou]/i.test(s) ? "an" : "a"} ${s}.`;
  if (/^to$/.test(first)) return `It helps them ${s.slice(3)}.`;
  return /[^s]s$/.test(first) ? `It ${s}.` : `It helps them ${s}.`;
}

function readInfo() {
  const link = $("link").value.trim();
  return {
    name: tidy("name"),
    who: lowerFirst(tidy("who").replace(/^for\s+/i, "")),
    does: whatItDoes(),
    problem: lowerFirst(problemIn($("icp").value).replace(/[.,!?\s]+$/, "")),
    why: upperFirst(tidy("why").replace(/^because\s+/i, "")),
    link: link && !/^https?:\/\//i.test(link) ? "https://" + link : link,
    goal: form.elements.goal.value,
  };
}

const paragraphs = (...parts) => parts.filter(Boolean).join("\n\n");

// X counts every link as 23 characters.
const xLength = (s) => [...s.replace(/https?:\/\/\S+/g, "x".repeat(23))].length;

// ---------- The posts. Change the wording here. ----------

function writePosts(i) {
  const tryIt = i.goal === "users";
  const why = i.why && i.why + ".";
  const problem = i.problem && `The problem: ${i.problem}.`;
  const pitch = `${tryIt ? "I made" : "I'm making"} ${i.name} for ${i.who}.${i.does && " " + i.does}`;
  const known = problem || i.does;

  const xAsk = tryIt
    ? (i.link ? `Try it and tell me what's bad about it: ${i.link}` : "Want to try it? Reply and I'll send it to you.")
    : `${known ? "Would you use this? Be honest." : "What should it fix first?"}${i.link ? " " + i.link : ""}`;
  const fits = [[pitch, problem, why, xAsk], [pitch, problem, xAsk], [pitch, xAsk]].map((p) => paragraphs(...p));

  return {
    x: fits.find((text) => xLength(text) <= 280) ?? fits[2],
    linkedin: paragraphs(
      pitch,
      problem,
      why && `Why: ${lowerFirst(why)}`,
      tryIt ? `I'm looking for a few ${i.who} to try it and tell me what's missing.`
        : `It's early, so I'm looking for honest feedback before I go further.`,
      tryIt ? "If that's you, or you know someone, comment or message me."
        : `If you know any ${i.who}, what do they struggle with most?`,
      i.link),
    redditTitle: tryIt
      ? `I made something for ${i.who}. What would you change?`
      : `${upperFirst(i.who)}: ${problem ? "is this a real problem for you, and how do you deal with it?" : i.does ? "would you use something like this?" : "what's a problem you wish someone would fix?"}`,
    reddit: tryIt
      ? paragraphs(
          `I made ${i.name} for ${i.who}, so I'm obviously biased.${i.does && " " + i.does}`,
          problem,
          why,
          "I'd like to know what's confusing, what's missing, and whether you'd use it again.",
          i.link || "If you want to try it, comment and I'll send it to you.")
      : paragraphs(
          `I'm working on ${i.name}, something for ${i.who}.${i.does && " " + i.does} Before I go further I want to know if I'm solving the right thing.`,
          problem,
          why,
          known ? "How do you deal with this now? What have you tried, and what was annoying about it?"
            : "What annoys you most right now? What have you tried, and why didn't it work?",
          i.link && `Here's what I have so far, if you're curious: ${i.link}`),
  };
}

// ---------- First draft of the ICP and offer. Who it's for stays in the form only. ----------

function writeDefinitions(i) {
  return {
    icp: "",
    offer: `Price: free for now\nNext step: ${i.link ? "try it at " + i.link : "message me to try it"}`,
  };
}

// ---------- What people can ask Claude. Add or change any of these. ----------

const ASKS = {
  "Improve my posts": () =>
    "Improve my three posts below. Make them sound like a real person, not an ad. No hashtags or buzzwords. " +
    `${X_LIMIT} ` +
    "The Reddit post should start a real conversation and be open that I'm the one making this.\n\n" +
    `X:\n${$("x").value}\n\nLinkedIn:\n${$("linkedin").value}\n\nReddit title: ${$("redditTitle").value}\n${$("reddit").value}`,
  "Poke holes in my idea": () =>
    "Tell me the 3 biggest reasons this could fail, most serious first. Be blunt but fair. " +
    "For each one, give me a cheap way to test it this week.",
  "Find my competitors": () =>
    "Search the web for products or habits my users already rely on for this. Show what each one does, what it costs and what people complain about, with links. " +
    "Then tell me where I could be different. Say so if you can't confirm something.",
  "Get my first 10 users": () =>
    "Give me a plan to find my first 10 users by hand, without paying for ads. Name the specific kinds of places these people are, " +
    "and write the first message I should send. It should be honest and not spammy.",
  "Work out what to charge": () =>
    "Help me decide if and what to charge. Suggest one simple price to test, explain why, and write the exact question I should ask 5 people to find out if they'd pay.",
};

function describe(i) {
  return paragraphs(
    "Here's my startup.",
    [`Name: ${i.name}`, `Who it's for: ${i.who}`, i.does && `What it does: ${i.does}`,
      i.why && `Why I'm making it: ${i.why}`, i.link && `Link: ${i.link}`,
      `Right now I want: ${i.goal === "users" ? "people to try it" : "honest feedback on the idea"}`].filter(Boolean).join("\n"),
    $("icp").value.trim() && `My ICP (ideal customer):\n${$("icp").value.trim()}`,
    $("offer").value.trim() && `My offer:\n${$("offer").value.trim()}`,
    /\[[^\]]+\]/.test($("icp").value + $("offer").value) && "Anything still in [brackets] is something I haven't worked out yet.");
}

function claudePrompt(i, ask) {
  return paragraphs(describe(i), ASKS[ask](),
    "Don't make up numbers, users, quotes or results. If one detail from me would make your answer much better, ask for it at the end.");
}

// ---------- When an AI account is linked, it fills these in on the page ----------

const HONEST = "Use only facts I gave you. Never invent numbers, users, quotes, features or results. Plain text only, no markdown.";
const FIELDS = {
  x: "X post, 2 to 4 short sentences, 100 to 220 characters in total including any link. Never longer. The first line has to make the right person stop scrolling. Short lines.",
  linkedin: "LinkedIn post, 90 to 150 words in short paragraphs. Start with the problem, then what I'm making and why, then one easy question to answer.",
  redditTitle: "Reddit title, under 200 characters. A real question about the problem. Don't mention the product.",
  reddit: "Reddit post, 90 to 160 words. Mostly about the problem and how people handle it now. Say openly that I'm the one making this. End with two specific questions.",
};
const fieldsFor = (ids) => Object.fromEntries(ids.map((id) => [id, FIELDS[id]]));
const X_LIMIT = "The X post has a hard limit: X rejects anything over 280 characters, counting spaces and links. Aim for 35 words or fewer, " +
  "which is about 200 characters. If it runs longer, cut a sentence. " +
  "Give only the post itself: never write its length, a character or word count, or a note about the rules.";
const POST_STYLE = [
  "How to write them:",
  "- Don't just join my answers together. Work out why this matters to these people and build each post around that.",
  "- Describe one ordinary moment when they'd run into the problem. Keep it general, like \"you know when...\". Don't present it as something that happened to me or to a real person.",
  "- Give each of the three posts a different opening and a different angle.",
  "- Ask for something small and specific, not just \"thoughts?\".",
  "- Sound like me texting a smart friend: plain words, short sentences. No hashtags, emojis, buzzwords or ad talk like \"game-changer\" or \"excited to announce\".",
  "- Never put anything marked (guess) or in [brackets] in a post. If my answers are thin, write about the problem instead of making up features.",
  `- ${X_LIMIT}`,
].join("\n");
const WEB_ONLY = "Find my competitors"; // needs a web search, so it always opens in Claude

let busy = false, before = null;
let spot = null; // the message line next to the button they clicked

function showAI(message) {
  const linked = Boolean(aiKey());
  for (const el of document.querySelectorAll(".spot")) el.textContent = el === spot ? message ?? "" : "";
  if (spot) message = undefined;
  $("aiText").textContent = message ?? (!linked ? "Link an AI account and the AI will fill in posts from your business."
    : aiChoice() === "free" ? "Using GLM, a free AI by Z.ai. Daily limit, and it may save what you type."
    : "Claude is on. Usually under a cent a click.");
  $("aiText").hidden = !$("aiText").textContent;
  $("aiLink").textContent = linked ? "Unlink" : "Link AI account";
  $("aiLink").classList.toggle("plain", linked);
  $("undo").hidden = !before || busy;
  $("cancelAI").hidden = !busy;
  $("model").hidden = !linked;
  $("model").value = aiChoice();
  $("askNote").textContent = linked ? "Answers show up here. Finding competitors needs the web, so it opens in Claude."
    : "Opens Claude with your startup filled in. Uses your own Claude account.";
  for (const id of ["write", "writeHere", "pick", "new", "remove", "aiLink", "model"]) $(id).disabled = busy;
}

let progress = () => {}; // changes the "working on it" message while an AI job runs

// Runs one AI job at a time. The boxes stay editable.
async function withAI(working, job) {
  if (busy) return;
  busy = true;
  aiStop = new AbortController();
  $("cancelAI").disabled = false;
  (spot ?? $("aiText")).after($("cancelAI"));
  showAI(working);
  const start = Date.now();
  progress = (message) => showAI(working = message);
  const clock = setInterval(() => showAI(`${working} ${Math.round((Date.now() - start) / 1000)} seconds so far.`), 5000);
  let message;
  try { message = await job(); } catch (err) { message = err.message; }
  if (spot) spot.after($("undo"));
  clearInterval(clock);
  busy = false;
  aiStop = null;
  showAI(message);
}

// Some AIs add a note like "(198 characters)" or "Counted: 35 words" to the end of a post. This takes it off.
const LENGTH_NOTE = (() => {
  const size = String.raw`\d+\s*(?:\/\s*280\b|(?:char(?:acter)?|word)s?\b)`, label = String.raw`(?:char(?:acter)?|word)s?\s*(?:count|length)?\s*:\s*~?\d+`;
  return new RegExp(String.raw`\s*(?:[(\[][^()\[\]\n]*(?:\bcounted\b|${size}|${label})[^()\[\]\n]*[)\]]` + // in brackets
    String.raw`|\n[ \t*_-]*(?:(?:about|approx\.?|total|length|count(?:ed)?)?\W*${size}|${label}|counted\b)[^\n]*` + // on its own line
    String.raw`|\s\*{0,2}count(?:ed)?:?\s*(?:at\s+)?~?${size}[^\n]*)[\s*_.]*$`, "i"); // after the last sentence
})();
const withoutNote = (text) => text.replace(LENGTH_NOTE, "").trim() || text;

// AIs are bad at counting, so check the X post here. Ask once for a shorter one, then cut sentences if needed.
async function fitX(text) {
  if (xLength(text) <= 280) return text;
  try {
    const { x } = await askAI(`This X post is ${xLength(text)} characters. Rewrite it in under 200 characters. Keep the opening idea, ` +
      `the question at the end and any link. Don't add new facts. Plain text only.\n\n${text}`, { x: "The shorter X post, under 200 characters." }, { seconds: 25 });
    if (xLength(x.trim()) < xLength(text)) text = x.trim();
  } catch {} // cutting below still works without the AI
  // Drops sentences from the middle, so the opening and the question or link at the end stay.
  const parts = text.match(/\S[^]*?(?:[.!?](?=\s)|\n|$)\s*/g) ?? [text];
  if (parts.length > 2 && /^https?:\S+\s*$/.test(parts.at(-1))) parts.push(parts.splice(-2).join("")); // a link stays with its question
  while (parts.length > 2 && xLength(parts.join("").trim()) > 280) parts.splice(-2, 1);
  return parts.join("").trim();
}

const POST_NAMES = { x: "X", linkedin: "LinkedIn", reddit: "Reddit" };

// Each box is filled as soon as the AI finishes it. Boxes the person typed in meanwhile are left alone.
let typedIn = new Set();
async function fillWithAI(ids, request) {
  const startup = current, ready = [], replaced = {};
  const last = Object.fromEntries(ids.map((id) => [id, $(id).value]));
  typedIn = new Set();
  const fill = (id, text) => {
    if (POSTS.includes(id)) text = withoutNote(text);
    if ($(id).value !== last[id]) typedIn.add(id);
    if (typedIn.has(id)) return;
    replaced[id] ??= last[id];
    $(id).value = last[id] = text;
    before = { startup, drafts: replaced };
    update();
  };
  try {
    const answer = await askAI(paragraphs(describe(readInfo()), request, HONEST), fieldsFor(ids), { onField(id, text) {
      fill(id, text);
      if (POST_NAMES[id] && !ready.includes(POST_NAMES[id])) ready.push(POST_NAMES[id]);
      if (ready.length) progress(`${ready.join(" and ")} ${ready.length > 1 ? "are" : "is"} ready. Still writing the rest.`);
    }, onRetry() { progress("That AI didn't answer properly. Trying another one."); } });
    const writer = answeredBy;
    for (const id of ids) fill(id, answer[id].trim());
    if (!typedIn.has("x") && xLength($("x").value) > 280) {
      progress("All written. Making the X post shorter.");
      fill("x", await fitX($("x").value));
    }
    save();
    return `Done by ${writer}. Check it before you post, especially anything marked (guess).`;
  } catch (err) {
    if (ready.length) save();
    // Posts that were already done stay, and Undo takes them back out.
    if (err.canceled) err.message = ready.length ? `Canceled. ${ready.join(" and ")} finished first, so ${ready.length > 1 ? "they're" : "it's"} filled in.` : "Canceled. Nothing changed.";
    err.ready = ready;
    throw err;
  }
}

const currentPosts = () => `My posts now:\n\nX:\n${$("x").value}\n\nLinkedIn:\n${$("linkedin").value}\n\n` +
  `Reddit title: ${$("redditTitle").value}\n${$("reddit").value}`;

const IN_PAGE = {
  "Improve my posts": () => fillWithAI(POSTS, `Rewrite my three posts so they're clearly better, not lightly edited. Keep any personal details I added.\n\n${POST_STYLE}\n\n${currentPosts()}`),
};

function runAsk(ask) {
  return withAI("Working on it. Free AI can take a minute…", async () => {
    if (IN_PAGE[ask]) return IN_PAGE[ask]();
    const { answer } = await askAI(paragraphs(describe(readInfo()), ASKS[ask](), HONEST),
      { answer: "The full answer in plain text, under 350 words, with blank lines between points." });
    $("answer").value = answer.trim();
    $("answer").hidden = false;
    $("answer").scrollIntoView({ block: "nearest" });
    return `${answeredBy} answered "${ask}" below.`;
  });
}

$("cancelAI").onclick = () => { $("cancelAI").disabled = true; aiStop?.abort(); };
$("undo").onclick = () => {
  if (before?.startup === current) {
    for (const [id, text] of Object.entries(before.drafts)) $(id).value = text;
    update();
    save();
  }
  before = null;
  showAI("Put back what you had.");
};
$("model").onchange = () => { localStorage.setItem(AI_CHOICE, $("model").value); showAI(); };
$("aiLink").onclick = async () => {
  if (aiKey()) { unlinkAI(); return showAI("AI account unlinked."); }
  await push();
  linkAI();
};
document.addEventListener("click", (e) => {
  const ask = e.target.closest?.("[data-ask]")?.dataset.ask;
  if (!ask || !aiKey() || ask === WEB_ONLY) return;
  e.preventDefault();
  if (busy) return;
  if (!form.checkValidity()) return fixProfile();
  spot = e.target.closest(".widget").querySelector(".spot");
  runAsk(ask);
});

// ---------- Saving ----------
// Signed in: saved to the account. Signed out: kept in this browser only.

const LOCAL = "post-my-startup";
const blank = () => ({ id: null, data: {} });
let user = null, startups = [], current = blank();
let pending = null, timer = 0, queue = Promise.resolve();

const collect = () => {
  const data = { goal: form.elements.goal.value, shown: Boolean(current.data.shown), edited: Boolean(current.data.edited),
    icpEdited: Boolean(current.data.icpEdited), offerEdited: Boolean(current.data.offerEdited) };
  for (const id of [...INFO, ...DRAFTS]) data[id] = $(id).value;
  return data;
};

// ---------- Undo and redo: Cmd+Z / Ctrl+Z, add Shift to redo ----------
// Remembers the last 40 changes, even after a refresh, until the tab is closed.

const HISTORY = "startup-ai-history";
let undone = [], done = [], latest = "", lastBox = "", lastTime = 0;

function remember() {
  const now = JSON.stringify(current.data);
  if (now === latest) return;
  // Quick typing in one box counts as one change. Deleting a lot always counts as its own.
  const box = document.activeElement?.id, time = Date.now();
  if (!done.length || box !== lastBox || time - lastTime > 1000 || latest.length - now.length > 20) done.push(latest);
  if (done.length > 40) done.shift();
  undone = [];
  latest = now;
  lastBox = box;
  lastTime = time;
  keepHistory();
}

function keepHistory() {
  $("stepBack").disabled = !done.length;
  $("stepForward").disabled = !undone.length;
  try { sessionStorage.setItem(HISTORY, JSON.stringify({ id: current.id, latest, done, undone })); } catch {}
}

function startHistory() {
  latest = JSON.stringify(collect());
  done = [];
  undone = [];
  lastBox = "";
  try {
    const old = JSON.parse(sessionStorage.getItem(HISTORY));
    if (old && old.id === current.id && old.latest === latest) ({ done, undone } = old);
  } catch {}
  keepHistory();
}

function step(from, to) {
  if (busy || !from.length) return;
  const goal = from.pop();
  if (goal.startsWith("deleted:")) { // bring back a startup they deleted
    const [back, forward] = [done, undone];
    push();
    show({ id: null, data: JSON.parse(goal.slice(8)) });
    [done, undone] = [back, forward];
  } else {
    to.push(latest);
    current.data = JSON.parse(goal);
    for (const id of [...INFO, ...DRAFTS]) $(id).value = current.data[id] ?? "";
    form.elements.goal.value = current.data.goal;
    }
  update();
  latest = JSON.stringify(collect());
  lastBox = "";
  save();
  keepHistory();
}
$("stepBack").onclick = () => step(done, undone);
$("stepForward").onclick = () => step(undone, done);
document.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "z") return;
  e.preventDefault();
  if (e.shiftKey) step(undone, done); else step(done, undone);
});

function save() {
  current.data = collect();
  remember();
  if (!user) {
    try { localStorage.setItem(LOCAL, JSON.stringify(current.data)); } catch {}
    return;
  }
  if (!current.id && ![...INFO, ...DRAFTS].some((id) => current.data[id].trim())) return;
  if (!startups.includes(current)) startups.unshift(current);
  showList();
  $("status").textContent = "Saving…";
  pending = current;
  clearTimeout(timer);
  timer = setTimeout(push, 600);
}

// Saves run one after another, so a new startup is only created once.
function push() {
  const target = pending;
  clearTimeout(timer);
  pending = null;
  if (!target) return queue;
  return queue = queue.then(async () => {
    try {
      const out = await api(target.id ? "PUT" : "POST", "/api/startups" + (target.id ? "/" + target.id : ""), target.data);
      target.id ??= out.id;
      if (target === current) keepHistory();
      if (!pending) $("status").textContent = "Saved";
    } catch (err) {
      $("status").textContent = err.status === 401 ? "Not saved. Log in again." : "Not saved. " + err.message;
    }
  });
}
addEventListener("pagehide", push);

// ---------- Page ----------

// Answers go straight into sentences, so catch the ones that can't make a good one.
// The browser shows these messages and blocks the button until they're fixed.
function checkAnswers(i) {
  const words = (s) => s.split(/\s+/).filter(Boolean).length;
  let who = "", what = "", why = "";
  if (/^(everyone|everybody|anyone|anybody|people|all|all people)$/i.test(i.who)) who = "That's too wide. Pick one group to start with, like college students.";
  else if (/^(money|business|startups?|apps?|ai)$/i.test(i.who)) who = "Say which people it's for, like college students or new parents.";
  if (i.does && words($("what").value) < 2) what = "Say a bit more, like: matches students with small paid projects.";
  if (i.why && words(i.why) < 4) why = "Write one full sentence, like: I applied to 40 places and heard nothing back. Or leave it blank.";
  $("who").setCustomValidity(who);
  $("what").setCustomValidity(what);
  $("why").setCustomValidity(why);
  $("preview").textContent = i.who && !who && !what
    ? `Your posts will say: ${i.goal === "users" ? "I made" : "I'm making"} ${i.name || "your startup"} for ${i.who}.${i.does && " " + i.does}` : who || what;
}

// ---------- ICP and offer boxes: fixed titles, and a box to type in for each ----------
// They're saved as plain text, one "Title: answer" per line, in the hidden box with the same id.

const ROWS = {
  icp: { "Their problem": "what annoys them most", "Where to find them": "one place they already hang out" },
  offer: { "Price": "how much, or free for now", "Next step": "what they do to start" },
};
// Older versions also had these two. They repeated the form, so they're dropped unless the person changed them.
const oldWhat = () => lowerFirst((current.data.what ?? "").trim().replace(/[.,\s]+$/, "").replace(/^(it\s+)?(helps?\s+)?(them\s+)?(to\s+)?/i, ""));
const RETIRED = {
  "Who: ": (i) => `${i.who} who want to ${oldWhat()}`,
  "What they get: ": (i) => `${i.name}, which helps them ${oldWhat()}`,
};
const rowBoxes = (id) => [...$(id + "Rows").querySelectorAll("textarea")];

function rowsToText(id) {
  const boxes = rowBoxes(id);
  if (boxes.every((box) => !box.value.trim())) return "";
  return Object.entries(ROWS[id]).map(([title, hint], n) => `${title}: ${boxes[n].value.trim() || `[${hint}]`}`).join("\n");
}

// Runs when the text changed some other way: opening a startup, undo, or a new draft.
function textToRows(id) {
  const text = $(id).value;
  if (text === rowsToText(id)) return;
  const titles = Object.keys(ROWS[id]), answers = titles.map(() => ""), extra = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const n = titles.findIndex((title) => line.startsWith(title + ":"));
    const old = Object.keys(RETIRED).find((title) => line.startsWith(title));
    if (old) {
      const answer = line.slice(old.length);
      if (answer !== RETIRED[old](readInfo()) && !/^\[[^\]]*\]$/.test(answer)) extra.push(answer);
    } else if (n < 0) extra.push(line);
    else answers[n] = line.slice(titles[n].length + 1).trim().replace(/^\[[^\]]*\]$/, "");
  }
  // Text from older versions that doesn't match a title is kept in the first box.
  if (extra.length) answers[0] = [answers[0], ...extra].filter(Boolean).join(" ");
  rowBoxes(id).forEach((box, n) => { box.value = answers[n]; });
  $(id).value = rowsToText(id);
}

for (const id of DEFINITIONS) {
  Object.entries(ROWS[id]).forEach(([title, hint], n) => {
    const label = document.createElement("label"), box = document.createElement("textarea");
    label.textContent = title;
    Object.assign(box, { id: `${id}-${n}`, rows: 1, maxLength: 600, placeholder: hint });
    label.htmlFor = box.id;
    box.onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
    box.oninput = () => {
      if (box.value.includes("\n")) box.value = box.value.replace(/\s*\n\s*/g, " ");
      // Posts nobody has touched yet follow along as "Their problem" is typed.
      const was = writePosts(readInfo()), untouched = POSTS.every((post) => $(post).value === was[post]);
      $(id).value = rowsToText(id);
      const now = writePosts(readInfo());
      if (untouched) for (const post of POSTS) $(post).value = now[post];
      current.data[id + "Edited"] = true;
      update();
      save();
    };
    $(id + "Rows").append(label, box);
  });
}

function update() {
  DEFINITIONS.forEach(textToRows);
  const q = (id) => encodeURIComponent($(id).value);
  $("xGo").href = `https://x.com/intent/post?text=${q("x")}`;
  $("linkedinGo").href = `https://www.linkedin.com/feed/?shareActive=true&text=${q("linkedin")}`;
  $("redditGo").href = `https://www.reddit.com/submit?type=TEXT&title=${q("redditTitle")}&text=${q("reddit")}`;
  const info = readInfo();
  checkAnswers(info);
  for (const a of document.querySelectorAll("[data-ask]")) {
    a.href = `https://claude.ai/new?q=${encodeURIComponent(claudePrompt(info, a.dataset.ask))}`;
  }
  const n = xLength($("x").value);
  $("xCount").textContent = n > 280 ? `${n - 280} too long` : `${n}/280`;
  $("xCount").classList.toggle("over", n > 280);
  // Post one thing
  const sites = picked(), m = xLength($("post").value);
  $("postCount").hidden = !sites.includes("x");
  $("postCount").textContent = m > 280 ? `${m - 280} characters too long for X` : `${m}/280 for X`;
  $("postCount").classList.toggle("over", m > 280);
  $("redditOnly").hidden = !sites.includes("reddit");
  $("send").textContent = sites.length ? `Post to ${listSites(sites)}` : "Post";
  showPopupHelp();
}
const listSites = (sites) => sites.map((site) => SITES[site]).join(", ").replace(/, ([^,]*)$/, " and $1");

// Keeps an ICP or offer the person has edited, unless they emptied it.
function fillDefinitions(info) {
  const drafts = writeDefinitions(info);
  for (const id of DEFINITIONS) if (!current.data[id + "Edited"] || !$(id).value.trim()) $(id).value = drafts[id];
}

function show(startup) {
  current = startup;
  for (const id of [...INFO, ...DRAFTS]) $(id).value = startup.data[id] ?? "";
  form.elements.goal.value = startup.data.goal ?? "feedback";
  before = spot = null;
  $("answer").hidden = true;
  $("status").textContent = "";
  // Keeps untouched ICP and offer drafts up to date with the current wording.
  if (startup.data.shown) fillDefinitions(readInfo());
  update();
  showList();
  startHistory();
  showAI();
}

function showList() {
  $("saved").hidden = !user;
  const items = startups.map((s, i) => new Option(s.data.name || "No name", i, false, s === current));
  if (!startups.includes(current)) items.unshift(new Option("New startup", "new", true, true));
  $("pick").replaceChildren(...items);
  $("remove").hidden = !startups.includes(current);
}

$("asks").replaceChildren(...Object.keys(ASKS).map((text) => {
  const a = document.createElement("a");
  a.textContent = a.dataset.ask = text;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}));

// ---------- Profile and Posts tabs ----------
// Both are this page, so switching doesn't reload anything or lose what's being typed.

function showTab() {
  const profile = location.pathname === "/profile";
  $("profile").hidden = $("finish").hidden = !profile;
  $("recoveryRow").hidden = !profile || !user;
  $("info").hidden = !profile;
  for (const id of ["postTools", "aiBar", "toggleAll"]) $(id).hidden = profile;
  $("postsTitle").textContent = profile ? "Your customer and offer" : "Your tools";
  document.title = `${profile ? "Profile" : "My startups"} | Startup AI`;
  for (const a of document.querySelectorAll(".tabs a")) {
    if (a.pathname === location.pathname) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
}
document.addEventListener("click", (e) => {
  const a = e.target.closest?.('a[href="/profile"], a[href="/app"]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  goTo(a.pathname);
});
function goTo(path) {
  if (path === location.pathname) return;
  history.pushState(null, "", path);
  showTab();
  scrollTo(0, 0);
}
// Takes them to Profile and points at what's missing.
function fixProfile() {
  goTo("/profile");
  spot = $("profileSpot");
  showAI("Finish your startup's info first.");
  form.reportValidity();
}
addEventListener("popstate", showTab);
showTab();

// Widgets start open. This browser remembers the ones you fold up.
const WIDGETS = [...document.querySelectorAll(".widget")];
const POST_WIDGETS = WIDGETS.filter((w) => $("postTools").contains(w));
const FOLDED = "startup-ai-folded";
try {
  const folded = JSON.parse(localStorage.getItem(FOLDED)) ?? [];
  for (const w of WIDGETS) w.open = !folded.includes(w.id);
} catch {}
function widgetsChanged() {
  $("toggleAll").textContent = POST_WIDGETS.some((w) => w.open) ? "Fold all" : "Open all";
  try { localStorage.setItem(FOLDED, JSON.stringify(WIDGETS.filter((w) => !w.open).map((w) => w.id))); } catch {}
}
for (const w of WIDGETS) w.ontoggle = widgetsChanged;
$("toggleAll").onclick = () => {
  const open = !POST_WIDGETS.some((w) => w.open);
  for (const w of POST_WIDGETS) w.open = open;
};
widgetsChanged();

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

form.onsubmit = (e) => {
  e.preventDefault();
  const info = readInfo();
  if (!info.name || !info.who) return;
  if (current.data.edited && !confirm("Write new posts? This replaces your edits to the posts. Your ICP and offer stay.")) return;
  const useTemplates = (onlyEmpty = false) => {
    const posts = writePosts(info);
    for (const id of POSTS) if (!onlyEmpty || !$(id).value.trim()) $(id).value = posts[id];
    current.data.edited = false;
    update();
    save();
  };
  countOnce("wrote");
  goTo("/app");
  fillDefinitions(info);
  current.data.shown = true;
  if (!aiKey()) {
    useTemplates();
    spot = $("openSpot");
    showAI("These are basic templates, not written by AI. Link an AI account to have AI write them.");
    return $("openSpot").scrollIntoView({ block: "center" });
  }
  update();
  save();
  // The posts they have now stay until the AI is done. Templates are only used if it fails and the boxes are empty.
  const empty = POSTS.every((id) => !$(id).value.trim());
  spot = $("openSpot");
  withAI("AI is writing your posts. Usually under a minute.", async () => {
    try {
      const message = await fillWithAI(POSTS, `Write these posts for my startup.\n\n${POST_STYLE}`);
      current.data.edited = typedIn.size > 0;
      save();
      if (empty) before = null; // nothing to go back to
      return message;
    } catch (err) {
      if (err.canceled) throw err;
      if (empty) { before = null; useTemplates(true); if (typedIn.size) { current.data.edited = true; save(); } }
      const some = err.ready?.length ? `${err.ready.join(" and ")} finished, but the rest didn't.` : "";
      throw new Error([err.message, some, empty ? "Basic templates fill the gaps for now." : some ? "" : "Your posts haven't changed."].filter(Boolean).join(" "));
    }
  });
};
$("writeHere").onclick = () => { if (form.checkValidity()) form.requestSubmit(); else fixProfile(); };
form.oninput = () => { update(); save(); };
for (const id of SINGLE) $(id).oninput = () => { update(); save(); };
for (const id of POSTS) $(id).oninput = () => { current.data.edited = true; update(); save(); };
// Tab in an empty box fills in the gray example. It's selected, so typing replaces it and Tab moves on.
// The optional boxes are left alone, so nobody posts an example story or link by accident.
for (const id of ["name", "who", "what"]) $(id).onkeydown = (e) => {
  const box = $(id);
  if (e.key !== "Tab" || e.shiftKey || box.value) return;
  e.preventDefault();
  box.value = box.placeholder;
  box.select();
  lastBox = "";
  form.oninput();
};
// Opening a post on a site adds it to the Analytics tab. If that fails, opening still works.
const track = (site) => logPost(tidy("name"), site, $(site === "reddit" ? "redditTitle" : site).value)
  .catch((err) => console.warn("Not added to analytics:", err.message));
for (const site of Object.keys(SITES)) $(site + "Go").onclick = () => {
  if (site === "linkedin") copy($("linkedin").value);
  track(site);
};
whenBack(); // picks up copied links, if they turned that on in Analytics

// ---------- Post one thing: one post, and they pick the sites ----------

const PICKED = "startup-ai-sites";
const siteBoxes = [...document.querySelectorAll("[name=site]")];
try {
  const saved = JSON.parse(localStorage.getItem(PICKED)) ?? ["x"];
  for (const box of siteBoxes) box.checked = saved.includes(box.value);
} catch { siteBoxes[0].checked = true; }
const picked = () => siteBoxes.filter((box) => box.checked).map((box) => box.value);
for (const box of siteBoxes) box.onchange = () => {
  localStorage.setItem(PICKED, JSON.stringify(picked()));
  update();
};

// Sites can't check if pop-ups are blocked, so the steps show until all 3 tabs have opened once in this browser.
const POPUPS = "startup-ai-popups";
function showPopupHelp() {
  const agent = navigator.userAgent;
  const steps = /Firefox/.test(agent) ? "Click the button, then Options (or Preferences) in the bar that appears, and allow pop-ups for this site."
    : /Chrome|Chromium|Edg/.test(agent) ? "Click the icon just left of the web address, then Site settings, and set Pop-ups and redirects to Allow."
    : /Safari/.test(agent) ? "In the menu bar, go to Safari, Settings, Websites, Pop-up Windows, and set this site to Allow."
    : "Open your browser's settings for this site and allow pop-ups.";
  $("popups").textContent = $("popupsOne").textContent = `Before you click: allow pop-ups, or your browser may only open one of the tabs. ${steps}`;
  $("popups").hidden = localStorage.getItem(POPUPS) === "allowed";
  $("popupsOne").hidden = $("popups").hidden || picked().length < 2;
}

$("openAll").onclick = () => {
  const sites = Object.keys(SITES).filter((site) => $(site).value.trim() || (site === "reddit" && $("redditTitle").value.trim()));
  spot = $("openSpot");
  if (!sites.length) return showAI("Write a post first.");
  if (sites.includes("linkedin")) copy($("linkedin").value);
  // Browsers often allow only one new tab per click until the person allows pop-ups for this site.
  const blocked = sites.filter((site) => {
    const tab = window.open("", "_blank");
    if (!tab) return true;
    tab.opener = null;
    tab.location.href = $(site + "Go").href;
    track(site);
  });
  if (blocked.length) localStorage.removeItem(POPUPS); else if (sites.length === 3) localStorage.setItem(POPUPS, "allowed");
  showPopupHelp();
  showAI(blocked.length
    ? `Your browser blocked ${blocked.length} of the ${sites.length} tabs. Follow the steps above, then click again.`
    : `Opened ${sites.map((site) => SITES[site]).join(", ")} and added to Analytics.${sites.includes("linkedin") ? " Your LinkedIn post is copied too, in case that one opens empty." : ""}`);
};
// Opens each picked site with the post filled in, and adds it to the Analytics tab.
$("send").onclick = () => {
  const sites = picked(), text = $("post").value.trim(), q = encodeURIComponent;
  spot = $("w-one").querySelector(".spot");
  if (!text) { showAI("Write your post first."); return $("post").focus(); }
  if (!sites.length) return showAI("Pick a site first.");
  // Reddit needs a title. Without one, the first line is the title and the rest is the post.
  const [first, ...rest] = text.split("\n"), typed = $("postTitle").value.trim();
  const title = typed || first.trim().slice(0, 300), body = typed ? text : rest.join("\n").trim() || (first.trim().length > 300 ? text : "");
  const links = {
    x: `https://x.com/intent/post?text=${q(text)}`,
    linkedin: `https://www.linkedin.com/feed/?shareActive=true&text=${q(text)}`,
    reddit: `https://www.reddit.com/submit?type=TEXT&title=${q(title)}&text=${q(body)}`,
  };
  copy(text);
  const blocked = sites.filter((site) => {
    const tab = window.open("", "_blank");
    if (!tab) return true;
    tab.opener = null;
    tab.location.href = links[site];
    // If adding it to Analytics fails, opening still works.
    logPost(tidy("name"), site, site === "reddit" ? title : text).catch((err) => console.warn("Not added to analytics:", err.message));
  });
  if (blocked.length) localStorage.removeItem(POPUPS); else if (sites.length > 1) localStorage.setItem(POPUPS, "allowed");
  showPopupHelp();
  showAI(blocked.length
    ? `Your browser blocked ${listSites(blocked)}. ${sites.length > 1 ? "Follow the steps above" : "Allow pop-ups for this site"}, then click again.`
    : `Opened ${listSites(sites)} and added to Analytics. Press post there. Your post is copied too, in case a site opens empty.`);
};
$("copyPost").onclick = async () => {
  $("copyPost").textContent = (await copy($("post").value)) ? "Copied" : "Select the text and copy it";
  setTimeout(() => { $("copyPost").textContent = "Copy"; }, 2000);
};

document.querySelectorAll("[data-copy]").forEach((button) => {
  button.onclick = async () => {
    const id = button.dataset.copy;
    const text = id === "reddit" ? `${$("redditTitle").value}\n\n${$("reddit").value}` : $(id).value;
    button.textContent = (await copy(text)) ? "Copied" : "Select the text and copy it";
    setTimeout(() => { button.textContent = "Copy"; }, 2000);
  };
});

$("pick").onchange = () => { push(); if ($("pick").value !== "new") show(startups[$("pick").value]); };
$("new").onclick = () => {
  push();
  show(blank());
  goTo("/profile"); // the name box is there
  $("name").focus();
};
$("remove").onclick = async () => {
  if (!confirm(`Delete ${current.data.name || "this startup"} and its posts? You can undo this until you close the tab.`)) return;
  const target = current;
  await push();
  try { if (target.id) await api("DELETE", "/api/startups/" + target.id); }
  catch (err) { $("status").textContent = "Not deleted. " + err.message; return; }
  startups = startups.filter((s) => s !== target);
  show(startups[0] ?? blank());
  done.push("deleted:" + JSON.stringify(target.data));
  keepHistory();
  $("status").textContent = "Deleted. Press Cmd+Z or Ctrl+Z to bring it back.";
};
$("deleteAccount").onclick = async () => {
  if (!confirm("Delete your account and everything saved in it? This can't be undone.")) return;
  pending = null;
  clearTimeout(timer);
  try { await queue; await api("DELETE", "/api/account"); location.href = "/"; }
  catch (err) { $("status").textContent = "Account not deleted. " + err.message; }
};

session.then((me) => {
  let local = null;
  try { local = JSON.parse(localStorage.getItem(LOCAL)); } catch {}
  // The last version kept a half-written post separately.
  const own = localStorage.getItem("startup-ai-own-post");
  if (own?.trim() && !me.user) local = { ...local, post: own };
  if (!me.user) localStorage.removeItem("startup-ai-own-post");
  user = me.user;
  startups = me.startups;
  $("signedOut").hidden = Boolean(user);
  $("deleteAccount").hidden = !user;
  $("recoveryRow").hidden = location.pathname !== "/profile" || !user;
  if (user && local && [...INFO, ...DRAFTS].some((id) => local[id]?.trim())) {
    // They wrote something before signing in: move it into the account.
    show({ id: null, data: local });
    save();
    push().then(() => { if (current.id) localStorage.removeItem(LOCAL); });
  } else show(user ? startups[0] ?? blank() : { id: null, data: local ?? {} });
  $("tool").hidden = false;
  finishLinkingAI().then((linked) => {
    if (linked) showAI("AI linked. Click Write my posts and AI will write them.");
  }).catch((err) => showAI(err.message));
}).catch(() => { $("loadError").hidden = false; });
