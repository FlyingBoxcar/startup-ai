const get = (id) => document.getElementById(id);
const MODES = {
  "/signup": { name: "Sign up", title: "Create your account", intro: "Free. Saves your startups and posts.", button: "Create account", send: "/api/signup" },
  "/login": { name: "Log in", title: "Log in", intro: "Get back to your startups and posts.", button: "Log in", send: "/api/login" },
  "/forgot": { name: "Forgot password", title: "Forgot your password?", intro: "Enter your email and we'll send you a link to pick a new one.", button: "Send link", send: "/api/forgot" },
  "/reset": { name: "New password", title: "Pick a new password", intro: "This logs you out on your other devices.", button: "Save password", send: "/api/reset" },
};
const path = location.pathname, mode = MODES[path];
const signup = path === "/signup", forgot = path === "/forgot", reset = path === "/reset";

document.title = `${mode.name} | Startup AI`;
get("title").textContent = mode.title;
get("intro").textContent = mode.intro;
get("submit").textContent = mode.button;
get("emailRow").hidden = get("email").disabled = reset;
get("passwordRow").hidden = get("password").disabled = forgot;
if (reset) get("passwordLabel").textContent = "New password";
get("hint").hidden = !signup && !reset;
get("password").autocomplete = signup || reset ? "new-password" : "current-password";
if (signup || reset) get("password").minLength = 8;
get("privacyNote").hidden = !signup;
get("forgotRow").hidden = path !== "/login";
get("switchText").textContent = signup ? "Already have an account?" : path === "/login" ? "New here?" : "";
get("switchLink").textContent = signup ? "Log in" : path === "/login" ? "Create an account" : reset ? "Send me a new link" : "Back to log in";
get("switchLink").href = path === "/login" ? "/signup" : reset ? "/forgot" : "/login";

get("account").onsubmit = async (e) => {
  e.preventDefault();
  get("error").hidden = get("done").hidden = true;
  get("submit").disabled = true;
  try {
    await api("POST", mode.send, { email: get("email").value, password: get("password").value, token: location.hash.slice(1) });
    if (!forgot) return location.replace("/app");
    get("done").textContent = "If that email has an account, a link is on its way. Check your spam folder too.";
    get("done").hidden = false;
  } catch (err) {
    get("error").textContent = err.message;
    get("error").hidden = false;
  }
  get("submit").disabled = false;
};
if (!reset) session.then((me) => { if (me.user) location.replace("/app"); }).catch(() => {});
