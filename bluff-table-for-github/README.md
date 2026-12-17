# Bluff Table

A 2-to-4-player bluffing card game set in a smoky back-room bar, following the Liar's Bar ruleset:
one King, one Queen and one Ace in the Table deck; six Kings, six Queens, six Aces and two Jokers in
the Liar deck; and a six-chamber revolver for every player with one live round and five blanks.
Built with Node.js, Socket.IO and Three.js; every model, texture, poster, bottle and font glyph is
generated in code or bundled with the app, so there are no external asset downloads at runtime.

![Bluff Table — a full round in progress](artifacts/03-your-turn.png)

More prototype shots are in [`artifacts/`](artifacts) (landing, lobby, card selection, reveal,
environment plate, mobile, verdict screens).

## Run it

Requires Node.js 20 or newer.

```bash
npm install
npm start            # http://localhost:3000
```

- `PORT` / `HOST` — where to listen (defaults `3000` / `0.0.0.0`).
- `BLUFF_TURN_MS` — turn timer, default `30000`.
- `BLUFF_REVEAL_MS` — total pause after any LIAR result (banner / verdict screen) before the next deal, default `20000`.
- `BLUFF_QUICK_FILL_MS` — how long quick match waits for more humans before bots fill empty chairs, default `12000`.
- `PUBLIC_URL` — optional fixed public origin for the canonical / social / sitemap tags; blank means
  "use the host the visitor asked for".
- `npm run dev` — same, restarting on file changes.
- `npm test` — engine unit tests, bot simulations, Socket.IO integration tests, and quick-match
  queue tests.

### Publishing it on a hosting server (Docker)

The app is a single Node process serving the page, 3D assets and Socket.IO on one port (`PORT`,
binding `0.0.0.0`). The repo ships a `Dockerfile`, `.dockerignore` and `compose.yaml`, so any
container host works.

```bash
docker build -t bluff-table .
docker run -d --name bluff-table -p 3000:3000 --restart unless-stopped bluff-table
# or: docker compose up -d --build
```

or, without Docker, on any machine with Node 20+:

```bash
npm ci --omit=dev
PORT=3000 npm start
```

What the host has to provide:

- **A public HTTPS address in front of port 3000.** Any reverse proxy (nginx, Caddy, Traefik or the
  host's built-in proxy) must forward WebSocket upgrades for `/socket.io/` — Socket.IO falls back to
  long-polling but the game is smoother on WebSockets. Browsers upgrade to `wss://` automatically.
- **Exactly one instance — no replicas, no autoscaling.** Rooms, hands, tokens and revolvers live in
  the process's memory. A restart or redeploy drops every open table. That is fine for a
  friends-and-strangers game; just don't scale it horizontally.
- **A long-running process.** Free tiers that sleep after inactivity will disconnect players and
  lose rooms, so pick an always-on plan or keep the service warm with the health check.
- **A health check on `GET /healthz`** (returns `{"ok":true,"rooms":N,"waiting":N}`). The Docker
  image already declares one.
- **Graceful stop.** `SIGTERM`/`SIGINT` closes the listening socket and open connections within a
  few seconds, so container restarts don't hang.
- **Optional tuning** via environment: `BLUFF_TURN_MS` (default 30000), `BLUFF_REVEAL_MS`
  (20000), `BLUFF_QUICK_FILL_MS` (12000), `HOST` (0.0.0.0), `PORT` (3000).

The image runs as the unprivileged `node` user, installs only production dependencies, and copies
only `server.js`, `game.js`, `bots.js`, `public/` and `node_modules`. Nothing in the code depends on
localhost or on a particular host, and there is no database, account system or external service to
configure.

### Search engines, social previews and getting found

The page ships with everything a crawler reads on arrival:

| File | What it is for |
| --- | --- |
| `public/index.html` `<head>` | Keyword-led title and description, canonical URL, Open Graph + Twitter card tags, JSON-LD structured data (`WebSite`, `Organization`, `VideoGame`/`WebApplication`, `FAQPage`) |
| `public/index.html` `#about` | A real, readable *What is Bluff Table? · How to play · FAQ* panel under the landing card (expandable; the same text as the FAQ structured data) |
| `public/robots.txt` | Lets every crawler in and points to the sitemap |
| `public/sitemap.xml` | The single public URL, with `lastmod` |
| `public/og-image.png` | 1200×630 preview image for Discord, WhatsApp, X, Facebook, Slack, iMessage |
| `public/apple-touch-icon.png`, `public/site.webmanifest` | Home-screen icon, name and theme colour when installed to a phone |

`node tools/seo-assets.mjs http://localhost:3000` regenerates `og-image.png` and the icon from the
running page after a visual redesign.

**The canonical address is never hard-coded to one domain.** `index.html`, `robots.txt` and
`sitemap.xml` ship with `https://bluff-table.onrender.com` as a placeholder, and `server.js` swaps it
for the address each request actually arrived on (honouring `X-Forwarded-Host` / `X-Forwarded-Proto`
from Render's proxy). So the tags are right on any `*.onrender.com` address or custom domain without
editing files. To pin one domain regardless of how it is reached, set `PUBLIC_URL`
(e.g. `PUBLIC_URL=https://play.example.com`).

**The part only you can do after deploying** (editing files is not enough to rank):

1. **Google Search Console** — add `https://bluff-table.onrender.com/` as a URL-prefix property
   (verify with the HTML tag it gives you, pasted into `<head>`), then *Sitemaps → submit*
   `sitemap.xml` and use *URL inspection → Request indexing* for the home page.
2. **Bing Webmaster Tools** — add the same URL (you can import from Search Console), submit
   `sitemap.xml`; Bing also powers DuckDuckGo, Yahoo and Copilot search.
3. **Get a few real links** — share the link on the GitHub repo's *About → Website* field, in the
   README, on Discord servers, Reddit, itch.io as an external-play link, or anywhere people look
   for browser card games. Inbound links and mentions are the strongest ranking signal there is;
   no on-page tweak replaces them.
4. **Be patient** — a brand-new site typically takes days to weeks before it appears for its own
   name and longer for general terms like "bluffing card game". Ranking *first* for a popular
   term is never guaranteed and mostly depends on links, freshness and engagement.

Once it is reachable at a public URL, friends open that URL, pick a name and use *Open a room* /
*Join a room* with the 4-letter code (or `?room=CODE` link), and strangers click *Find me a table*:
up to four waiting humans are dealt in together, and if fewer than four are waiting when the fill
window ends, bots take the empty chairs so nobody waits forever.

### Two ways to play

Open the page and pick a name and one of the eight regulars, then choose:

1. **Play with strangers — “Find me a table” (quick match).** You drop into a shared waiting room
   with everyone else who clicked. As soon as four humans are waiting, they are seated together and
   dealt in. If fewer than four have turned up after a short fill window (12 seconds by default),
   bots take the empty chairs and the game starts anyway — so a quick match never hangs. The waiting
   dialog shows the seats filling, a countdown, and a Cancel button. (Queued players who close the
   tab are removed automatically.)
2. **Play with friends — “Open a room” or “Join a room”.** Opening a room gives you a 4-letter code;
   share it (or the link with `?room=CODE`) with one to three people on phones or computers and they
   enter it under *Join a room*. Private rooms **never** fill with strangers or bots automatically:
   only the host can seat or remove bots in empty chairs. **Two to four players must be seated before
   the host can deal** — two is already a full game.

A quick-match table works exactly like a private one afterwards — the host can reopen it for a
rematch, etc. `BLUFF_QUICK_FILL_MS` changes the quick-match fill window.

## How to play

- **Players and seats.** Two to four players. Seats are shuffled into a random order at the start
  of the match, and a random player takes the first turn of round one. Turn order runs
  counterclockwise around the table (the order you see the seats in the game).
- **The decks.**
  - *Liar deck (20 cards):* 6 Kings, 6 Queens, 6 Aces and 2 Jokers.
  - *Table deck (3 cards):* 1 King, 1 Queen, 1 Ace. Every round it is shuffled and its top card is
    revealed: that rank is the **table type** for the round, and the table type **plus Jokers** are
    the Truths. Everything else is a Lie.
  - *Revolver deck (per player):* 1 Death and 5 Blanks, shuffled face down before the game begins.
- **Each round.** The Table deck is shuffled and the table type revealed; the Liar deck is shuffled
  and every player still in the game is dealt **5 cards**. The round's starter takes the first turn.
- **On your turn (30 seconds)** you either:
  - play **1–3 cards face down** into the central pile, claiming they match the table type, or
  - call **“LIAR!”** on the previous player's play — not on the round's first turn.
- **Empty hands are skipped.** A player with no cards is skipped for the rest of the round. If only
  **one** player still holds cards, they **must** call LIAR on the previous play.
- **A LIAR call flips the previous play.** If **at least one** revealed card is neither the table
  type nor a Joker, the play was a Lie and the **accused** takes the revolver; if every card was
  the table type or a Joker, the play was true and the **caller** takes it.
- **Russian roulette.** The top card of that player's revolver deck is revealed: **Death** and they
  are eliminated (out for the rest of the game); **Blank** and the card is discarded and they
  survive. Chambers are public knowledge — blanks are shown openly — but the order of what is left
  never leaves the server.
- **Next round.** If one player remains, they win. Otherwise the Table and Liar decks are shuffled
  and five fresh cards are dealt to everyone still in. The player **caught lying** starts the next
  round if they are still alive; otherwise the next player in turn order does.
- **Last one standing wins.**
- **Out players spectate.** Being eliminated does not end your night: your view lifts to a camera
  above the table and you keep watching the remaining players — their plays, the reveal cards, the
  turn timer and the table talk — with a **SPECTATING** bar instead of action buttons, until the
  game ends. The winner (and everyone else still seated) sees the final standings screen.

The moment the revolver lands on **you** — whether you were caught lying or called LIAR on a true
play — the whole screen turns into a verdict: **CAUGHT!** or **WRONG GUESS! Better try next time**,
followed by the chamber that came up (DEATH or BLANK) and how many chambers are left in your
revolver. Everyone else sees the reveal banner and watches the same result.

Controls: click/tap cards (or press `1`–`8`) to select, `Enter` to play, `B` for LIAR. Sound is
synthesised with WebAudio and can be muted from the top bar.

## Prototype status

| Area | State |
| --- | --- |
| Rules engine (`game.js`), bots (`bots.js`), authoritative server (`server.js`) | Working; covered by `tests/game.test.js` (40 tests, incl. 72 simulated bot games at 2, 3 and 4 players), `tests/server.test.js` (22 Socket.IO tests over a real port, incl. quick match + private rooms, the 20 s reveal pause, the SEO assets, and canonical URLs following the public address) and `tests/quickmatch.test.js` (3 tests: nine strangers split 4+4 and the odd one out gets bots, a leaver frees a chair, duplicate names are made unique) — 65 total |
| Hosting | `Dockerfile` + `compose.yaml`; `/healthz` probe; graceful `SIGTERM` shutdown. Verified by running the server from a production-deps-only copy (`npm ci --omit=dev`) and playing a private room and a quick match through real browsers against it |
| Two entry modes | Quick match with strangers (shared queue, bots fill empty chairs after the fill window) and private rooms via 4-letter code, 2–4 seats |
| 3D bar, characters, table, cards, hand, reveal animation (`public/js/scene.js`, `characters.js`, `textures.js`, `emblems.js`) | Working, fully procedural, no external art; eliminated players slump in their chairs and empty chairs stay empty in 2–3 player games |
| HUD, landing, lobby, rules modal, emotes, reconnecting, game-over/rematch (`public/js/main.js`, `styles.css`) | Working; verified in headless Edge at 1600×900 and 390×844 |
| Verdict screens for a reveal that costs you: **CAUGHT!** (caught lying) and **WRONG GUESS!** (called LIAR on a true play), each showing the revealed cards, the roulette card (DEATH / BLANK) and **chambers left** | Working; shown for the whole reveal pause, auto-dismissed when the next round is dealt |
| Spectator view for eliminated / AFK / departed players | Working; the camera eases up above the table, action buttons and hand are hidden, a **SPECTATING · ABOVE THE TABLE** bar shows whose turn it is and how many cards are still in play, and the player keeps watching until the game ends |
| Sound | Synthesised cues; no music track (deliberate — no audio assets) |
| Hosting / accounts / matchmaking | Not included; tables live in the server's memory and close when everyone leaves |
| Anti-cheat beyond server-side hands | None needed: other hands, unrevealed plays and revolver order never leave the server |

Prototype screenshots in `artifacts/` were captured by `tools/capture.mjs`, which drives headless
Edge/Chrome over the DevTools protocol through a real four-seat game (`node tools/capture.mjs
http://localhost:3210` while the server is running with `PORT=3210`). The reveal pause was
lengthened to 5.2s for the capture only so the banner could be photographed comfortably.

Two more scripts check the entry modes in real browsers, each with two independent visitor sessions
(separate browser processes, so separate storage): `node tools/quick-e2e.mjs` (two strangers click
*Find me a table* and land at one table) and `node tools/room-e2e.mjs` (host opens a room, seats
bots, a friend joins with the code, host deals). Both are optional developer tools — they need
Edge or Chrome installed and a running server.

`artifacts/10-quick-match.png` shows the waiting dialog for quick match (the screenshot was taken
mid-wait, then cancelled).

`tools/caught-shots.mjs` photographs the two verdict screens deterministically (`node
tools/caught-shots.mjs` hosts its own server, briefly steers bot choices and stacks the human's
remaining chambers so the first reveal catches the human lying and draws a Blank, and the next
proves a human accusation wrong and draws Death): `artifacts/11-caught-bluffing.png`,
`artifacts/12-wrong-guess.png`, `artifacts/13-wrong-guess-mobile.png`. It then keeps going one round
further: with the human out, the next deal is watched through the overhead spectator camera —
`artifacts/14-spectator-above-table.png` and `artifacts/15-spectator-mobile.png`.

## Edge cases (how they're handled)

The pasted ruleset leaves a few practical details open; this is what the engine does. Each is easy
to change if you want it different.

1. **Turn order** — the shuffled seating order, read counterclockwise; every client renders the
   seats in that same order so "next" always means the same chair for everyone.
2. **Quick match** — one shared waiting room. Four waiting humans are dealt in at once; after the
   fill window the server tops the table up to four with bots so a game always starts. Duplicate
   names/avatars in one match are made unique. Queued players who cancel or disconnect are dropped.
   Private rooms never auto-fill.
3. **Table card every round** — the Table deck is reshuffled and its top card drawn fresh each
   round (it can repeat the previous round's rank).
4. **Disconnected mid-game** — the seat is held, the hand stays frozen, and the turn timer still
   runs (so a player who never returns can time out and go AFK). Reconnecting with the saved token
   restores the same seat and hand. During the lobby a dropped player's chair is held for 60 seconds.
5. **Timeouts** — first timeout: the server plays one random card for you, or makes the forced LIAR
   call if that is your only legal move (an automatic call still counts toward your streak). Second
   consecutive timeout: you are marked AFK and eliminated. Any voluntary play or call resets the
   streak.
6. **Leaving mid-game** — you are eliminated at once and the table carries on. If it was your turn,
   the turn passes to the next living player holding cards. If your own face-down play was still on
   the pile, it is swept away so nobody is accused or rewarded for it. Leaving during a reveal does
   not change that reveal's result; the next round simply skips you.
7. **If a round has nobody left holding cards** (only reachable through departures) it is re-dealt.
8. **Emotes** — 😏 😱 😂 🤔, shown as a speech bubble on the sender's nameplate for ~2.5 seconds;
   no text chat or free-form messaging.
9. **Rematch** — only the host can reopen a finished table. It returns to the lobby with everyone
   still seated; the next match reloads every revolver and deals a fresh round one. Empty chairs can
   be refilled.
10. **Table lifetime** — rooms live in server memory and are deleted once no human holds a seat
    (immediately when the last one leaves, or 90 seconds after the last human disconnects from a
    lobby/ended table).

## Project layout

```
game.js               pure rules engine (no I/O): decks, revolver, rounds, plays, LIAR calls, timeouts, views
bots.js               bot decisions using only player-visible information
server.js             Express + Socket.IO: private rooms, quick-match queue, tokens, timers, bots, static files
public/
  index.html          single page; HUD overlays sit above the WebGL canvas
  styles.css          bar theme, responsive + docked mobile layout
  js/main.js          client controller: socket, state rendering, input, timer, verdict screens, audio cues
  js/scene.js         Three.js world: bar, table, up to 3 opponent chairs, characters, hand, pile, reveal
  js/characters.js    procedural regulars (8 originals)
  js/textures.js      procedural canvas textures (felt, wood, posters, neon, cards, smoke…)
  js/emblems.js       King / Queen / Ace / Joker emblem drawing
  js/audio.js         synthesised sound cues
  fonts/              bundled Rye, Special Elite, Bebas Neue (woff2)
tests/
  game.test.js        rules + simulations (node --test)
  server.test.js      Socket.IO integration over a real port
  quickmatch.test.js  quick-match grouping under load (nine strangers, leavers, duplicate names)
Dockerfile            production image (node:22-alpine, production deps only, health check, non-root)
compose.yaml          one-service compose file with the tunable env vars
render.yaml           Render blueprint (Docker web service, free plan, /healthz, single instance)
.dockerignore         keeps node_modules, tests, tools and screenshots out of the image
public/robots.txt     crawler permissions + sitemap pointer
public/sitemap.xml    public URL list for search engines
public/og-image.png   1200×630 social preview card (regenerate with tools/seo-assets.mjs)
public/apple-touch-icon.png, public/site.webmanifest   home-screen icon + web app manifest
tools/                headless capture + DevTools-protocol helper used for screenshots & browser e2e
artifacts/            prototype screenshots
```
