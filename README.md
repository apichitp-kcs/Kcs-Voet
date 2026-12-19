# KCS Vote

Anonymous, generic voting engine for **K Casting and Solution Co., Ltd. (KCS)** — Topic → Options → Ballots. It supports single, multi, ranked, yes/no, and star ballots; option categories; open or roster polls; and optional group-weighted scoring.

| Part | Tech | Where it runs |
|---|---|---|
| Voter page (scan ONE QR code) | Static HTML/CSS/JS, no build, no framework | Cloudflare Pages (free) |
| Backend | Supabase Postgres: RLS on every table, SECURITY DEFINER RPCs, anon key only | Supabase (free) |
| Admin + projector display | Electron (Windows installer + portable `.exe`), Three.js | Any Windows PC |

Thai is the default language everywhere; English is one click away.

```
KCS-Vote/
├─ supabase/migrations/…_kcs_vote_init.sql   tables, RLS, RPCs, scoring
├─ supabase/add-admin.sql                    make a Supabase user an admin
├─ tests/db.test.mjs                         scoring + one-vote-per-name tests (real SQL in PGlite)
├─ voter/                                    the voter web page (deploy this folder)
├─ desktop/                                  Electron admin app + display + exports
├─ scripts/                                  voter config generator, asset copier
└─ assets/                                   KCS logo variants
```

---

## 1. Supabase (one time, ~10 minutes)

1. Create a **new** project at <https://supabase.com> (free plan, region *Southeast Asia (Singapore)*). Save the database password somewhere safe.
2. **SQL Editor → New query** → paste and **Run** each file in `supabase/migrations/` **in order**: `…0001_kcs_vote_init.sql`, `…0002_keep_alive.sql`, `…0003_option_person.sql` (name + position on each choice), `…0004_lock_turnout_toggle.sql`, `…0005_min_dept_voters.sql`, and `…0006_generic_vote_engine.sql` (generic ballots, categories, presets, fixed group-weight formula, legacy data migration), then `…0007_hotfix_admin_rpc.sql`, `…0008_rank_confidence.sql` and `…0009_small_group_weight.sql`. On an existing database run only the files you have not run yet (never re-run 0006); 0007–0009 only replace functions and are safe to re-run.
   *(Alternative with the CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`.)*
3. **Authentication → Users → Add user → Create new user**: admin email + strong password, tick *Auto Confirm User*.
4. **SQL Editor**: open `supabase/add-admin.sql`, replace the email, **Run**. It must list the admin.
5. **Authentication → Sign In / Providers → turn OFF “Allow new users to sign up”.** (Non-admins could not do anything anyway, but there is no reason to allow sign-ups.)
6. **Project Settings → API Keys**: copy the **Project URL** and the **anon** (or **publishable**) key.
   ⚠️ Never use the `service_role` / secret key anywhere in this project.

> Free-tier projects pause after ~7 days without database activity. Set up the keep-alive (section “Never paused” below) and check **Last DB activity** in the admin app (*Settings*).

## 2. Voter page on Cloudflare Pages

The page is plain static files — no Worker, no Functions — so it stays far below every free-plan limit.

**Option A — upload from this PC (simplest)**

```bash
copy .env.example .env      # then edit .env: SUPABASE_URL and SUPABASE_ANON_KEY
npm install
npm run voter:deploy        # writes voter/config.js, then `wrangler pages deploy voter`
```

The first `wrangler` run opens a browser to log in to Cloudflare and creates the project `kcs-vote`. You get a URL like `https://kcs-vote.pages.dev`.

**Option B — Git integration**: push the repo, then in Cloudflare → *Workers & Pages → Create → Pages → Connect to Git*:
- Build command: `node scripts/voter-config.mjs`
- Build output directory: `voter`
- Environment variables: `SUPABASE_URL`, `SUPABASE_ANON_KEY`

`voter/_headers` sets a strict Content-Security-Policy (only `https://*.supabase.co` may be contacted). If you use a custom Supabase domain, add it to `connect-src`.

Try the UI without any backend: open the page with `?demo=1` (e.g. `npm run voter:serve` → <http://localhost:5173/?demo=1>).

## 3. Admin app (.exe)

### Build
```bash
cd desktop
npm install                # downloads Electron
npm run dist               # → desktop/dist/KCS-Vote-Setup-<version>.exe and KCS-Vote-Portable-<version>.exe
```
`npm start` runs it without building; `npm run smoke` renders a sample PDF/Excel/QR poster into `desktop/smoke-out/` as a self-check.
The `.exe` is not code-signed, so Windows SmartScreen shows “More info → Run anyway” the first time.

### First run (any PC)
The app asks for: Supabase URL, anon key, admin email + password (from step 1), the voter page URL, and a new **app password** (min. 8 characters).
It signs in to test everything, then saves `kcs-vote.config.json`:

- **Portable exe**: next to the `.exe` (carry it on a USB stick together with the exe).
- **Installed**: `%APPDATA%\KCS Vote\` (or next to the installed exe if a config file is already there).
- The Supabase password inside is encrypted (AES-256-GCM) with a key derived from the app password (scrypt). The file works on any PC, but only with the app password. *Settings → Export config* / *Import config* move it between PCs.
- 5 wrong app passwords → increasing lock-out.

### Automatic updates

Installed copies (**KCS-Vote-Setup-x.y.z.exe**) update themselves from this repository's GitHub Releases (`apichitp-kcs/Kcs-Voet`, set in `desktop/package.json → build.publish` and `desktop/updater.js`):

- The app checks at start-up and every 2 h, downloads in the background, and installs **when the app is closed** — never in the middle of an event. A banner offers *Restart & update now*; *Settings → App updates* shows the version and a *Check for updates* button.
- The **portable** exe cannot replace itself; it only shows “new version available” with a link to the download page. Use the installer on any PC that should stay up to date (install it once; after that, no more copying files around).
- Your settings file is not touched by updates. Use *Settings → Export config* / *Import config file…* to move it to the installed copy.

**Publishing a new version** (built by GitHub Actions, `.github/workflows/release.yml`, no token needed):

```bash
# 1. bump "version" in desktop/package.json, e.g. 1.1.0 -> 1.1.1, and commit
git tag v1.1.1
git push && git push origin v1.1.1
```

The workflow builds on Windows and publishes the release with `KCS-Vote-Setup`, `KCS-Vote-Portable` and `latest.yml`. The tag must equal the version in `desktop/package.json`. Releases of a public repository are downloadable by anyone — this is harmless (no secrets are inside the exe; the config file and app password are needed to use it).

> The exe is not code-signed. On PCs with **Smart App Control** turned on, Windows blocks it (and its updates). Use a PC without Smart App Control, or buy a code-signing certificate and add it to electron-builder.

## 3½. Never paused (keep-alive)

**Why:** Supabase pauses free projects after ~7 days of low **database** activity. A ping that only reaches an HTTP endpoint does not count, so every ping calls the RPC `public.keep_alive()`, which does a real read (`count(*)` of topics and employees — no row data is returned) plus a one-row upsert into `keep_alive_log`. It returns only `{ok, at}`, uses the public anon key (never `service_role`), and ignores pings more frequent than once a minute.

Three independent layers:

| Layer | Schedule | Setup |
|---|---|---|
| 1. Cloudflare Worker cron (`keepalive-worker/`) | every 12 h (00:00 / 12:00 UTC) | below |
| 2. GitHub Actions (`.github/workflows/keep-alive.yml`) | every 2nd day 03:00 UTC + manual run | below |
| 3. Admin app | at every start and every 6 h while open | automatic |

**Layer 1 — Cloudflare Worker** (free plan; no route, no public URL; one request per run, one retry after 5 s):

```bash
cd keepalive-worker
npx wrangler secret put SUPABASE_URL          # https://<ref>.supabase.co
npx wrangler secret put SUPABASE_ANON_KEY     # anon / publishable key
npx wrangler secret put ALERT_WEBHOOK         # optional: Slack/Discord/Google Chat webhook, called if both attempts fail
cd ..
npm run keepalive:deploy
```

(The first `secret put` may offer to create the Worker — answer yes.) Verify with `npm run keepalive:tail` and wait for the next cron, or in the Cloudflare dashboard open the Worker → *Settings → Trigger events* (cron listed) and *Logs* (“keep-alive ok”). `node keepalive-worker/test.mjs` tests the Worker logic offline.

**Layer 2 — GitHub Actions:** push the repo to GitHub → *Settings → Secrets and variables → Actions* → add `SUPABASE_URL` and `SUPABASE_ANON_KEY` → *Actions → Supabase keep-alive → Run workflow* once to test. The job fails (and GitHub e-mails you) if the HTTP status is not 200 or `ok` is not `true`.
⚠️ GitHub **disables scheduled workflows after 60 days without repository activity**. When you get that e-mail, re-enable the workflow in the *Actions* tab (or push a commit now and then).

**How to check:** admin app → *Settings* → **Last DB activity** (time + source: `cf-worker` / `github` / `desktop`). It turns red when older than 3 days, and the app warns at start-up if the database was idle for more than 3 days before it was opened. Or in Supabase: *Table Editor → keep_alive_log*.

**Already paused?** Supabase Dashboard → the project → **Resume project** (takes a few minutes; data is kept). A paused free project can only be resumed for a limited time (currently about 90 days); after that only a backup download is offered — do not ignore the pause warning e-mails.

## 4. Running an event

**Pre-event checklist (the day before):**
- [ ] Admin app → *Settings*: **Last DB activity** is less than 24 h old (`keep_alive_log.last_ping` < 24 h).
- [ ] Employees imported; headcount per department looks right.
- [ ] Topic preset/type, categories, options, and the *Rules* page checked.
- [ ] QR poster printed; the voter URL opens on a phone over mobile data.
- [ ] Projector connected; *Open display* goes fullscreen on it.


1. **Employees** → *Download template* or use your own Excel: columns `emp_code`, `first_name`, `last_name`, `department` (Thai headers such as รหัส / ชื่อ / นามสกุล / แผนก / “ชื่อ-นามสกุล” are auto-detected; titles นาย/นาง/นางสาว are stripped). Preview shows duplicates and blanks; choose **Replace all** or **Merge/update**.
2. **Topics** → *New topic* → choose a preset (department presentation, costume contest M/F, yes/no, free poll) or set it up manually: ballot type, voter source (employee roster or open link), scoring mode (raw or group-weighted), block own group, groups, categories, options with number/image/subtitle, schedule, turnout rules and allow undo. Presets fill every setting and all fields stay editable before votes exist.
3. **QR code** → save PNG or an A4 poster PDF / print. One QR for all topics.
4. **Live & control** → **Open voting**. Open the **display** (goes fullscreen on a second monitor/projector automatically; F11 toggles). Display mode *Voting (QR)* shows the QR, title and “voted X / total” only.
5. Watch the live 3D chart (one category at a time with weighted score %, plus voted X/Y for group options), voted counter and per-group turnout (low-turnout groups are flagged; *Include/Exclude* overrides).
6. **Close voting** → resolve ties with ▲▼ if shown → **Reveal results** → the display plays the reveal for each category in order (5 → 4 → podium 3, 2, 1 with confetti). Space / → on the display skips ahead. Then *Full ranking* and *Rules*.
7. **Export Excel / PDF** (one ranking table per category, weighted score + %, raw points/votes, average for stars, group turnout, rules, timestamp, logo, number/subtitle/image where present).

If someone voted under another person’s name: **Undo a vote** → search the name → *Undo* (reason is logged). The name becomes free and exactly that ballot is removed; nobody sees what it was.
**Reset topic** asks twice (the second time you must type `RESET`).

## 5. Scoring

All scoring is SQL in `public.score_topic(topic)` / `public.dept_turnout(topic)`. Each ballot is stored as **one row** in `ballots` with `selections` JSONB; no score is computed on the voter page.

**Ballot types**
- `single`: one choice per category.
- `multi(N)`: 1–N choices per category (default 3).
- `ranked`: up to N ranked choices per category; default points `3/2/1` (from `ballot_config.rank_points`).
- `yes_no`: yes/no/abstain; abstain is counted but left out of the yes/no percentage.
- `stars`: 1–N stars per option; default 5 (from `ballot_config.max_stars`); total score and average are shown.

Each `category` is a separate poll: scores, ranks and percentages are calculated within the category. If a category total is zero, its percentage is 0%.

**Raw mode:** `score` is the sum of raw points (one vote = 1; ranked = 3/2/1; stars = 1–5).

**Group-weighted mode** (fixed constants in SQL, no settings UI):
- Applies only when `scoring_mode = 'group_weighted'`, at least one option has `group_name`, and the voter has a group. Otherwise it falls back to raw counting.
- Voter weight in group G: `w = 1 / max(voted_in_group(G), ceil(0.5 × group_size(G)), ceil(0.5 × median_group_size))`.
- A vote for an option whose `group_name` equals the voter’s group gets an extra `× 0.5`.
- Option score = `sum(points × w × own_group_multiplier)`.
- Example: group of 10, 2 vote → `w = 1/max(2,5) = 0.2`; voting another group = 0.2; voting own group = 0.1. Groups with fewer voters really carry less total weight.
- Turnout rules still apply in weighted mode: a group below `min_turnout_pct` is flagged low turnout and, if `exclude_low_turnout`, left out of the weighted score until the admin re-includes it after voting closes. Raw counts still include all ballots.
- **Tiny groups (automatic, no settings):** the `median_group_size` term (median headcount of active employees' groups) means nobody weighs more than a voter in a median-size group, so one voter from a 1–2 person department cannot out-score many voters elsewhere. Groups at or above half the median are unaffected. Score, %, rank and tie always come from this one number (migration 0009 replaced the earlier rank-only adjustment from 0008).
- `block_self_group = true` rejects a vote for the voter’s own group in the RPC as well as the UI.

Highest score ranks first; equal scores share a rank and are marked as a tie; the admin sets their order (tiebreak).

**Presets:** `dept_presentation` (single, group-weighted, roster, own-group allowed at ×0.5), `costume_contest` (single, raw, open; add options in categories such as M/F), `yes_no` (auto yes/no/abstain), `free_poll` (single/multi, raw, open). Once votes exist, ballot type, scoring mode, categories, option groups and block-self are locked; labels, images, numbers, subtitles, order and tiebreak stay editable.

**Open polls:** there is no employee roster, so `eligible` is `null`, group turnout is empty, and the admin live view, projector and exports show the vote count only (no percentage or turnout table). Group-weighted scoring is rejected for open polls.

## 6. Anonymity — what is stored

| Table | Contains | Never contains |
|---|---|---|
| `voters_registry` | topic, emp_code, vote time (rounded to the minute), retry key | the choice |
| `ballots` | **one row per ballot**: topic, voter `voter_group` (optional), `selections` JSONB (option, category, points), random UUID | name, emp_code, employee id, timestamp |

Both rows are written in one transaction by `submit_ballot`, so they can never disagree. Old single-choice ballots are backed up in `ballots_legacy` and migrated into the new one-row table.

**Tradeoff for admin undo.** To delete exactly one person’s ballot, the registry row keeps the ballot’s id **only when the topic has `allow_undo = true` (default)**. No RPC ever returns that link, and anon / admin users cannot read either table, but whoever has *database owner* access (Supabase dashboard / service role) could join them. For a fully unlinkable vote, untick *Allow admin to undo* on the topic: the link is then never stored, and switching it off later erases existing links permanently (undo becomes impossible). Other leaks were closed on purpose: ballots have no timestamp and random ids (no ordering correlation); the admin app and exports only see aggregates; the projector only receives results after **Reveal**.

Voters never see results. The name list is only served while a topic is accepting votes; `emp_code` is never sent to the browser (voters pick an opaque random id).

## 7. Security & limits

- RLS on all tables, all table privileges revoked from `anon` / `authenticated`; voters can call only `get_open_topics`, `voter_names`, `submit_ballot` (plus the legacy `submit_vote` wrapper). Admin RPCs check `is_admin()` (Supabase Auth user listed in `public.admins`).
- `submit_ballot` is atomic and idempotent (client retry key), enforces open status + time window, one vote per name for roster polls (`PRIMARY KEY (topic_id, emp_code)`), ballot-type validation, category completeness, block-self, and rate limits (per client IP 600/min and 10/min per name). Open-link polls have no name list and no group weighting.
- ~150 concurrent voters is a tiny load for Supabase free tier (each vote = one short transaction). The admin app uses Supabase Realtime with a 2-second polling fallback.
- No secrets in the repo: `.env`, `voter/config.js`, `kcs-vote.config.json` are git-ignored. The anon key is public by design.

## 8. Development

```bash
npm install
npm test                 # 22 DB tests: all ballot types, categories, group-weight formula, self-group x0.5/block,
                         # turnout rules, presets, one-row ballots, one-vote-per-name, undo, open polls, legacy migration, RLS/grants
npm run assets           # re-copy fonts/logos into voter/ and desktop/renderer/
```

Browser-only previews (dev files are excluded from the .exe):
- `desktop/renderer/dev-display.html?mode=voting|reveal|ranking|rules` — display with fake data.
- `desktop/renderer/dev-admin.html` — the full admin UI running against the real migration inside PGlite (serve the repo root, e.g. `npx http-server . -p 5175`).

Fonts: *Prompt* (SIL Open Font License) via `@fontsource/prompt`.
