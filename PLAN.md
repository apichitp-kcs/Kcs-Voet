# KCS Vote — implementation plan

| Phase | Deliverable | Where |
|---|---|---|
| 1. DB + RPC | Generic `Topic → Options → Ballots` schema, RLS, SECURITY DEFINER RPCs, SQL scoring for all ballot types/categories, fixed group-weight formula, presets, legacy ballot migration | `supabase/migrations/20261215000006_generic_vote_engine.sql` |
| 1b. Tests | PGlite tests: single/multi/ranked/yes-no/stars, categories, group formula, own-group ×0.5 and block-self, turnout, raw fallback, presets, locks, one-row ballots, duplicate/retry/undo, open polls, legacy migration, access control | `tests/db.test.mjs` |
| 2. Voter page | Static HTML/CSS/JS: category paging, all ballot types, images/numbers/subtitles, open polls, self-group UI, one `submit_ballot` call | `voter/` → Cloudflare Pages |
| 3. Admin app | Presets + generic topic editor, category-aware live chart/ranking/turnout, rules generated from real settings | `desktop/renderer/admin.js`, `i18n.js`, `rules.js`, `admin.html`, `admin.css` |
| 4. Display | Waiting / voting QR / category-by-category reveal top 5 + podium / ranking / rules | `desktop/renderer/display.js`, `display.css` |
| 5. Export | Excel + PDF with per-category tables, weighted score + %, raw points/votes, star average, images/numbers/subtitles, group turnout, actual rules | `desktop/main.js`, `desktop/renderer/report.js`, `report.html` |
| 6. Packaging | Existing Electron builder/updater flow | `desktop/package.json` |

## Key design decisions
- **Anonymity**: `ballots` has one row per ballot with `id`, `topic_id`, `voter_group`, `selections` JSONB — no name, emp_code, employee id or timestamp. Registry and ballot are written in one transaction. Undo link is stored only when `allow_undo = true`.
- **Generic groups**: department-specific logic is replaced by optional `topic_options.group_name`; employee department is only the voter’s roster group.
- **Fixed scoring constants**: weight = `1 / max(voted_in_group, ceil(0.5 * group_size))`; own-group vote is multiplied by `0.5`; both live in SQL, not in settings.
- **One-row ballots**: `submit_ballot` validates and inserts one `ballots` row; no scoring happens on the voter page or Cloudflare.
- **Categories**: each category is an independent poll for ranking and percentages.
- **Locks**: after votes exist, ballot type, scoring mode, voter mode, ballot config, category/group assignment and block-self lock. Labels, images, numbers, subtitles, sort order and tiebreak remain editable.
- **Legacy migration**: old `ballots` is renamed `ballots_legacy` and migrated into one-row ballots with ids preserved for undo links.
