# Handover — 2026-12-17

## State

- `main` has 0.4.6 (PR #3, #4, #5 merged; PR #1 closed). Branch `fix/legacy-layout-stray-toggles` (0.4.7, 21f0699 29c4935) → PR #6 against `main`, open, merge is the user's call.
- Version 0.4.6: Jira work-item layout support + seeded test site retired.
- Uncommitted, user's own, never stage: `CLAUDE.md`, `fail.png`, `needed.png`.
- Session SHAs: e4ebc5a 5048506 d8c4da5 c3d3b0e 1db1aa7 b64696f 518adae 6a20df1 45d9eff 686e1ab 8920955 ba77f07 7907105 c126cb5.
- gh: active account is not the repo owner — per command `GH_TOKEN="$(gh auth token --user Lang-Kevin)"`, never switch accounts.

## Next 3 steps

1. PR #6: old-layout service-desk fix (own container per main-column field, no toggles on unnamed "panel" chrome, `main:request-details`). Verified live in Chrome; main-panel slot change NOT verified live on an incident page (similar incidents / ops expert / forms). Leftover oddities, undecided: toggle on the vote/action bar and on an unnamed user row in the main column.
2. **Firefox e2e on the new layout** — never run; needs the user's one-time manual login in `.firefox-jira-profile`, then `npm run e2e:firefox`.
3. Build + hand over the 0.4.6 store zip (memory `cws-publish-state`); store screenshots still stale.

## Blockers / decisions needed

- None open. Firefox run waits on the user's login.

## Pointers

- Layout facts + traps: memory `jira-work-item-layout-dom`; plan `docs/superpowers/plans/2026-12-17-work-item-layout.md` (its sections/helper-location text predates rulings: sections return `[]`, helpers live in `work-item-layout.ts`).
- e2e setup: `docs/TESTPLAN.md` §2–§5a; memory `cross-browser-e2e-state`. Only target = user's work site, read-only.
- Deferred minors (not fixed): row walk can reach body when root is document; only `click` isolated on toggles (keydown/pointerdown bubble); stale `sectionFieldMap` entry never pruned (`src/content/content-entry.ts`, dev profiles only); hide rule is document-wide; "Open in coding tool"/"Improve" controls not detected.
- Older parked minors from storage v4: `git show facdf4d:docs/HANDOVER.md` → "Open".

## Verify

- `npm run typecheck && npm test` → 328/328.
- `npm run e2e:local` → chrome 22/22 (18 skips: no cover image).
- After any Jira change: count field labels vs `[data-jfv-host]` and look at a screenshot — green e2e alone is not proof.
