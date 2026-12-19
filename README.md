# Startup AI

**Get your startup in front of the right people.** Tell it what you're building, and it gives you posts for X, LinkedIn and Reddit, ready to send.

### [Try it free](https://web-production-4a84affe.up.railway.app/?ref=github)

No account needed.

![The Posts tab with a post each for X, LinkedIn and Reddit](docs/screenshot.png)

## How it works

1. **Describe your startup.** What it's called, who it's for and what it does.
2. **Define your customer and your offer.** It starts both for you, and you fill in the gaps.
3. **Get a post for each site.** Start from simple templates, or link an AI account and have AI write them.
4. **Open the sites with your post filled in.** Open all three at once, or pick one. You press post yourself.
5. **See what works.** Add your views, likes and replies to compare the three sites.

You can also ask Claude to poke holes in your idea, find your competitors, or help you get your first 10 users.

## Run it from the command line

You need [Git](https://git-scm.com/downloads) and [Node 24 or newer](https://nodejs.org). Paste this into your terminal:

```sh
git clone https://github.com/FlyingBoxcar/startup-ai.git
cd startup-ai
npm start
```

Then open http://localhost:4321. Your data stays on your computer, in a file called `data.db`.

| To do this | Run this in the `startup-ai` folder |
|---|---|
| Start it | `npm start` |
| Stop it | Press `Ctrl+C` |
| Get the newest version | `git pull`, then `npm start` |
| Use another port (Mac and Linux) | `PORT=5000 npm start` |

## Who it's for

People building something on their own who'd rather work on it than stare at an empty post box.

## Common questions

**Does it post for me?** No. It opens each site with your post ready, and nothing goes out until you press post.

**Do I have to give it my passwords?** No. It never asks for your X, LinkedIn or Reddit login.

**Do I need to pay for AI?** No. The templates work without AI, and you can link an OpenRouter account to use free AI models. Claude is there as a paid choice, billed to your own account.

**What do you save?** Without an account, your work stays in your browser. The [privacy page](https://web-production-4a84affe.up.railway.app/privacy) covers the rest.

## Tell me what's broken

It's new, so honest feedback helps a lot. [Open an issue](https://github.com/FlyingBoxcar/startup-ai/issues) and say where you got stuck or what's missing. Please don't put private info in there, because anyone can read it.

## For developers

Plain JavaScript on Node 24 with SQLite, and nothing to install. See the [setup notes](docs/SETUP.md).
