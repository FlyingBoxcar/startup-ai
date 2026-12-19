# Setup notes

For running or changing the app. What it does is in the [README](../README.md).

## Run it

    git clone https://github.com/FlyingBoxcar/startup-ai.git
    cd startup-ai
    npm start

Open http://localhost:4321. Press Ctrl+C in Terminal to stop. Needs Node 24 or newer and nothing else.

## Files

- `public/index.html`: main page
- `public/app.html`, `public/app.js`: the Posts and Profile tabs (Profile has the startup info, ICP and offer). Post wording is in `writePosts`.
- `public/analytics.html`, `public/analytics.js`, `public/posts.js`: the Analytics tab. People type in their own numbers. `public/embeds.js` adds the optional VS Code, Gumroad and iframe panels, and `public/widgets.js` makes the sections draggable.
- `public/account.html`, `public/account.js`: log in, sign up and password reset
- `public/privacy.html`: what the app saves. Keep it true when the app changes.
- `public/stats.html`, `public/stats.js`: private totals at `/stats`, for the account in `OWNER_EMAIL`. Add `?ref=name` to a link you share to see visits from it.
- `server.js`: accounts and saving
- `data.db`: everyone's accounts and startups. Never share or upload it. Passwords are stored hashed.
- `backups/`: a copy of `data.db` from each of the last 7 days the app ran

## Linking an AI account

`public/ai.js` links each person's own OpenRouter account, with free AI models by default and Claude as a paid choice. Their key stays in their browser. Change `MODELS` there to use different ones. Online, linking needs https.

## Bringing back a backup

Stop the app. Move `data.db`, `data.db-wal` and `data.db-shm` somewhere safe, copy the backup you want to `data.db`, then start the app.

## Putting it online

1. Pick a host that runs Node 24 and has a disk that's kept between restarts. Without one, every account is wiped on each update.
2. Set everything in `.env.example` in the host's settings, with `DB_FILE` on the kept disk.
3. Start it with `npm start`.
4. Check sign up, log in, password reset and linking an AI account on the real address.

The daily backups sit on the same disk as the database. Turn on the host's own disk backups too, or download a copy now and then.

Run one copy of the app at a time: the database is a file, and the limits on password tries are kept in memory.

Not done: checking that a new account's email really belongs to that person. 

## Forgotten passwords

People can make a recovery code at `/recovery`, linked at the top until they have one. `/recover` uses it. Only its hash is saved. Reset links by email are built too, but stay off until `RESEND_API_KEY` and `MAIL_FROM` are set, which needs a domain. If you turn them on, say so in `public/privacy.html`.

## Where it's online

Railway project `startup-ai`, service `web`, disk mounted at `/data`. Test address: https://getstartupai.up.railway.app

Changes on this computer don't go online by themselves. To send them, run this in this folder:

    railway up --service web

Settings are under Variables in Railway. `.railwayignore` keeps the database, backups and `.env` out of uploads.
