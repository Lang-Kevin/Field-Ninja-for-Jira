# Main-panel sections + empty-wrapper collapse Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Similar incidents, Ops Expert and Forms hideable as whole main-column panels, and stop hidden content from leaving margin gaps (e.g. above Activity).

**Architecture:** New `listMainPanels()` in `field-registry.ts` resolves each panel's anonymous slot wrapper from a testid anchor via a structural walk; `withMainPanels()` drops older scanner hits inside those slots. New `syncCollapsedWrappers()` in `visibility-engine.ts` zeroes margins of rendered 0-height ancestors of hidden nodes, called at the end of every render and on teardown.

**Tech Stack:** TypeScript, esbuild, Vitest (happy-dom for unit).

**Spec:** `docs/superpowers/specs/2026-11-24-main-panels-design.md`

Branch: `feat/main-panels`, branch point `988bb9d` (diff with `git diff 988bb9d...HEAD`, never against `main`).

## Global Constraints

- Labels are fixed English strings; never match Jira DOM by visible/aria-label text (localized).
- Fixtures are synthetic only — no real-tenant issue content, keys or hostnames in the repo.
- All DOM attribute writes by the extension go through `markOwnMutation` (`src/lib/dom-observer.ts`); no second MutationObserver.
- New Jira selectors live in `src/lib/jira-selectors.ts`.
- Old pref ids (chevron button, Forms sub-entries) are not migrated.

## Review Focus

1. Similar incidents expanded: more `smart-related-issues-panel.ui.similar-incidents.*` testids inside the slot → still exactly one entry, inner hits dropped (test in Task 1).
2. Non-JSM issue (no anchors) → no main entries, no throw (test in Task 1).
3. User unhides a panel → its collapsed wrappers must regain their margin on the next render (test in Task 2).
4. Hidden field inside an inactive tab / `display:none` subtree → no wrapper marked, else margins vanish when the tab opens (test in Task 2).
5. Scope deactivated → every `data-jfv-collapsed` mark removed (test in Task 2).

---

### Task 1: `listMainPanels` + `withMainPanels`, wired into `listAll`

**Files:**
- Modify: `src/lib/jira-selectors.ts` (add `mainPanels`)
- Modify: `src/lib/field-registry.ts` (append two exports)
- Modify: `src/content/content-entry.ts:40-46` (`listAll`)
- Test: `tests/unit/field-registry.test.ts` (new `describe('listMainPanels')`)

**Interfaces:**
- Produces: `JIRA_SELECTORS.mainPanels: readonly { id: string; label: string; anchor: string }[]`
- Produces: `listMainPanels(root?: ParentNode): FieldMeta[]` — `node` = anchor element, `containerNode` = slot.
- Produces: `withMainPanels(others: FieldMeta[], main: FieldMeta[]): FieldMeta[]` — returns `main` + every `other` whose `node` is not inside any `main[i].containerNode`.

Values (copy exactly):

| id | label | anchor |
|---|---|---|
| `main:similar-incidents` | `Similar incidents` | `[data-testid^="smart-related-issues-panel.ui.similar-incidents"]` |
| `main:ops-expert` | `Ops Expert (Accelerate incident resolution)` | `[data-testid^="ops-agent-discoverability."]` |
| `main:forms` | `Forms` | `[data-testid="issue.views.issue-base.content.proforma-forms"]` |

Slot walk (not determined by the tests alone):
```ts
const MAIN_SLOT_MAX_WALK = 8;      // anchor → slot depth observed: forms 1, similar 4, ops 5
const MAIN_STACK_MIN_CHILDREN = 5; // live stack has 19 children; panel-internal ancestors ≤ 2
// slot = first ancestor A (starting at anchor itself) whose A.parentElement.childElementCount >= 5,
// within 8 steps. None → skip entry. Reject the slot if it contains the anchor of a DIFFERENT entry.
```
Use `scope.querySelector(anchor)` (first match). `compact` stays unset.

- [ ] **Step 1: Write the failing tests** in `tests/unit/field-registry.test.ts`

Fixture helpers (synthetic):
```ts
const pad = '<div style="display:none"></div>'.repeat(4);
const formsSlot = '<div id="s-forms"><div data-testid="issue.views.issue-base.content.proforma-forms"><div><div data-testid="proforma-panel-in-issue-view-ui.section-heading">Attached forms</div><div data-testid="proforma-panel-in-issue-view-ui.ui.jira-issue-view.jira-form-list">card</div></div></div></div>';
const opsSlot = '<div id="s-ops"><div><div><div><div><span data-testid="ops-agent-discoverability.ops-expert-logo"></span></div><div><h2>T</h2></div></div><div><button>x</button></div></div><div><ul><li><button>a</button></li></ul></div></div></div>';
const similarSlot = (extra = '') => `<div id="s-sim"><div><div><div>T</div><div role="region"><button data-testid="smart-related-issues-panel.ui.similar-incidents.header.expander.expand-button">v</button></div></div>${extra}</div></div>`;
const stack = (slots: string) => `<div><div id="stack">${pad}${slots}</div></div>`;
```
Tests:
- `lists the three main panels with fixed ids, labels and slot containers` — `stack(similarSlot() + opsSlot + formsSlot)`; expect ids/labels from the table; `containerNode.id` = `s-sim`, `s-ops`, `s-forms`.
- `returns nothing when no anchor or no stack exists` — `'<div><span data-testid="ops-agent-discoverability.ops-expert-logo"></span></div>'` → `[]`; `'<div>x</div>'` → `[]`.
- `rejects a slot holding another entry's anchor` — `stack('<div><div data-testid="issue.views.issue-base.content.proforma-forms"></div><span data-testid="ops-agent-discoverability.ops-expert-logo"></span></div>')` → `[]`.
- `withMainPanels drops scanner hits inside a main panel (expanded similar incidents)` — `stack(similarSlot('<div data-testid="smart-related-issues-panel.ui.similar-incidents.list.item-panel">i</div>') + formsSlot) + '<div data-testid="issue-field-priority"><label>Priority</label></div>'`; `const all = withMainPanels([...listFields(document.body), ...listPanels(document.body)], listMainPanels(document.body))`; expect exactly one `main:similar-incidents`, one `main:forms`, an entry with label `Priority`, and no non-`main:` entry whose `node` is inside `#s-sim` or `#s-forms`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/field-registry.test.ts`
Expected: FAIL — `listMainPanels` / `withMainPanels` not exported.

- [ ] **Step 3: Implement** the selector table, `listMainPanels`, `withMainPanels`; change `listAll` to `withMainPanels([...listFields(root), ...listPanels(root), ...listControls(root)], listMainPanels(root))` before the id dedup.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run tests/unit/field-registry.test.ts && npm run typecheck`
Expected: all pass, `tsc` clean.

- [ ] **Step 5: Commit**

```bash
git add src/lib/jira-selectors.ts src/lib/field-registry.ts src/content/content-entry.ts tests/unit/field-registry.test.ts
git commit -m "feat(panels): hideable main-column panels (similar incidents, ops expert, forms)"
```

### Task 2: `syncCollapsedWrappers` — zero margins of emptied wrappers

**Files:**
- Modify: `src/lib/visibility-engine.ts` (append export)
- Modify: `src/content/styles.css` (rule next to `[data-jfv-hidden='true']`, line 19)
- Modify: `src/content/content-entry.ts` — call at the end of `render()` after the `markOwnMutation` block starting at line 382; call with `[]` in `teardownPageEffects()` (line 88)
- Test: `tests/unit/visibility-engine.test.ts`

**Interfaces:**
- Consumes: `markOwnMutation` from `src/lib/dom-observer.ts`.
- Produces: `syncCollapsedWrappers(hiddenNodes: Iterable<HTMLElement>): void`, attribute `data-jfv-collapsed="true"`.

Algorithm (state the rules, body is the implementer's):
- For each hidden node, walk `parentElement` upward, at most 6 steps, stopping at `document.body`, at an element with `getClientRects().length === 0` (unrendered subtree), or at one with `getBoundingClientRect().height !== 0`. Every element passed before stopping joins the target set.
- Then, inside one `markOwnMutation`: remove the attribute from every `[data-jfv-collapsed]` not in the set; set it on every set member lacking it. No write when already correct.
- CSS: `[data-jfv-collapsed='true'] { margin-top: 0 !important; margin-bottom: 0 !important; }` — margin only, never `display`, so a returning child makes height > 0 and the next call unmarks.
- Render call site passes `fields.filter(f => !f.protected && hiddenSet.has(f.id)).map(f => f.containerNode)` plus `hiddenSectionNodes`.

- [ ] **Step 1: Write the failing tests** (happy-dom has no layout — stub per element):
```ts
function box(el: Element, height: number, rendered = true) {
  (el as any).getBoundingClientRect = () => ({ height, width: 0, top: 0, left: 0, bottom: height, right: 0, x: 0, y: 0 });
  (el as any).getClientRects = () => (rendered ? [{}] : []);
}
```
Tree: `<div id="stack"><div id="slot"><div id="inner"><div id="hidden"></div></div></div></div>`; `box(stack,100)`, `box(slot,0)`, `box(inner,0)`.
- `marks rendered 0-height ancestors up to the first non-empty one` — after `syncCollapsedWrappers([hidden])`: `slot` and `inner` have `data-jfv-collapsed="true"`, `stack` does not.
- `stops at an unrendered ancestor` — `box(inner,0,false)` → nothing marked.
- `unmarks a wrapper whose content came back` — call once, then `box(slot,40); box(inner,40)`, call again → no `[data-jfv-collapsed]` left.
- `empty input clears every mark` — call with `[hidden]`, then `[]` → no marks.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/visibility-engine.test.ts`
Expected: FAIL — `syncCollapsedWrappers` not exported.

- [ ] **Step 3: Implement** function, CSS rule, both call sites.

- [ ] **Step 4: Run full verification**

Run: `npm run typecheck && npm run build && npm run build:firefox && npx vitest run`
Expected: all green, test count = previous + 8.

- [ ] **Step 5: Commit**

```bash
git add src/lib/visibility-engine.ts src/content/styles.css src/content/content-entry.ts tests/unit/visibility-engine.test.ts
git commit -m "fix(layout): collapse wrapper margins left behind by hidden panels"
```

### Task 3: Release notes, version, real-Chrome check (main session)

**Files:**
- Modify: `docs/CHANGELOG.md` (`## [Unreleased]`), `package.json`, `package-lock.json`, `manifest.json` (0.4.4 → 0.4.5; check `manifest.firefox.json` for a version field too)

- [ ] **Step 1:** CHANGELOG entry under `[Unreleased]`: the three `main:*` entries (ids + labels), inner chevron/Forms sub-toggles removed (old prefs not migrated), `data-jfv-collapsed` margin collapse.
- [ ] **Step 2:** Bump to 0.4.5, then `npm run build && npm run build:firefox`.
- [ ] **Step 3:** `@reviewer` on `git diff 988bb9d...HEAD`; fix Critical/Warning in the same batch.
- [ ] **Step 4:** User reloads the unpacked extension in Chrome. On a JSM incident issue (real tenant, read-only measurement via Claude in Chrome):
  - popup / overlay lists `Similar incidents`, `Ops Expert (Accelerate incident resolution)`, `Forms`, no chevron or form-card toggles;
  - each one toggle hides its whole panel;
  - with Forms hidden: `activityHeading.top − lastVisibleMainSlot.bottom === 24` (48 before).
  Toggling writes the user's synced prefs — the user does it or explicitly allows it.
- [ ] **Step 5: Commit**

```bash
git add docs/CHANGELOG.md package.json package-lock.json manifest.json
git commit -m "chore: changelog and 0.4.5"
```
