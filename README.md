# Vertex Scout

Match scouting for VEX V5 robotics (V5RC 2026–27 *Override*), built to work with **no signal at all**.

- **No accounts, no server database.** Each phone keeps its own data (IndexedDB). After the first visit, the app opens in airplane mode.
- **Phones swap data in person.** A scout shows their matches as a few QR codes that cycle by themselves, and the Lead scans them. A JSON file works too (AirDrop, Quick Share, a cable). The Lead's **group code** carries the event, schedule, plan, custom questions and announcements the other way.
- **Schedules come from [events.vex.com](https://events.vex.com/)**, VEX's official events site, when there is signal. Search by event name, city or code (or list your own team's events), then tap **Download** next to your event. If an event isn't there, type the schedule in.

## Run it on your computer

Needs Node 20 or later. There's nothing to install.

```powershell
npm run dev
```

Open http://localhost:5178. `npm run dev` serves practice events ("Vertex Invitational", 16 teams, 24 quals, and a few more to search) instead of events.vex.com.

```powershell
npm test
```

### Try the real events.vex.com before you deploy

1. Get a free API token: open https://events.vex.com/api/v2, sign in, then *Request Access*. The token is a long string; keep it private.
2. Start the app against the real site:

   ```powershell
   node dev-server.mjs --port 5179
   ```

3. Open http://localhost:5179, set up as the Lead, then open Settings (the person icon) → **VEX Events API token**, paste the token and tap **Save token**. It stays in that browser.
4. Plan (or Group → Event) → search, e.g. `ssis` → tap **Download** next to your event. Its teams and schedule load, and the Plan grid fills in.

Or give the token to the server instead of the app (what Vercel does), in the same PowerShell window:

```powershell
$env:VEX_EVENTS_TOKEN = "paste-your-token-here"; node dev-server.mjs --port 5179
```

## Deploy to Vercel

1. Push this folder to a GitHub repository, then import it in Vercel. Choose framework **Other**: there is no build step, and the output folder is the root.
2. Get a free VEX Events API token at https://events.vex.com/api/v2 (sign in, then *Request Access*).
3. In Vercel, add the token under **Project → Settings → Environment Variables**: name `VEX_EVENTS_TOKEN`, value the token. Redeploy. (An older `ROBOTEVENTS_TOKEN` variable still works.)

`api/re.js` is the only server code. It forwards read-only requests to the VEX Events API (`https://events.vex.com/api/v2`) and adds the token, so the token never ships inside the app. The API can't search events by name, so for a search `api/re.js` reads the whole season's event list once (about ten requests), keeps a slim copy for 30 minutes, and searches that. Without a token, a Lead can paste their own in **Settings → VEX Events** on their phone, or type the event in by hand.

When you change any app file, bump `VERSION` in `sw.js`. If you add a file, also add it to `APP_FILES` (`npm test` checks this). Phones pick up the new version the next time they open the app with signal.

## How a team uses it

| Who | Does |
|---|---|
| **Lead** (one phone) | Welcome → *I'm the Lead*. Plan (or Group → Event) → search for your event and tap **Download** (needs signal once). Group → adds scouts. Plan → the grid shows every match's robots; tap a + to choose who watches that robot, or give a scout a position shift or a team to follow. Group → **Share the group code**. |
| **Scouts** | Welcome → *I'm a scout*, then scan the Lead's group code and pick their name. Home shows their next match; Scout fills in the team from the schedule. |
| **During the day** | Scouts tap **Hand over** and the Lead taps **Collect** to scan them. The Teams table, team pages and data checks update on the Lead's phone. |

## The game questions (configs/v5rc-2026-override.json)

| Period | Questions |
|---|---|
| Setup | alliance (Red 1/2, Blue 1/2), **starting position: one of the four triangles the white tape makes on the field** (Top, Left, Right, Bottom), no-show |
| Autonomous | pins scored in the alliance goal, pins scored in a neutral goal, **pins scored, by colour** (alliance-colour and yellow, typed in), pins/cups picked up, pins/cups picked up near the wall, toggle, Autonomous Bonus, AWP |
| Driver | pin/cup stacks into the alliance goal, pin/cup stacks into a neutral goal, **pins scored, by colour** (typed in), toggles, defense |
| End of match | Midfield |
| After the match | driver skill, broke down, violation, final scores |

**Where the points come from.** Only the pin colours scouts type in score: **5** per alliance-colour pin and **10** per yellow pin. The 10 assumes your alliance owns that quadrant's toggle, which the app can't see. Midfield is 8 and the Autonomous Bonus is 12. The goal counters (where pins went), the stack counters and pick-ups score nothing by themselves. The Teams table has a **Yellow** column (yellow pins a match, Auto and Driver together) so you can see who scores yellow pins. Change any `"points"` value in the config, then bump `version` in it and `VERSION` in `sw.js`.

## Files

| Path | What |
|---|---|
| `index.html`, `css/app.css` | the page and every style |
| `js/app.js` | start-up and hash routing (`#home`, `#match`, `#event`, …) |
| `js/screens/*.js` | one file per screen |
| `js/transfer.js`, `js/exchange.js`, `js/qr.js` | moving data between phones (QR codes, files) |
| `js/robotevents.js`, `api/re.js` | events.vex.com (the VEX Events API) |
| `js/scoring.js`, `js/team-stats.js`, `js/data-checks.js`, `js/assignments.js` | the numbers (pure, tested in `tests/`) |
| `sw.js` | the service worker that makes it work offline |
| `vendor/` | QR code drawing and reading libraries (MIT) |

Vertex Scout is not affiliated with or endorsed by VEX Robotics, Inc. or the REC Foundation.
