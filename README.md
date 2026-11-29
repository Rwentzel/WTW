# Worth The Win — Weekends

Live scoring, skins, side games and settlement for a weekend golf group.
Every phone in the field scores the same round in real time.

**Live app:** https://rwentzel.github.io/WTW/

---

## For players — how to join a round

You do not need an account, an app store, or anything installed.

1. Tap the link the organiser texts you.
2. Type your name.
3. Tap your name on the list of players.
4. Score.

That's it. Scores you enter appear on everyone else's phone within a second or two.

**Worth doing once:** when the app opens, tap the iPhone **Share** button and choose
**Add to Home Screen**. You get a real app icon, full screen, and — importantly —
**the round keeps working when you lose signal**. Klinger Lake and Island Hills both
have dead spots; the app queues your scores and sends them when signal returns.

---

## For the organiser — how to run a round

1. Open the app. Set the event, format, fees, and course.
2. Add players (or **Load Saturday field**).
3. Go to **More → Live round → Start a live room**.
4. Tap **Share code**. Text the link to the group.
5. Play. The board, skins, and money update as scores land.
6. At the end: **More → Verification gate**, then **Finalize & archive**.

The verification gate is a hard stop — it blocks finalising if any card is
incomplete or the payout does not balance to the cent.

---

## What's in here

| File | What it is |
|---|---|
| `index.html` | The whole application — engine, UI, 38 formats, course data, hole diagrams. Self-contained, no framework, no build step. |
| `launch.js` | Join-by-link, identity picker, first-run intro, iOS install hint, service-worker registration. Purely additive — deleting the one `<script>` tag returns the app to stock. |
| `launch.css` | Styles for the above, plus touch-ergonomics fixes. Built on the app's own design tokens. |
| `sw.js` | Service worker. Offline play and asset caching. |
| `manifest.webmanifest` | Home-screen install metadata. |
| `icons/` | Generated app icons. |

### How the live sync works

There is **no backend and no database**. Phones talk to each other through
[ntfy.sh](https://ntfy.sh), a free public pub/sub relay:

- **Send:** batched `POST`, chunked under ntfy's 4 KB message cap and paced
  inside its rate limit.
- **Receive:** `EventSource` (SSE) with `?since=all`, so a phone that joins
  late — or comes back from a dead spot — replays everything it missed.
- **Conflicts:** last-write-wins per hole cell, ordered by a logical clock with
  a device-id tiebreak. Deterministic — every phone converges on the same card.

**Live rooms are a trusted-group beta, not authenticated private rooms.** Anyone with the room code can read and submit messages. Do not use live sync for sensitive information or consequential monetary settlement. Review the final card with participants. Offline scores remain on the device, but unsent relay messages are not yet durably persisted across app restarts; wait for synchronization before closing, changing rooms or starting a new round.

---

## Deploying an update

```bash
git add -A && git commit -m "what changed" && git push
```

GitHub Pages redeploys in about a minute.

**Important:** when you change `sw.js`, `launch.js`, or `launch.css`, bump
`VERSION` at the top of `sw.js` (e.g. `wtw-v31-1` → `wtw-v31-2`). That is what
tells already-installed phones to drop their old cache. `index.html`, JS and
CSS are network-first so they refresh on their own, but bumping the version is
the guaranteed path.

---

## Development notes

The app ships its own test suite. In the browser console:

```js
WTW.runSelfAudit()      // -> {pass: 45, fail: 0, fails: []}
```

GitHub Actions also runs service-worker regressions and a real-browser audit covering the scoring engine and incoming live-message validation. **Run this after any change.** It checks par integrity, stroke allocation,
handicap maths, payout zero-sum, countback ordering and more. It should read
`fail: 0` before anything is pushed.

`window.WTW` also exposes the scoring engine directly (`WTW.engine.calcCH`,
`calcSkins`, `calcFieldPayout`, `verifyRound`, …) — all pure functions, so they
can be exercised without touching the UI.

### Known iOS limitation

If a player installs to the home screen and later taps a join link, iOS opens
it in Safari rather than the installed app, and Safari keeps separate storage.
Joining from the home-screen app (More → Live round → Join with code) avoids
this. It is an iOS behaviour, not something the app can override.
