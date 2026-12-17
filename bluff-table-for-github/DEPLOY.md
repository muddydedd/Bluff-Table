# Putting Bluff Table online

Bluff Table is **not** a static site. The page is only half of it: rooms, hands, turn timers,
revolvers and quick match all live in a Node process. That means:

| Where | Can it host the game? |
| --- | --- |
| **GitHub repository** | Yes — stores the code and the `Dockerfile`. |
| **GitHub Pages** | No. Static files only: the page loads, but Socket.IO has nothing to connect to, so nobody can open a room or be dealt in. Use it only if you want a landing page that is not the game. |
| **GitHub Codespaces** | Good for a quick shareable preview. Forward port 3000 and make it **Public**; the URL lasts while the codespace is running. Not a permanent home. |
| **A container host connected to your GitHub repo** (Render, Railway, Fly.io, a VPS…) | The real answer. Each push rebuilds the `Dockerfile` and restarts the single instance. |

## 1. Get the code onto GitHub

Install Git for Windows (or use GitHub Desktop / the web uploader), then from this folder:

```bash
git init -b main
git add .
git commit -m "Bluff Table"
gh repo create bluff-table --public --source=. --push
# or: git remote add origin https://github.com/<you>/bluff-table.git && git push -u origin main
```

`node_modules/` is ignored — the host installs production dependencies itself. `artifacts/` (the
screenshots used in the README) can be committed; they are small.

Every push runs the workflow in `.github/workflows/ci.yml`: the 61 tests on Node 20 and 22, then a
`docker build`.

## 2. Point a container host at the repo

Whatever host you choose, the settings are the same:

- **Build:** the `Dockerfile` in the repo root (or `docker compose up -d --build` on a VPS).
- **Port:** the host's `PORT` environment variable; the container listens on `0.0.0.0:$PORT`.
- **Health check path:** `/healthz` (returns `{"ok":true,"rooms":N,"waiting":N}`).
- **Instances:** exactly **1**. No replicas, no autoscaling — rooms live in memory and a second
  instance would split players across two different games.
- **Plan:** always-on. Free tiers that sleep when idle disconnect players and lose open rooms.
- **HTTPS:** on, with WebSocket upgrades forwarded for `/socket.io/`. Most container hosts do this
  automatically for a web service.
- **Environment (optional):** `BLUFF_TURN_MS=30000`, `BLUFF_REVEAL_MS=20000`,
  `BLUFF_QUICK_FILL_MS=12000`.

A restart or redeploy wipes open tables; a rematch starts clean.

## 3. Check it after the first deploy

1. Open the public HTTPS URL on a phone and on a computer — the bar loads and the curtain lifts.
2. Click **Find me a table** alone: after the fill window bots fill the empty chairs and you are
   dealt in. Click **Leave** to clear that seat.
3. Open a second browser or phone in a private window, pick a different name, and use **Open a
   room** (copy the 4-letter code) → **Join a room** with the code. When the friend joins, the host
   deals. Refresh one tab mid-game: it should resume the same seat and hand.
4. Run one round to the end: call **LIAR!** after someone plays, watch the verdict screen and the
   chamber count, and make sure out players can still watch from above the table.
5. Browser DevTools → Network → WS should show an upgrade on `/socket.io/`. If players land in
   separate tables or disconnect on every turn, the proxy is not forwarding WebSockets.

The two things not checked in the dev environment were the real `docker build` (no Docker daemon
there) and touch/audio on a physical phone; step 5 and the phone check in step 1 cover them.
