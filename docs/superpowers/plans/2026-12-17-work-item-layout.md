# Work-Item-Layout Selector Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make field, panel and control detection work on Jira's new `work-item-layout` issue view (full page, search preview, board preview) without breaking the old layout that service-desk issues still use.

**Architecture:** A second, whitelist-based scanner (`src/lib/work-item-layout.ts`) handles the new layout. The four public scan functions in `field-registry.ts` dispatch to it when the scan root contains `work-item-layout.columns`; otherwise the legacy scanner runs unchanged. `getIssueRoot()` learns the new preview-panel root. `content-entry.ts` is not touched.

**Tech Stack:** TypeScript, esbuild, vitest + jsdom, Playwright/Selenium real-tenant e2e (`npm run e2e:local`).

**Spec:** `docs/SPEC.md` (hard rules HR-1…HR-21) plus the "Observed DOM" section below, which is the only source for the new selectors.

## Global Constraints

- HR-8: no second MutationObserver; rescans never read storage.
- HR-9: the observer filter must not contain `data-testid`; settle-poll cap stays 100.
- HR-11: the resolver never throws; every DOM/URL read is `try`-wrapped.
- HR-12: every scan goes through `getIssueRoot()`, never `document` directly.
- HR-17: no new permissions, no new host patterns.
- HR-18: no test back door in production code.
- Never match Jira DOM by visible or `aria-label` text (localized). Test IDs and structure only.
- Hide at the container level, never only the value node.
- Existing prefs must keep working: custom fields keep the id `id_customfield_<digits>`, app sections keep `app:<appId>/<moduleKey>`, controls keep `ctl:ai-agents` / `ctl:rovo`.
- Fixtures are synthetic: test IDs and structure from "Observed DOM", placeholder text only. No copied page content from any real tenant.
- Version bump to `0.4.6` in `manifest.json` and `package.json` with the last task (hand-off build rule).

## Observed DOM (spike, 2026-12-17, read-only on a live Jira Cloud site)

Task 0 (spike) is done; this is its evidence. Verdict: GO.

| Thing | Observation |
|---|---|
| Layout marker | `[data-testid="work-item-layout.columns"]` exists on the full page, the search preview and the board preview |
| Preview root | Search (`/issues?selectedIssue=KEY`) and board (`…/boards/N?selectedIssue=KEY`) both render the issue in `section[data-testid="preview-panels.preview-panel"]`. No `[role="dialog"]`, no `issue-modal.modal-dialog` |
| Full-page URL | `/jira/browse/KEY-1` (redirect from `/browse/KEY-1`) |
| Field row | `[data-testid="work-item-field.<type>.<fieldId>.<state>"]`, states seen: `admin-pinned-field`, `unpinned-field` |
| Field row children | `work-item-field.<type>.<fieldId>.label` (a `<label>`), `.value-container`, `.tag-group`, `.trailing-actions`, `.<state>.pinned-reorder-drag-handle` |
| `<fieldId>` | `reporter`, `duedate`, `customfield_<digits>`; `<type>` e.g. `user`, `date`, `multi-select`, `single-select`, `number`, `checkbox` |
| Row location | Sidebar and main column (a checkbox custom field sits in the description area) |
| Row group | `work-item-dynamic-field-mapper.pinned-fields-section` wraps several rows |
| Summary | `work-item-layout.layout-header.summary-field-wrapper` — not a field row |
| Status | `button[data-testid^="issue.fields.status.common.ui.status-lozenge."]` — not a field row |
| Sidebar sections | `work-item-layout.layout-sidebar.reorder-section.<details\|dev\|automation\|apps>` |
| App section | `section[data-testid^="issue-view-layout-group.common.ui.collapsible-group-factory.context-group-ari:cloud:ecosystem::extension/<appId>/<envId>/static/<moduleKey>"]`, title in `[data-testid="issue-view-layout-group.context-panel-app-title"]` |
| Agents button | `button[data-testid="work-item-agents-button.button"]` |
| Rovo button | `[data-testid="platform-ai-button"]` (unchanged) |
| Linked items | `[data-testid="linked-work-items.linked-work-items"]`; cells are `issue-field-inline-edit-read-view-container.ui.container` and status lozenges, never `work-item-field.*` rows |
| Description tabs | `[role="tab"][data-testid^="work-item.description-tabs."]`, no `aria-controls` |
| Service-desk issue | Still the OLD layout: `issue-details.issue-layout`, `status-field-wrapper`, `smart-related-issues-panel.*` present; no `work-item-layout.*` |
| Gone on new layout | `issue-details.issue-layout`, `[id^="customfield_"]`, `status-field-wrapper`, `issue-field-status`, `improve-issue`, `ai-agents-button.button`, the `ecosystem-context-group.container.` prefix |

Baseline before this plan, Chrome, `npm run e2e:local`: 18/20 (check 18 skipped). Checks 10 and 11 fail with 0 toggles. Checks 4 and 5 pass falsely: 13 toggles sit on Summary, Status, linked-item cells and chrome; no sidebar field row has one.

## Review Focus

1. A field row state other than the two observed (e.g. a user-pinned state) → the row must still be detected; detection keys on the `.label` child, not on the state name.
2. An old-layout service-desk issue opened inside the new preview panel → legacy scanner must run inside the preview root and still find fields.
3. A hidden field's existing pref (`id_customfield_<digits>`) from before the Jira update → still hides the same field on the new layout.
4. All rows of one `pinned-fields-section` hidden → the section collapses; the Details card with its "Show more details" button must stay reachable.
5. App section whose title has not rendered yet → skipped this scan, picked up by the next observer rescan, never registered with an empty label.

---

### Task 1: Selectors and layout scanner for field rows

Precondition: Task 4 Steps 1–2 (tightened e2e checks, red baseline) are done.

**Files:**
- Modify: `src/lib/jira-selectors.ts`
- Create: `src/lib/work-item-layout.ts`
- Create: `tests/fixtures/jira-work-item-full.html`
- Test: `tests/unit/work-item-layout.test.ts`

**Interfaces:**
- Produces:
  - `JIRA_SELECTORS.workItem = { layout, previewPanel, fieldRowPrefix, summary, statusLozenge, linkedItems, fieldGroup, sidebarSection, appSection, appTitle, agentsButton }` (string selectors; values from "Observed DOM")
  - `isWorkItemLayout(root: ParentNode): boolean`
  - `listWorkItemFields(root: ParentNode): FieldMeta[]`

- [ ] **Step 1: Write the fixture** `tests/fixtures/jira-work-item-full.html`: a `work-item-layout.columns` root containing
  - header with `summary-field-wrapper` and one status lozenge button,
  - sidebar `reorder-section.details` holding one `pinned-fields-section` with rows `user.reporter.admin-pinned-field`, `date.duedate.admin-pinned-field` (empty value), `multi-select.customfield_10001.admin-pinned-field`, and a second `pinned-fields-section` with `number.customfield_10002.unpinned-field`,
  - a main-column row `checkbox.customfield_10003.unpinned-field`,
  - one row with an unseen state `single-select.customfield_10004.user-pinned-field`,
  - `linked-work-items.linked-work-items` with one `issue-field-inline-edit-read-view-container.ui.container` cell and one status lozenge,
  - every row has all four children plus the drag handle from "Observed DOM"; labels are `Field A` … `Field F`.

- [ ] **Step 2: Write the failing tests** in `tests/unit/work-item-layout.test.ts` (load the fixture into `document.body`):

```ts
it('detects the layout marker', () => {
  expect(isWorkItemLayout(document)).toBe(true);
  expect(isWorkItemLayout(document.createDocumentFragment())).toBe(false);
});
it('returns one FieldMeta per field row, container = the row', () => {
  const f = listWorkItemFields(document);
  expect(f.map((m) => m.id).sort()).toEqual([
    'fld:duedate', 'fld:reporter',
    'id_customfield_10001', 'id_customfield_10002', 'id_customfield_10003', 'id_customfield_10004',
  ]);
  for (const m of f) expect(m.containerNode.getAttribute('data-testid')).toMatch(/^work-item-field\.[^.]+\.[^.]+\.[^.]+$/);
});
it('labels come from the row label child', () => {
  expect(listWorkItemFields(document).find((m) => m.id === 'fld:reporter')!.label).toBe('Field A');
});
it('never returns Summary, Status, or anything inside linked items', () => {
  const nodes = listWorkItemFields(document).map((m) => m.containerNode);
  for (const sel of [JIRA_SELECTORS.workItem.summary, JIRA_SELECTORS.workItem.statusLozenge, JIRA_SELECTORS.workItem.linkedItems])
    for (const el of document.querySelectorAll(sel)) expect(nodes.some((n) => n === el || el.contains(n) || n.contains(el))).toBe(false);
});
it('ignores label/value/tag/trailing/drag-handle sub-elements', () => {
  expect(listWorkItemFields(document)).toHaveLength(6);
});
it('ids pass export validation', () => { /* build an export with these ids via buildExport, expect validateExport(...) to accept it */ });
```

- [ ] **Step 3: Run** `npx vitest run tests/unit/work-item-layout.test.ts` — expected: FAIL, module not found.

- [ ] **Step 4: Implement** in `src/lib/work-item-layout.ts`.
  - Row rule: an element whose test ID has exactly four dot segments starting `work-item-field.` AND that contains `[data-testid="work-item-field.<type>.<fieldId>.label"]`. Keep only outermost matches.
  - `id`: `id_<fieldId>` when `<fieldId>` matches `/^customfield_\d+$/`, else `fld:<fieldId>`.
  - `label`: trimmed text of the `.label` child, fallback `<fieldId>`.
  - `node` = `containerNode` = the row. `protected` = `<fieldId>` is `summary` or `status`.
  - Never throws: wrap per-element work in `try`, skip on error.

- [ ] **Step 5: Run** the same command — expected: PASS (6 tests).

- [ ] **Step 6: Commit** `feat(scan): field-row scanner for the work-item layout`.

### Task 2: Panels, controls and sections on the new layout

**Files:**
- Modify: `src/lib/work-item-layout.ts`
- Modify: `tests/fixtures/jira-work-item-full.html`
- Test: `tests/unit/work-item-layout.test.ts`

**Interfaces:**
- Consumes: `JIRA_SELECTORS.workItem`, `isWorkItemLayout` (Task 1).
- Produces:
  - `listWorkItemPanels(root: ParentNode): FieldMeta[]`
  - `listWorkItemControls(root: ParentNode): FieldMeta[]`
  - `listWorkItemSections(root: ParentNode): HTMLElement[]`

- [ ] **Step 1: Extend the fixture** with `reorder-section.dev`, `reorder-section.automation`, and `reorder-section.apps` holding two app `section`s (`…/extension/app-1/env-1/static/mod-a` with title `App A`; `…/extension/app-2/env-2/static/mod-b` with an empty title element), a header `work-item-agents-button.button` inside a wrapper `div`, and a `platform-ai-button` inside a `position:fixed` wrapper.

- [ ] **Step 2: Write the failing tests:**

```ts
it('app sections keep the legacy id and skip untitled ones', () => {
  const p = listWorkItemPanels(document);
  expect(p.find((m) => m.id === 'app:app-1/mod-a')!.label).toBe('App A');
  expect(p.some((m) => m.id.startsWith('app:app-2'))).toBe(false);
});
it('dev and automation sidebar sections are hideable, details and apps are not', () => {
  const ids = listWorkItemPanels(document).map((m) => m.id);
  expect(ids).toEqual(expect.arrayContaining(['sec:dev', 'sec:automation']));
  expect(ids).not.toContain('sec:details');
  expect(ids).not.toContain('sec:apps');
});
it('controls: agents and rovo, compact, legacy ids', () => {
  const c = listWorkItemControls(document);
  expect(c.map((m) => m.id).sort()).toEqual(['ctl:ai-agents', 'ctl:rovo']);
  expect(c.every((m) => m.compact)).toBe(true);
});
it('sections = field groups and the apps section, never details', () => {
  const s = listWorkItemSections(document).map((e) => e.getAttribute('data-testid'));
  expect(s.filter((t) => t === 'work-item-dynamic-field-mapper.pinned-fields-section')).toHaveLength(2);
  expect(s).toContain('work-item-layout.layout-sidebar.reorder-section.apps');
  expect(s).not.toContain('work-item-layout.layout-sidebar.reorder-section.details');
});
```

- [ ] **Step 3: Run** `npx vitest run tests/unit/work-item-layout.test.ts` — expected: the four new tests FAIL.

- [ ] **Step 4: Implement.**
  - Panels: app section id via the existing regex in `listPanels` (move it to an exported helper `appIdFromTestid(testid: string): string | null` in `work-item-layout.ts` and use it from both places); label = trimmed `appTitle` text; skip when empty. `sec:dev` → label `Development`, `sec:automation` → label `Automation` (fixed English, like the controls). Container = the section element.
  - Controls: Agents container = the button's parent when that parent holds exactly one `button`, else the button; label `Agents`. Rovo: export the existing fixed-ancestor logic from `field-registry.ts` as `rovoControl(root): FieldMeta | null` and reuse it.
  - Sections: as asserted. `details` is excluded on purpose: it holds the "Show more details" button that reveals not-yet-rendered fields.

- [ ] **Step 5: Run** the same command — expected: PASS (10 tests). Run `npx vitest run tests/unit/field-registry.test.ts tests/unit/controls.test.ts` — expected: PASS, unchanged counts.

- [ ] **Step 6: Commit** `feat(scan): app sections, sidebar sections and controls on the work-item layout`.

### Task 3: Dispatch in the registry and the preview-panel root

**Files:**
- Modify: `src/lib/field-registry.ts` (`listFields`, `listPanels`, `listControls`, `listSections`)
- Modify: `src/lib/jira-selectors.ts` (`issueDetailPanel`)
- Modify: `src/lib/jira-context-resolver.ts` (comment only, if the selector list is the only change)
- Create: `tests/fixtures/jira-work-item-preview.html`, `tests/fixtures/jira-work-item-preview-legacy.html`
- Test: `tests/unit/field-registry.test.ts`, `tests/unit/jira-context-resolver.test.ts`, `tests/integration/work-item-layout.test.ts`

**Interfaces:**
- Consumes: everything Task 1 and 2 produce.
- Produces: no new exports. `listFields`/`listPanels`/`listControls`/`listSections` return the work-item results when `isWorkItemLayout(scope)`, else the legacy results. `listMainPanels`, `withMainPanels`, `listTabs` are unchanged.

- [ ] **Step 1: Write the preview fixture:** board-like page with two cards (each carrying an `issue-type` badge and a `work-item-field.*`-looking decoy row outside the panel) and `section[data-testid="preview-panels.preview-panel"]` containing a copy of the Task 1 layout. Add a second fixture file `tests/fixtures/jira-work-item-preview-legacy.html` where the preview panel contains an OLD-layout body (`issue-details.issue-layout` with one legacy `issue-field-*` field).

- [ ] **Step 2: Write the failing tests:**
  - `field-registry.test.ts`: with the full fixture loaded, `listFields(document)` has length 6 and `listPanels(document).map(id)` contains `app:app-1/mod-a`; with `jira-issue-new-view.html` loaded the existing expectations still hold (no change to that test, it is the regression guard).
  - `jira-context-resolver.test.ts`: at `/issues?selectedIssue=ABC-1` and at `/jira/software/c/projects/ABC/boards/1?selectedIssue=ABC-1` with the preview fixture, `getIssueRoot()` is the preview-panel element; without the panel in the DOM it is an empty `DocumentFragment`; at `/jira/browse/ABC-1` it is `document`.
  - `tests/integration/work-item-layout.test.ts` (same harness as `issue-navigator.test.ts`):
    1. full fixture, activated: toggle count equals field rows + panels + controls; no toggle inside `summary-field-wrapper`, the status lozenge, or `linked-work-items`;
    2. pref `['id_customfield_10001']` pre-seeded → that row computes `display:none` (Review Focus 3);
    3. all rows of the second `pinned-fields-section` hidden → that section is hidden, `reorder-section.details` is not (Review Focus 4);
    4. preview fixture: decoy rows outside the panel get no toggle (HR-12);
    5. preview fixture, old-layout variant: the legacy field gets a toggle (Review Focus 2);
    6. the row with state `user-pinned-field` gets a toggle (Review Focus 1);
    7. the untitled app section gets no toggle; after setting its title text and flushing the observer debounce it does (Review Focus 5).

- [ ] **Step 3: Run** `npx vitest run tests/unit/field-registry.test.ts tests/unit/jira-context-resolver.test.ts tests/integration/work-item-layout.test.ts` — expected: the new tests FAIL, existing ones PASS.

- [ ] **Step 4: Implement.**
  - Each of the four registry functions starts with `if (isWorkItemLayout(scope)) return listWorkItemX(scope);`.
  - `issueDetailPanel` order: the two old modal selectors, then `[data-testid="preview-panels.preview-panel"]`, then the two old issue-layout selectors.
  - Do not add `data-testid` to the observer filter (HR-9).

- [ ] **Step 5: Run** `npm test` — expected: all files pass; test count = 296 + the new tests.

- [ ] **Step 6: Commit** `fix(scan): use the work-item scanner and the preview-panel root on the new Jira layout`.

### Task 4: Tighten the real-tenant e2e checks and verify live

**Files:**
- Modify: `scripts/e2e-checks.mjs`
- Modify: `docs/TESTPLAN.md`

**Interfaces:**
- Consumes: the built extension (`npm run build`), `npm run e2e:local`.

- [ ] **Step 1: Change the checks** (all locale-independent, evaluated in the page):
  - Check 4: additionally, when `work-item-layout.columns` exists, require `rows > 0 && rowsWithToggle === rows`, where a row follows the Task 1 row rule. Detail string: `${rowsWithToggle}/${rows} rows`.
  - Check 5: protected selector becomes the old two plus `[data-testid="work-item-layout.layout-header.summary-field-wrapper"]` and `[data-testid^="issue.fields.status.common.ui.status-lozenge."]`; still `found > 0 && withToggle === 0`, where "with toggle" means the node is, contains, or sits inside a `[data-jfv-host]`.
  - New check `21 no toggle in linked items`: `document.querySelectorAll('[data-testid="linked-work-items.linked-work-items"] .jfv-field-toggle').length === 0`; `skip` when the issue has no linked-items block.
  - New check `22 toggle names the field`: for every row, the toggle's `aria-label` contains the row's `.label` text; `skip` on the old layout.

- [ ] **Step 2: Red baseline.** Steps 1 and 2 of this task run BEFORE Task 1, against the unfixed build: `npm run e2e:local` — expected: FAIL on checks 4, 5, 10, 11 and 22 (21 may go either way). Paste the raw output into the report and commit the check changes as `test(e2e): assert toggle placement on the work-item layout`. Steps 3–6 run after Task 3.

- [ ] **Step 3: Run** `npm run e2e:local` — expected: `chrome: 22/22 passed` with check 18 as SKIP. Paste the raw output into the task report.

- [ ] **Step 4: Manual visual pass** (Claude for Chrome, real Chrome with `dist/` loaded, one full-page issue, one search preview, one board preview, one service-desk issue): toggles sit on field rows only; hiding a sidebar field leaves no gap; a service-desk issue behaves as before. Report per view: toggle count and any misplaced toggle.

- [ ] **Step 5: Update `docs/TESTPLAN.md`:** the `--tenant` run, checks 21/22, and that Firefox against a non-seeded tenant needs `node scripts/e2e-firefox.mjs --headed --tenant=<file>` once for login.

- [ ] **Step 6: Commit** `docs(testplan): tenant-file runs and placement checks`.

### Task 5: Docs, version, release hygiene

**Files:**
- Modify: `docs/SPEC.md` (module table §4: new module; §9 known gaps), `docs/CHANGELOG.md`, `manifest.json`, `package.json`, `package-lock.json`

- [ ] **Step 1:** SPEC §4 gains `work-item-layout.ts` (whitelist scanner for the new layout; legacy scanner remains for old-layout issues). SPEC §9 lists the accepted gaps: "Open in coding tool" and "Improve" controls are not detected on the new layout; description tabs are not auto-hidden (no `aria-controls`); system-field prefs from the old layout do not carry over (ids differ), custom-field and app-section prefs do.
- [ ] **Step 2:** CHANGELOG entry under `[Unreleased]`, bump to `0.4.6`.
- [ ] **Step 3: Run** `npm run typecheck && npm test && npm run build && npm run build:firefox` — expected: all exit 0.
- [ ] **Step 4:** `@reviewer` on the branch diff, `@qa-verifier` PASS/FAIL, then commit `chore(release): 0.4.6 — work-item layout support`.

## Out of scope

- Main-column JSM panels (`listMainPanels`): service-desk issues are still on the old layout, so nothing to migrate yet.
- Firefox live run against the non-seeded tenant (needs a one-time manual login); unit and integration tests cover both builds' shared code.
- Reviving or re-seeding the original test tenant.
