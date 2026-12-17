# Main-panel sections + empty-wrapper collapse — design

Status: approved 2026-11-24. Size: small change.

## Intent

On JSM incident issues the main column carries two Jira-native panels the user wants gone per issue
type: **Similar incidents** and **Accelerate incident resolution with Ops Expert**. Hiding **Forms**
(Attached forms) must not leave extra space above Activity.

## Findings (live JSM incident issue, real tenant, read-only DOM inspection)

- Main-column panels sit in anonymous "slot" wrappers: children of one stack `div` (19 children,
  many `display:none` placeholders) under `issue.views.issue-details.issue-layout.left-most-column`.
  Each slot has `margin-top: 24px`, no testid, no padding.
- Similar incidents: only testid is the header expander
  `smart-related-issues-panel.ui.similar-incidents.header.expander.expand-button`. `listPanels` picks
  that button up (testid contains `panel`) → today "hiding" it removes only the chevron.
- Ops Expert: only testid is `ops-agent-discoverability.ops-expert-logo`. Not detected at all.
- Forms: `issue.views.issue-base.content.proforma-forms` (direct child of its slot). Today it yields 5
  junk toggles (heading + form-card parts, labels from raw text). All 5 hidden → 48px blank remains.
- Gap: hiding a panel's inner node leaves its slot (h=0, margin-top 24px). Empty slots collapse into
  each other, but trailing ones (Tempo, Playbooks already hidden by the user) sit last in a stack whose
  bottom margin does not escape → +24px above Activity. Measured: Forms slot hidden alone → 48px;
  plus the empty Tempo/Playbooks slots collapsed → 24px (= normal).

## Goals

1. Three new hideable entries, fixed English labels (Jira's text is localized — never match it):
   | id | label | anchor |
   |---|---|---|
   | `main:similar-incidents` | Similar incidents | `[data-testid^="smart-related-issues-panel.ui.similar-incidents"]` |
   | `main:ops-expert` | Ops Expert (Accelerate incident resolution) | `[data-testid^="ops-agent-discoverability."]` |
   | `main:forms` | Forms | `[data-testid="issue.views.issue-base.content.proforma-forms"]` |
   Container = the panel's slot wrapper (header + body + margin).
2. Anything the old scanners found inside one of these containers is dropped (no chevron toggle, no 5
   Forms toggles).
3. Generic empty-wrapper collapse: an ancestor of a hidden container that is rendered but 0px tall
   gets its margins zeroed, so hidden content never leaves spacing behind (covers Tempo, Playbooks,
   Forms, future panels).

## Non-goals

- No migration of the old chevron / Forms sub-entry prefs. Their ids just stop matching; those parts
  show again until the user hides the new entry once (user accepted).
- No change to sidebar app sections, controls, storage format.

## Approaches considered (wrapper/gap)

| Approach | Trade-off | Verdict |
|---|---|---|
| Hide only the slot of the 3 new entries | Leaves Tempo/Playbooks slots → still 48px | rejected (measured) |
| Exact-depth `:has()` stylesheet chain per entry | Stable across re-render, but a removed DOM level makes the chain match the stack → hides every panel | rejected |
| **Slot = container via structural walk + generic measured collapse (margin 0) of 0-height ancestors** | One forced layout per render; slot uses the `data-jfv-hidden` attr fallback (no testid) | **picked** |

## Design

- **Slot resolution** (`listMainPanels` in `field-registry.ts`): walk up from the anchor (≤ 8 levels)
  to the first ancestor whose parent has ≥ 5 element children (the stack). Observed panel-internal
  ancestors have ≤ 2 children; the stack has 19. Not found → entry skipped (fail safe: nothing
  hidden). Guard: a resolved slot that contains another main-panel anchor is rejected.
- **Wiring** (`content-entry.ts` `listAll`): main panels added; any other FieldMeta whose `node` lies
  inside a main-panel container is dropped.
- **Collapse pass** (`visibility-engine.ts` + `styles.css`): after visibility writes, for each hidden
  container walk up while the ancestor has client rects (rendered) and height 0 → mark
  `data-jfv-collapsed` (CSS `margin: 0 !important`). Marked nodes not in the new set are unmarked.
  Margin-only (not `display:none`) so measurement stays truthful: content returning gives height > 0
  → unmark on the next render. `getClientRects().length === 0` (inside a `display:none` subtree, e.g.
  inactive tab) stops the walk. Teardown clears all marks. Writes go through `markOwnMutation`.

## Left to the builder

- Exact ancestor walk caps; test fixtures (synthetic only — no tenant content in the repo).
- Board-modal layout is unverified; the structural walk does not depend on `left-most-column`.

## Acceptance

- Unit: `listMainPanels` resolves the slot for all three fixtures, rejects a slot containing a second
  anchor, skips when no stack found; `listAll` drops inner matches; collapse pass marks/unmarks with
  mocked rects and skips unrendered subtrees.
- `npm run typecheck && npm run build && npm run build:firefox && npx vitest run` green.
- Real Chrome (user's tenant, JSM incident): with Forms hidden, gap from the last visible main-panel
  item to the Activity heading = 24px (48px today); Similar incidents and Ops Expert each disappear
  completely with one toggle.
