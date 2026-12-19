// Links the person's own AI account through OpenRouter, so they pay for what they use.
// Their key stays in this browser. It is never sent to our server.
// How linking works: https://openrouter.ai/docs/guides/overview/auth/oauth

// Which AI answers. If the first one is busy, OpenRouter tries the next.
// Free models change often. Current list: https://openrouter.ai/models?q=free
const MODELS = {
  free: ["~z-ai/glm-latest:free", "openrouter/free"],
  claude: ["anthropic/claude-haiku-5.5"],
};
// Used for a second try when the first answer is empty, cut off or broken.
const BACKUP = { free: ["google/gemma-4-31b-it:free", "openrouter/free"], claude: MODELS.claude };
// Name of the AI that gave the last answer, like "GLM 5.3" from "z-ai/glm-5.3-20261001:free".
let answeredBy = "";
const aiName = (id) => String(id ?? "").split("/").pop().replace(/:.*$/, "").replace(/-\d{6,8}$/, "")
  .replace(/-/g, " ").replace(/\b(glm|gpt)\b/gi, (w) => w.toUpperCase()).replace(/^[a-z]/, (c) => c.toUpperCase()) || "AI";
const AI_CHOICE = "startup-ai-model";
const aiChoice = () => (localStorage.getItem(AI_CHOICE) === "claude" ? "claude" : "free");
const AI_KEY = "startup-ai-key";
const aiKey = () => localStorage.getItem(AI_KEY);
const unlinkAI = () => localStorage.removeItem(AI_KEY);

const base64url = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomText = () => base64url(crypto.getRandomValues(new Uint8Array(32)));

// Step 1: send them to OpenRouter to sign in and approve.
async function linkAI() {
  const verifier = randomText(), state = randomText();
  sessionStorage.setItem("ai-link", JSON.stringify({ verifier, state }));
  const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  location.href = "https://openrouter.ai/auth?" + new URLSearchParams({
    callback_url: location.origin + "/app",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    key_label: "Startup AI",
    limit: "5", // suggested spending limit in dollars, which they can change
    expiration: "90-days",
  });
}

// Step 2: they come back with a one-time code, which we swap for their key.
async function finishLinkingAI() {
  const query = new URLSearchParams(location.search), code = query.get("code");
  const saved = JSON.parse(sessionStorage.getItem("ai-link") ?? "null");
  if (!code) return false;
  history.replaceState(null, "", location.pathname);
  sessionStorage.removeItem("ai-link");
  if (!saved || query.get("state") !== saved.state) throw new Error("Linking didn't finish. Try again.");
  const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: "S256" }),
  }).catch(() => null);
  const out = await res?.json().catch(() => null);
  if (!res?.ok || !out?.key) throw new Error("Linking didn't finish. Try again in a minute.");
  localStorage.setItem(AI_KEY, out.key);
  return true;
}

// Reads an answer that arrives piece by piece. Calls onField(name, text) as soon as each field is complete.
async function readStream(res, names, onField) {
  const out = { model: "", choices: [{ message: { content: "", reasoning: "" } }] }, sent = new Set(), reader = res.body.getReader(), decoder = new TextDecoder();
  let waiting = "";
  const take = (line) => {
    if (!line.startsWith("data:")) return; // other lines only keep the connection open
    let part;
    try { part = JSON.parse(line.slice(5)); } catch { return; }
    if (part.model) out.model = part.model;
    out.error ??= part.error ?? part.choices?.[0]?.error;
    const message = out.choices[0].message;
    message.content += part.choices?.[0]?.delta?.content ?? "";
    message.reasoning += part.choices?.[0]?.delta?.reasoning ?? "";
    for (const name of names) {
      if (sent.has(name)) continue;
      const found = message.content.match(new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\[^])*")`));
      if (!found) continue;
      let text;
      try { text = JSON.parse(found[1]); } catch { continue; }
      sent.add(name);
      if (text.trim()) onField(name, text.trim());
    }
  };
  for (;;) {
    const { done, value } = await reader.read();
    waiting += done ? "\n" : decoder.decode(value, { stream: true });
    const lines = waiting.split("\n");
    waiting = lines.pop();
    lines.forEach((line) => take(line.trim()));
    if (done) return out;
  }
}

let aiStop = null; // the running job's AbortController. Aborting it stops the AI request.
const ifStopped = () => { if (aiStop?.signal.aborted) throw Object.assign(new Error("Canceled."), { canceled: true }); };
const again = (message) => Object.assign(new Error(message), { again: true }); // worth a second try

// Asks for an object with these text fields, and returns it.
async function askAI(prompt, fields, { seconds = 90, onField, onRetry } = {}) {
  try { return await askOnce(prompt, fields, seconds, onField, false); } catch (err) {
    if (!err.again) throw err;
    console.warn("First AI try failed:", err.message);
    onRetry?.();
    return askOnce(prompt, fields, Math.min(seconds, 60), onField, true);
  }
}

// The second try uses another AI and asks for the format in plain words, since some AIs return nothing with a strict format.
async function askOnce(prompt, fields, seconds, onField, second) {
  ifStopped();
  const slow = "The AI took too long. Try again" + (aiChoice() === "free" ? ", or pick Claude, which is usually faster." : ".");
  let res;
  try {
    res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.any([AbortSignal.timeout(seconds * 1000), ...(aiStop ? [aiStop.signal] : [])]),
      headers: { Authorization: "Bearer " + aiKey(), "Content-Type": "application/json" },
      body: JSON.stringify({
        models: (second ? BACKUP : MODELS)[aiChoice()],
        stream: Boolean(onField),
        max_tokens: 16000,
        reasoning: { effort: "low" }, // less hidden thinking: faster, and leaves room for the answer
        messages: [{ role: "user", content: !second ? prompt : prompt + "\n\nReply with only a JSON object, nothing before or after it. It needs these keys, all text:\n" +
          Object.entries(fields).map(([k, description]) => `"${k}": ${description}`).join("\n") }],
        response_format: second ? undefined : { type: "json_schema", json_schema: { name: "answer", strict: true, schema: {
          type: "object",
          properties: Object.fromEntries(Object.entries(fields).map(([k, description]) => [k, { type: "string", description }])),
          required: Object.keys(fields),
          additionalProperties: false,
        } } },
      }),
    });
  } catch (err) {
    ifStopped();
    if (err.name === "TimeoutError") throw again(slow);
    throw new Error("Couldn't reach the AI. Check your internet and try again.");
  }
  let out;
  try {
    out = res.ok && onField && res.headers.get("content-type")?.includes("event-stream")
      ? await readStream(res, Object.keys(fields), onField) : await res.json();
  } catch (err) {
    ifStopped();
    if (err.name === "TimeoutError") throw again(slow);
    if (res.ok) throw again("The AI's answer got cut off. Try again.");
  }
  const problem = out?.error ?? out?.choices?.[0]?.error;
  if (res.status === 401) {
    unlinkAI();
    throw new Error("Your AI link expired or was removed. Link it again.");
  }
  if (res.status === 402) throw new Error("Your AI account is out of credit. Add some, or pick GLM (free).");
  if (res.status === 404 && aiChoice() === "free") {
    throw new Error("No free AI is available to your account. Allow free models in your AI account's privacy settings, or pick Claude.");
  }
  if (res.status === 403) throw new Error("Your AI account blocked this. It may have hit its spending limit.");
  if (res.status === 429) throw new Error(aiChoice() === "free"
    ? "The free AI is busy or you've hit its limit. Wait a minute, try tomorrow, or pick Claude." : "Too many requests right now. Wait a minute and try again.");
  if (!res.ok || problem) {
    console.error("AI problem:", res.status, problem);
    throw again(`The AI had a problem. Try again. (${String(problem?.message ?? "error " + res.status).slice(0, 160)})`);
  }
  const names = Object.keys(fields), message = out?.choices?.[0]?.message;
  let text = (message?.content ?? "").trim();
  // Some AIs put the whole answer in their thinking by mistake.
  if (!text && names.every((name) => message?.reasoning?.includes(`"${name}"`))) text = message.reasoning.slice(message.reasoning.lastIndexOf("{")).trim();
  if (!text) throw again("The AI sent back an empty answer" + (second ? " twice. Wait a minute and try again" + (aiChoice() === "free" ? ", or pick Claude." : ".") : "."));
  let answer;
  try { answer = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)); } catch {}
  // Some free AIs ignore the format. With a single box to fill, the plain text is the answer.
  if (!answer && names.length === 1 && !text.startsWith("{")) answer = { [names[0]]: text };
  if (!answer || !Object.keys(fields).every((k) => typeof answer[k] === "string" && answer[k].trim())) {
    throw again("The AI didn't finish its answer. Try again.");
  }
  answeredBy = aiName(out.model);
  return answer;
}
