const get = (id) => document.getElementById(id);
const MODES = {
  "/signup": { name: "Sign up", title: "Create your account", intro: "Free. Saves your startups and posts.", button: "Create account", fields: ["email", "password"] },
  "/login": { name: "Log in", title: "Log in", intro: "Get back to your startups and posts.", button: "Log in", fields: ["email", "password"] },
  "/recover": { name: "Forgot password", title: "Forgot your password?", intro: "Use the recovery code you saved from your account. This logs you out on your other devices.", button: "Save new password", fields: ["email", "code", "password"], label: "New password" },
  "/recovery": { name: "Recovery code", title: "Get a recovery code", intro: "Optional. It gets you back in if you forget your password. A new code cancels your old one.", button: "Show my code", fields: ["password"], label: "Your password" },
  // By email, only when the site is set up to send it.
  "/forgot": { name: "Forgot password", title: "Forgot your password?", intro: "Enter your email and we'll send you a link to pick a new one.", button: "Send link", fields: ["email"] },
  "/reset": { name: "New password", title: "Pick a new password", intro: "This logs you out on your other devices.", button: "Save password", fields: ["password"], label: "New password" },
};
const path = location.pathname, mode = MODES[path];
const choosing = ["/signup", "/recover", "/reset"].includes(path); // they're picking a new password

document.title = `${mode.name} | Startup AI`;
get("title").textContent = mode.title;
get("intro").textContent = mode.intro;
get("submit").textContent = mode.button;
for (const field of ["email", "code", "password"]) get(field + "Row").hidden = get(field).disabled = !mode.fields.includes(field);
get("passwordLabel").textContent = mode.label ?? "Password";
get("hint").hidden = !choosing;
get("password").autocomplete = choosing ? "new-password" : "current-password";
if (choosing) get("password").minLength = 8;
get("privacyNote").hidden = path !== "/signup";
get("forgotRow").hidden = path !== "/login";
const [text, link, href] = { "/signup": ["Already have an account?", "Log in", "/login"], "/login": ["New here?", "Create an account", "/signup"],
  "/recovery": ["", "Back to my startups", "/app"], "/reset": ["", "Send me a new link", "/forgot"] }[path] ?? ["", "Back to log in", "/login"];
get("switchText").textContent = text;
get("switchLink").textContent = link;
get("switchLink").href = href;

// Shown once. The server only keeps a scrambled copy.
function showCode(code) {
  get("account").hidden = get("switchText").parentElement.hidden = true;
  get("saveCode").hidden = false;
  get("codeText").textContent = code;
  document.title = "Save your recovery code | Startup AI";
  get("saveTitle").focus();
  get("copyCode").onclick = async () => {
    try { await navigator.clipboard.writeText(code); get("copyCode").textContent = "Copied"; } catch { get("copyCode").textContent = "Select it and copy"; }
  };
  get("downloadCode").onclick = () => {
    const file = document.createElement("a");
    file.href = URL.createObjectURL(new Blob([`Startup AI recovery code\n\n${code}\n\nUse it at ${location.origin}/recover if you forget your password.\n`], { type: "text/plain" }));
    file.download = "startup-ai-recovery-code.txt";
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 10000);
  };
  get("saved").onchange = () => { get("goOn").disabled = !get("saved").checked; };
  get("goOn").onclick = () => location.replace("/app");
}

let working = false;
get("account").onsubmit = async (e) => {
  e.preventDefault();
  get("error").hidden = get("done").hidden = true;
  get("submit").disabled = working = true;
  try {
    const { code } = await api("POST", "/api" + path, { email: get("email").value, password: get("password").value, code: get("code").value, token: location.hash.slice(1) });
    if (code) return showCode(code);
    if (path !== "/forgot") return location.replace("/app");
    get("done").textContent = "If that email has an account, a link is on its way. Check your spam folder too.";
    get("done").hidden = false;
  } catch (err) {
    get("error").textContent = err.message;
    get("error").hidden = false;
  }
  get("submit").disabled = working = false;
};
session.then((me) => {
  if (working) return; // they signed up before this finished loading
  if (path === "/recovery") { if (!me.user) location.replace("/login"); } else if (me.user && path !== "/reset") location.replace("/app");
  if (path === "/recover" && me.mail) {
    get("switchText").textContent = "Lost your code?";
    get("switchLink").textContent = "Email me a link";
    get("switchLink").href = "/forgot";
  }
}).catch(() => {});
