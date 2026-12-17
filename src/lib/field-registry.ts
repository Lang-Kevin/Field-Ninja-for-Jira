/**
 * field-registry.ts (Wave 2)
 *
 * Scans the Jira issue page DOM for field elements and maps them to
 * FieldMeta objects, deriving stable ids via deriveFieldId.
 *
 * The real Jira DOM structure isn't confirmed yet (no live fixture), so the
 * selectors used here are provisional best guesses. They are hardened with
 * real Jira fixtures in Wave 5/7 — see docs/PLAN.md Edge-case-A.
 */

import type { FieldMeta, TabMeta } from '../types/field-meta';
import { deriveFieldId, normalizeLabel, hashString, CUSTOM_FIELD_TOKEN_RE } from './field-id';
import { JIRA_SELECTORS } from './jira-selectors';
import {
  appIdFromTestid,
  rovoControl,
  isWorkItemLayout,
  listWorkItemFields,
  listWorkItemPanels,
  listWorkItemControls,
  listWorkItemSections,
} from './work-item-layout';

/**
 * Provisional selector for a "field container" marker element — the
 * enclosing row/section that should be hidden, per the project's hard rule
 * "hide at the container level, never just the inner value node."
 * Hardened in Wave 5/7 with real Jira fixtures.
 *
 * Wave 9 tried removing the bare `[role="group"]` token as a hypothesis fix
 * for "Release Notes (deutsch) can't be hidden in a tab" (suspected cause:
 * `[role="group"]` matching too broadly on real Jira tab/section wrappers,
 * collapsing multiple distinct fields onto one shared container). That
 * change was reverted: it broke `findContainer`'s fallback for fields whose
 * *only* container marker is `role="group"` (e.g. `tests/fixtures/
 * jira-issue-old-view.html`'s `.field-row[role="group"]` rows, asserted on
 * directly by `tests/integration/persistence-reload.test.ts`) — those fields
 * lost their row wrapper as containerNode entirely and fell back to hiding
 * just the value node. The role=group token must stay until bug 5 has a real
 * Jira repro to design a narrower fix against; see docs/PLAN.md.
 */
const CONTAINER_MARKER_SELECTOR = JIRA_SELECTORS.containerMarker;

/**
 * Provisional selector for plausible field elements on a Jira issue page.
 * Covers new-view (`data-testid`) and old-view (`customfield_*` id/class
 * conventions) selector patterns. Hardened in Wave 5/7 with real Jira
 * fixtures.
 */
const FIELD_SELECTOR = JIRA_SELECTORS.field;

/**
 * Selector for a field's heading element on Jira's empty-field markup. When
 * a field has no value, Jira renders ONLY this heading (no `data-testid`,
 * `id`, or `customfield` class anywhere in the block) — so FIELD_SELECTOR
 * alone misses it. See findHeadingOnlyCandidates.
 *
 * Provisional: `[data-component-selector*="field-heading"]` is asserted only
 * against the single real DOM snippet a user reported for one field
 * ("Release Notes (deutsch)"), not yet corroborated against other empty-field
 * types. Hardened once more real Jira markup is confirmed.
 */
const FIELD_HEADING_SELECTOR = JIRA_SELECTORS.fieldHeading;

/**
 * Provisional selector for sidebar app panels (e.g. Automation, Tempo) that
 * aren't matched by FIELD_SELECTOR because they're not Jira's own native
 * fields but third-party app panels rendered into the issue view. Hardened
 * once real Jira markup for these panels is confirmed.
 */
const PANEL_SELECTOR = JIRA_SELECTORS.panel;

/**
 * Jira's own global app-shell navigation rail (aria-label="Sidebar" in real
 * Jira) sits outside the issue view but its descendants can still
 * substring-match FIELD_SELECTOR/PANEL_SELECTOR (e.g. nav data-testids
 * containing "panel"). Any candidate whose closest ancestor matches this is
 * page chrome, never an issue field — excluded outright rather than merely
 * marked protected, since protected still shows the row in the panel list.
 */
const GLOBAL_NAV_EXCLUDE_SELECTOR = JIRA_SELECTORS.globalNavExclude;

/**
 * Jira's "Child work items" panel — renders child issue rows in a table.
 * Its heading/chrome elements have testids containing "child-issues-panel"
 * and substring-match PANEL_SELECTOR, but they are Jira's own rendering
 * chrome, not user-toggleable fields. The data grid region is excluded via
 * its aria-label. Both checks are done via closest() so nested elements
 * (e.g. priority/status readviews rendered per child-issue row) are also
 * caught without listing every possible inner testid.
 */
const CHILD_ISSUES_EXCLUDE_SELECTOR = JIRA_SELECTORS.childIssuesExclude;

/**
 * Jira's own drag-reorder chrome around the field list: `sortable-item-list`
 * and its `sortable-item-container-<id>` / `draggable-container` /
 * `droppable-container` wrappers. These aren't fields, but
 * `sortable-item-container-customfield_X`'s testid contains "field"
 * (via "customfield"), so it can match FIELD_SELECTOR/CONTAINER_MARKER_SELECTOR
 * like a real field. Confirmed live: querySelectorAll returns it before the
 * real (narrower) field marker nested inside it, so the containment-collapse
 * dedup in listFields picks the chrome node as the sole candidate, discarding
 * the real one — findContainer then can't find any marker above it and falls
 * back to climbing for the nearest ancestor with ANY label-ish descendant,
 * which can land on `droppable-container` (wraps every sibling field) when a
 * neighboring field happens to expose a label-matching testid. Excluded
 * outright, like GLOBAL_NAV_EXCLUDE_SELECTOR.
 *
 * Also covers the next layer of layout chrome out: Jira's collapsible
 * section wrappers (`...ui.context-group.*`, `...collapsible-group-factory.*`
 * — e.g. "Your pinned fields", "Development", "Automation"). Once
 * sortable-item-list is excluded, the same climb-for-nearest-labeled-ancestor
 * fallback above just walks past it and lands on THIS wrapper instead (it
 * also contains many labeled fields, so `querySelector(LABEL_SELECTOR)`
 * matches), wrongly treating an entire collapsible section as one field's
 * container. Its testid also substring-matches PANEL_SELECTOR (contains
 * "panel" for some sections, e.g. "development-context-panel"), so
 * listPanels() must exclude it too — see its candidate-filter loop.
 */
const SORTABLE_CHROME_EXCLUDE_SELECTOR = JIRA_SELECTORS.sortableChromeExclude;

/**
 * Selector for Jira's collapsible section wrappers (e.g. "Details",
 * "Development"). These are the same nodes excluded from field/panel scanning
 * via SORTABLE_CHROME_EXCLUDE_SELECTOR — they're not fields themselves, but
 * we want to auto-hide them when all their child fields are hidden.
 */
const SECTION_SELECTOR = JIRA_SELECTORS.section;

/**
 * Provisional selector for a label element near a field. Hardened in
 * Wave 5/7 with real Jira fixtures.
 */
const LABEL_SELECTOR = JIRA_SELECTORS.label;

/**
 * Normalized labels of fields that must never be user-hideable. Matched via
 * normalizeLabel so case/whitespace differences don't cause a miss.
 */
const PROTECTED_LABELS = new Set(['summary', 'status']);

/**
 * Testid substrings of known Jira-native wrappers for protected fields that
 * have no nearby <label> sibling, so deriveLabel falls back to raw text
 * instead of "Summary"/"Status" — dodging the PROTECTED_LABELS check and
 * letting a toggle button get mounted inside Jira's own container. Catch
 * them by testid instead, since that's stable regardless of issue content.
 * - "issue-field-summary": Summary's read-only value container.
 * - "issue-field-status": Status's view/edit container (label derives from
 *   the current status value, not "Status", so PROTECTED_LABELS misses it).
 * - "ref-spotlight-target-status-spotlight": Status's onboarding-tour
 *   spotlight wrapper.
 */
const PROTECTED_TESTID_SUBSTRINGS = JIRA_SELECTORS.protectedTestidSubstrings;

/**
 * `closest()` selector built from PROTECTED_TESTID_SUBSTRINGS. Unlike
 * CONTAINER_MARKER_SELECTOR's generic "field" substring (deliberately kept
 * bounded — see findContainer), this is a short whitelist of known-stable
 * Jira wrapper testids, so an unbounded ancestor walk is safe: a containerNode
 * resolved to some *descendant* of one of these wrappers (not just the
 * wrapper itself) still ends up with our button rendered inside it.
 */
const PROTECTED_TESTID_SELECTOR = PROTECTED_TESTID_SUBSTRINGS.map(
  (s) => `[data-testid*="${s}"]`
).join(', ');

/** Max levels to walk up via parentElement when searching for a container. */
const MAX_CONTAINER_WALK = 6;

const customFieldToken = (el: Element) =>
  (el.getAttribute('data-testid')?.match(CUSTOM_FIELD_TOKEN_RE) ?? el.getAttribute('id')?.match(CUSTOM_FIELD_TOKEN_RE))?.[0];

/** Jira's own per-field wrapper (also on tokenless system fields such as components). */
const FIELD_WRAPPER_SELECTOR = '[data-component-selector*="field-heading-field-wrapper"]';

/**
 * Whether `p` holds a field other than `originNode`: a different custom field
 * (by customfield_N token, from data-testid or id) or another Jira per-field
 * wrapper. A container that does is shared chrome (e.g. a whole tab), never one
 * field's row. Other tokenless, wrapper-less siblings are ignored: they're parts
 * of one field (labels read-view + edit button) that legitimately share a row.
 */
function hasForeignField(p: Element, originNode: Element): boolean {
  const own = customFieldToken(originNode);
  return (
    Array.from(p.querySelectorAll(FIELD_SELECTOR)).some((m) => {
      const t = customFieldToken(m);
      return !!t && t !== own;
    }) ||
    Array.from(p.querySelectorAll(FIELD_WRAPPER_SELECTOR)).some(
      (w) => !w.contains(originNode) && !originNode.contains(w)
    )
  );
}

/**
 * Whether a LABEL_SELECTOR match found within `scope` genuinely belongs to
 * `originNode` — the field whose container/label is currently being
 * resolved — rather than to some OTHER field nested in the same scope.
 * Ownership, not tag name, is what matters: even a real `<label>` tag can
 * belong to a sibling field (e.g. two field wrappers sharing an unmarked
 * parent). Walk from the label up to (not including) `scope`; if any
 * ancestor along the way matches FIELD_SELECTOR and ISN'T `originNode`
 * itself, the label belongs to that other field, not to `originNode`.
 */
function isGenuineLabelMatch(labelEl: Element, originNode: Element, scope: Element): boolean {
  if (labelEl.tagName !== 'LABEL') {
    try {
      // A heading testid `...customfield_N.label` is the label of field N itself.
      const own = customFieldToken(labelEl);
      if (labelEl.matches(FIELD_SELECTOR) && !(own && own === customFieldToken(originNode))) {
        // A non-<label> LABEL_SELECTOR match (e.g. a `[data-testid*="label"]`
        // div) that ALSO matches FIELD_SELECTOR is itself a field's own value
        // node (e.g. "issue-field-labels"), not evidence of a labeled row —
        // never trust it as anyone's label. A genuine `<label>` tag is exempt
        // from this check: real Jira testids like "issue.fields.summary-label"
        // legitimately substring-match FIELD_SELECTOR's "field" token via
        // "fields", but a <label> element is never itself a field's value
        // node, so that match is coincidental, not disqualifying. Ownership
        // for BOTH cases is still decided below by the ancestor walk.
        return false;
      }
    } catch {
      // Defensively ignore selector errors and fall through to the walk.
    }
  }
  let current: Element | null = labelEl.parentElement;
  while (current && current !== scope) {
    try {
      if (current !== originNode && current.matches(FIELD_SELECTOR)) {
        return false;
      }
    } catch {
      // Defensively ignore selector errors and keep walking.
    }
    current = current.parentElement;
  }
  return true;
}

/** Whether `p` contains at least one genuine label owned by `originNode`. */
function hasGenuineLabel(p: Element, originNode: Element): boolean {
  let candidates: Element[];
  try {
    candidates = Array.from(p.querySelectorAll(LABEL_SELECTOR));
  } catch {
    return false;
  }
  return candidates.some((c) => isGenuineLabelMatch(c, originNode, p));
}

/**
 * Walk up from a given field value-node to find its enclosing "field
 * container" (the full row/section that should be hidden). Checks each
 * ancestor explicitly (`matches()`, not `closest()`) up to
 * MAX_CONTAINER_WALK levels — `closest()` searches the WHOLE unbounded
 * ancestor chain, so it could latch onto an unrelated marker far up the
 * tree (e.g. a `role="group"` tab/section wrapper), wrongly treating it as
 * this field's container. Falls back to the immediate parentElement, or the
 * node itself if it has no parent (never returns null/undefined).
 */
export function findContainer(node: Element): Element {
  let current: Element | null = node.parentElement;
  for (let i = 0; i < MAX_CONTAINER_WALK && current; i++) {
    try {
      if (!current.matches(SORTABLE_CHROME_EXCLUDE_SELECTOR) && current.matches(CONTAINER_MARKER_SELECTOR)) {
        return current;
      }
    } catch {
      // Defensively ignore selector errors and keep walking.
    }
    current = current.parentElement;
  }
  // No ancestor matched a container marker. Prefer the field's own node if
  // it itself matches the marker selector (e.g. its data-testid contains
  // "field") over the anonymous parentElement fallback: anonymous wrapper
  // divs can be discarded/replaced by React across re-renders, silently
  // wiping any style.display write or mounted toggle button, whereas the
  // field's own marker-matching node is stable across renders.
  try {
    if (!node.matches(SORTABLE_CHROME_EXCLUDE_SELECTOR) && node.matches(CONTAINER_MARKER_SELECTOR)) {
      // Climb up looking for the closest labeled ancestor — that's the real
      // "field row". Checking only the immediate parent misses the case where
      // sibling field-matching elements (e.g. a labels read-view div and an
      // edit button, each in their own anonymous wrapper) live under a shared
      // labeled container: each sibling resolved to its own anonymous wrapper
      // and each got a separate toggle button.
      let p: Element | null = node.parentElement;
      for (let i = 0; i < MAX_CONTAINER_WALK && p; i++) {
        try {
          // Stop before a container that also holds another field: climbing
          // past it would make the whole shared block this field's container.
          if (hasForeignField(p, node)) break;
          if (!p.matches(SORTABLE_CHROME_EXCLUDE_SELECTOR) && hasGenuineLabel(p, node)) {
            return p;
          }
        } catch {
          // ignore selector errors at this level
        }
        p = p.parentElement;
      }
      return node;
    }
  } catch {
    // Defensively ignore selector errors and fall through to the parent.
  }
  return node.parentElement ?? node;
}

const FALLBACK_LABEL = 'unknown field';

/**
 * Derive a human-readable label for a field element. Tries, in order:
 * 1. The element's own aria-label.
 * 2. A sibling/child label element via LABEL_SELECTOR within the element's
 *    parent (a "reasonable ancestor scope").
 * 3. The element's own trimmed text content, truncated to 60 chars.
 * 4. 'unknown field' as a last resort.
 */
function deriveLabel(el: Element): string {
  try {
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim().length > 0) {
      return ariaLabel.trim();
    }
  } catch {
    // ignore and fall through
  }

  try {
    const scope = el.parentElement ?? el;
    // Same ownership guard as findContainer's hasGenuineLabel: skip
    // LABEL_SELECTOR matches that belong to a DIFFERENT field nested in the
    // same scope (a sibling whose testid happens to substring-match
    // "label", e.g. "issue-field-labels"), so a field never borrows a
    // neighboring field's name.
    const labelEl = Array.from(scope.querySelectorAll(LABEL_SELECTOR)).find(
      (c) => isGenuineLabelMatch(c, el, scope)
    );
    const labelText = labelEl?.textContent?.trim();
    if (labelText && labelText.length > 0) {
      return labelText;
    }
  } catch {
    // ignore and fall through
  }

  try {
    // Exclude our own injected toggle button: findContainer can resolve
    // containerNode to this same node (e.g. real Jira's customfield value
    // div has no aria-label), and mountFieldToggle appends the toggle
    // button as its child — so a later re-scan would otherwise read the
    // button's own glyph text back into the label.
    const clone = el.cloneNode(true) as Element;
    clone.querySelectorAll('.jfv-field-toggle').forEach((n) => n.remove());
    const text = (clone.textContent ?? '').trim().slice(0, 60);
    if (text.length > 0) {
      return text;
    }
  } catch {
    // ignore and fall through
  }

  return FALLBACK_LABEL;
}

/**
 * Find a container for a heading-only field candidate (see
 * findHeadingOnlyCandidates) that encloses both the heading AND its value.
 *
 * findContainer() stops at the first ancestor matching
 * CONTAINER_MARKER_SELECTOR, which for some real Jira fields (e.g. "Release
 * Notes (deutsch)") is a narrow title-row wrapper around the heading alone —
 * the value renders as an unmarked sibling block one or more levels further
 * up, outside that wrapper. Using the narrow wrapper as containerNode hides
 * only the heading and leaves the value visible (the user-reported bug).
 * Instead, walk up until textContent grows past the heading's own text,
 * i.e. the first ancestor that actually encloses more than just the heading.
 */
function findHeadingContainer(heading: Element): Element {
  const headingText = heading.textContent?.trim() ?? '';
  let current: Element | null = heading.parentElement;
  for (let i = 0; i < MAX_CONTAINER_WALK && current; i++) {
    const text = current.textContent?.trim() ?? '';
    if (text.length > headingText.length) {
      return current;
    }
    current = current.parentElement;
  }
  // No ancestor within the walk limit has more text than the heading itself
  // — a genuinely empty field with no value anywhere nearby. Fall back to
  // the heading's immediate wrapper rather than climbing further (avoids
  // ever returning <html>/<body> when nothing distinguishes one ancestor
  // from the next).
  return heading.parentElement ?? heading;
}

/**
 * Find field-heading elements (FIELD_HEADING_SELECTOR) that represent an
 * EMPTY field — i.e. no FIELD_SELECTOR match exists anywhere nearby. Walks
 * up from each heading via parentElement, up to MAX_CONTAINER_WALK levels,
 * checking `ancestor.querySelector(FIELD_SELECTOR)` at each level. If a
 * FIELD_SELECTOR match is found at any level, the heading belongs to a
 * FILLED field already covered by the main FIELD_SELECTOR scan in
 * listFields, so it's skipped here to avoid double-registering. If nothing
 * is found after the full walk, the heading itself is treated as the field
 * candidate (there's no separate value node to find for an empty field).
 */
function findHeadingOnlyCandidates(scope: ParentNode): Element[] {
  let headings: Element[] = [];
  try {
    headings = Array.from(scope.querySelectorAll(FIELD_HEADING_SELECTOR));
  } catch {
    return [];
  }

  const result: Element[] = [];
  for (const heading of headings) {
    try {
      let current: Element | null = heading.parentElement;
      let foundFilled = false;
      for (let i = 0; i < MAX_CONTAINER_WALK && current; i++) {
        if (current.querySelector(FIELD_SELECTOR)) {
          foundFilled = true;
          break;
        }
        current = current.parentElement;
      }
      if (!foundFilled) {
        result.push(heading);
      }
    } catch {
      continue;
    }
  }
  return result;
}

/**
 * Query `root` (defaults to `document`) for plausible field elements and
 * map each to a FieldMeta. Defensively skips (continues past) any element
 * that errors during processing. De-duplicates by id (last-wins) using a
 * Map.
 */
export function listFields(root?: ParentNode): FieldMeta[] {
  const scope = root ?? document;
  if (isWorkItemLayout(scope)) return listWorkItemFields(scope);
  const byId = new Map<string, FieldMeta>();

  let candidates: Element[] = [];
  try {
    candidates = Array.from(scope.querySelectorAll(FIELD_SELECTOR));
  } catch {
    return [];
  }
  const headingOnlyCandidates = findHeadingOnlyCandidates(scope);
  const headingOnlySet = new Set(headingOnlyCandidates);
  candidates = candidates.concat(headingOnlyCandidates);

  // Real Jira nests multiple field-matching elements (wrapper/inline-edit/
  // read-view) for the same logical field. querySelectorAll returns matches
  // in document order, so an ancestor is always kept before its descendants
  // are checked — a forward-only containment check collapses nested
  // duplicates while leaving genuinely separate (sibling) candidates intact.
  // <label> elements are excluded: they're looked up via LABEL_SELECTOR for
  // deriveLabel, never treated as a field in their own right.
  const kept: Element[] = [];
  for (const el of candidates) {
    if (el.tagName === 'LABEL') {
      continue;
    }
    if (el.matches(SORTABLE_CHROME_EXCLUDE_SELECTOR)) {
      continue;
    }
    if (kept.some((k) => k.contains(el))) {
      continue;
    }
    kept.push(el);
  }

  // ponytail: dedupe by containerNode — siblings inside the same field
  // wrapper (e.g. labels inline-edit parts) each match FIELD_SELECTOR but
  // resolve to the same container; only the first one wins a toggle button.
  const seenContainers = new Set<Element>();

  for (const el of kept) {
    try {
      if (!(el instanceof HTMLElement)) {
        continue;
      }
      if (el.closest(GLOBAL_NAV_EXCLUDE_SELECTOR)) {
        continue;
      }
      if (el.closest(CHILD_ISSUES_EXCLUDE_SELECTOR)) {
        continue;
      }
      const label = deriveLabel(el);
      const containerNode = headingOnlySet.has(el) ? findHeadingContainer(el) : findContainer(el);
      if (!(containerNode instanceof HTMLElement)) {
        continue;
      }
      if (seenContainers.has(containerNode)) {
        continue;
      }
      seenContainers.add(containerNode);
      const id = deriveFieldId(el, label);

      const meta: FieldMeta = {
        id,
        label,
        node: el,
        containerNode,
        protected:
          PROTECTED_LABELS.has(normalizeLabel(label)) ||
          !!containerNode.closest(PROTECTED_TESTID_SELECTOR) ||
          !!el.closest(PROTECTED_TESTID_SELECTOR),
        // Status dropdown: badge toggle so it doesn't overlap the clickable button.
        compact:
          containerNode.matches(JIRA_SELECTORS.statusFieldWrapper) ||
          el.matches(JIRA_SELECTORS.statusFieldWrapper) ||
          undefined,
      };
      byId.set(id, meta);
    } catch {
      continue;
    }
  }

  return Array.from(byId.values());
}

/**
 * Discovery helper (not used in the main scan/apply path): finds labeled
 * blocks within `root` that fall outside every already-detected container in
 * `detectedContainers` — candidates listFields/listPanels may be missing.
 * Read-only; never mutates the DOM. Skips the same layout-chrome exclude
 * selectors as the main scan.
 */
export function listUndetectedCandidates(
  root: ParentNode = document,
  detectedContainers: Element[]
): { testid: string | null; labelText: string }[] {
  let candidates: Element[] = [];
  try {
    candidates = Array.from(root.querySelectorAll(`${LABEL_SELECTOR}, ${FIELD_HEADING_SELECTOR}`));
  } catch {
    return [];
  }

  const seen = new Set<string>();
  const result: { testid: string | null; labelText: string }[] = [];

  for (const el of candidates) {
    try {
      if (el.closest(SORTABLE_CHROME_EXCLUDE_SELECTOR)) {
        continue;
      }
      if (el.closest(GLOBAL_NAV_EXCLUDE_SELECTOR)) {
        continue;
      }
      if (el.closest(CHILD_ISSUES_EXCLUDE_SELECTOR)) {
        continue;
      }
      const isDetected = detectedContainers.some(
        (c) => c === el || c.contains(el)
      );
      if (isDetected) {
        continue;
      }
      const labelText = el.textContent?.trim() ?? '';
      const testid = el.closest('[data-testid]')?.getAttribute('data-testid') ?? null;
      const key = `${testid ?? ''} ${labelText}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push({ testid, labelText });
    } catch {
      continue;
    }
  }

  return result;
}

/**
 * Query `root` (defaults to `document`) for tab buttons (e.g. "Key Details")
 * using the standard ARIA tabs pattern: `role="tab"` paired with its panel
 * via `aria-controls` -> matching element id. Provisional like the rest of
 * this file's selectors — not yet confirmed against real Jira markup.
 */
export function listTabs(root?: ParentNode): TabMeta[] {
  const scope = root ?? document;
  const tabs: TabMeta[] = [];

  let candidates: Element[] = [];
  try {
    candidates = Array.from(scope.querySelectorAll(JIRA_SELECTORS.tab));
  } catch {
    return [];
  }

  for (const tabNode of candidates) {
    try {
      if (!(tabNode instanceof HTMLElement)) {
        continue;
      }
      const panelId = tabNode.getAttribute('aria-controls');
      const panelNode = panelId ? document.getElementById(panelId) : null;
      if (panelNode instanceof HTMLElement) {
        tabs.push({ tabNode, panelNode });
      }
    } catch {
      continue;
    }
  }

  return tabs;
}

/**
 * Query `root` (defaults to `document`) for Jira's collapsible section
 * wrappers (e.g. "Details", "Development") — the same nodes that
 * SORTABLE_CHROME_EXCLUDE_SELECTOR prevents from being treated as field
 * containers. Returns raw HTMLElement[] since a section IS its own container;
 * there's no separate "value node" distinction needed.
 */
export function listSections(root?: ParentNode): HTMLElement[] {
  const scope = root ?? document;
  if (isWorkItemLayout(scope)) return listWorkItemSections(scope);
  try {
    return Array.from(scope.querySelectorAll(SECTION_SELECTOR)).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !el.matches(JIRA_SELECTORS.ecosystemPanel)
    );
  } catch {
    return [];
  }
}

/**
 * Query `root` (defaults to `document`) for plausible sidebar app panels
 * (e.g. Automation, Tempo) and map each to a FieldMeta. Unlike listFields,
 * a panel acts as both its own node and its own container — there's no
 * separate "value node" vs. "row wrapper" distinction for these. Defensively
 * skips (continues past) any element that errors during processing.
 * De-duplicates by id (last-wins) using a Map.
 */
export function listPanels(root?: ParentNode): FieldMeta[] {
  const scope = root ?? document;
  if (isWorkItemLayout(scope)) return listWorkItemPanels(scope);
  const byId = new Map<string, FieldMeta>();
  // Anchors of main panels listMainPanels actually emits here; only those are skipped below.
  const emitted = new Set(listMainPanels(scope).map((m) => m.id));
  const emittedAnchors = JIRA_SELECTORS.mainPanels.filter((m) => emitted.has(m.id)).map((m) => m.anchor).join(', ');

  let candidates: Element[] = [];
  try {
    candidates = Array.from(scope.querySelectorAll(PANEL_SELECTOR));
  } catch {
    return [];
  }

  for (const el of candidates) {
    try {
      if (!(el instanceof HTMLElement)) {
        continue;
      }
      if (el.closest(GLOBAL_NAV_EXCLUDE_SELECTOR)) {
        continue;
      }
      if (el.closest(CHILD_ISSUES_EXCLUDE_SELECTOR)) {
        continue;
      }
      // Jira's own collapsible-section wrappers (e.g.
      // "...collapsible-group-factory.development-context-panel") substring-
      // match PANEL_SELECTOR via "panel" but are layout chrome around a whole
      // group of fields, not a single third-party app panel — see
      // SORTABLE_CHROME_EXCLUDE_SELECTOR's doc comment.
      // Forge app section container: kept despite "context-group" in its testid.
      const isApp = el.matches(JIRA_SELECTORS.ecosystemPanel);
      if (!isApp && el.matches(SORTABLE_CHROME_EXCLUDE_SELECTOR)) {
        continue;
      }
      // Emitted by listMainPanels (fixed label, stable id) — never also generically.
      if (emittedAnchors && el.matches(emittedAnchors)) {
        continue;
      }
      // Images/buttons are never a panel container (e.g. avatar--image, expand-button).
      if (el.tagName === 'IMG' || el.tagName === 'BUTTON') {
        continue;
      }
      // Stable app id: drop envId (changes per environment), keep appId + moduleKey.
      const app = appIdFromTestid(el.getAttribute('data-testid') ?? '');
      const title = isApp ? el.querySelector(JIRA_SELECTORS.panelTitle)?.textContent?.trim() : '';
      // Forge app title not rendered yet: skip, observer re-scans once it loads.
      if (app && !title) {
        continue;
      }
      const label = title || deriveLabel(el);
      // Un-nameable chrome matched only by the substring "panel" (side-panel
      // container, avatar wrappers, breadcrumb): skipped; the observer re-scans
      // if a label renders later.
      if (!isApp && label === FALLBACK_LABEL) {
        continue;
      }
      const id = app ?? deriveFieldId(el, label);

      // ponytail: climb to parent only when it wraps the panel title sibling
      const titleSibling = el.parentElement?.querySelector(JIRA_SELECTORS.panelTitle);
      const containerNode = (!isApp && titleSibling && el.parentElement instanceof HTMLElement)
        ? el.parentElement
        : el;

      const meta: FieldMeta = {
        id,
        label,
        node: el,
        containerNode,
        protected: PROTECTED_LABELS.has(normalizeLabel(label)),
      };
      byId.set(id, meta);
    } catch {
      continue;
    }
  }

  return Array.from(byId.values());
}

/**
 * Status-row buttons (Agents, coding tool, Improve) and the floating Rovo
 * button. Labels are fixed English — Jira's own text/aria-labels are localized.
 * Rovo: see `rovoControl` in work-item-layout.ts (shared by both layouts).
 * Coding tool has no testid/id: matched structurally (status-row child with a
 * button svg path and no testid anywhere), id = hash of the path's `d`.
 */
export function listControls(root?: ParentNode): FieldMeta[] {
  const scope = root ?? document;
  if (isWorkItemLayout(scope)) return listWorkItemControls(scope);
  const out: FieldMeta[] = [];
  const add = (id: string, label: string, node: Element | null, container: Element | null | undefined) => {
    if (node instanceof HTMLElement && container instanceof HTMLElement) {
      out.push({ id, label, node, containerNode: container, compact: true });
    }
  };
  try {
    const row = Array.from(scope.querySelector(JIRA_SELECTORS.statusFieldWrapper)?.parentElement?.children ?? []).filter(
      (c) => !c.matches(".jfv-field-toggle"),
    );
    const agents = row.find((c) => c.querySelector(JIRA_SELECTORS.aiAgentsButton));
    add('ctl:ai-agents', 'Agents', agents ?? null, agents);
    const improve = scope.querySelector(JIRA_SELECTORS.improveIssue);
    add('ctl:improve-issue', 'Improve Story', improve, improve);
    for (const c of row) {
      const d = c.querySelector('button:not(.jfv-field-toggle) svg path')?.getAttribute('d');
      if (d && c.querySelectorAll('button:not(.jfv-field-toggle)').length === 1 && !c.matches('[data-testid]') && !c.querySelector('[data-testid]')) {
        add(`ctl:icon:${hashString(d)}`, 'Open in coding tool', c, c);
      }
    }
    const rovo = rovoControl(scope);
    if (rovo) out.push(rovo);
  } catch {
    // best-effort
  }
  return out;
}

const MAIN_SLOT_MAX_WALK = 8; // anchor -> slot depth observed: forms 1, similar 4, ops 5
const MAIN_STACK_MIN_CHILDREN = 5; // live stack has 19 children; panel-internal ancestors <= 2

/**
 * Main-column JSM panels (Similar incidents, Ops Expert, Forms, Request details).
 * node = anchor, containerNode = slot: climbing from the anchor, the highest
 * ancestor that holds no field outside the anchor, stopping at the first
 * ancestor whose parent is the wide panel stack (>= MAIN_STACK_MIN_CHILDREN
 * children). Protected fields are exempt from the field check: withMainPanels
 * rejects a slot that swallows one. Slot containing another entry's anchor is
 * rejected.
 */
export function listMainPanels(root?: ParentNode): FieldMeta[] {
  const scope = root ?? document;
  const found: { id: string; label: string; node: HTMLElement; slot: HTMLElement }[] = [];
  for (const { id, label, anchor } of JIRA_SELECTORS.mainPanels) {
    try {
      const node = scope.querySelector(anchor);
      if (!(node instanceof HTMLElement)) continue;
      let slot: HTMLElement = node;
      let ok = false;
      for (let i = 0; i < MAIN_SLOT_MAX_WALK; i++) {
        const parent = slot.parentElement;
        if (!parent || parent === document.body || parent === document.documentElement) break;
        if (parent.childElementCount >= MAIN_STACK_MIN_CHILDREN || holdsOtherField(parent, node)) {
          ok = true;
          break;
        }
        slot = parent;
      }
      if (!ok) continue;
      found.push({ id, label, node, slot });
    } catch {
      continue;
    }
  }
  return found
    .filter((a) => !found.some((b) => b !== a && a.slot.contains(b.node)))
    .map(({ id, label, node, slot }) => ({ id, label, node, containerNode: slot, protected: false }));
}

/** Whether `el` holds a non-protected field element outside `anchor`. */
function holdsOtherField(el: Element, anchor: Element): boolean {
  return Array.from(el.querySelectorAll(FIELD_SELECTOR)).some(
    (m) => !anchor.contains(m) && !m.matches(PROTECTED_TESTID_SELECTOR)
  );
}

/** Surviving `main` (slots that are not body/html and hold no protected field) + every `others` entry outside them. */
export function withMainPanels(others: FieldMeta[], main: FieldMeta[]): FieldMeta[] {
  const ok = main.filter(
    (m) =>
      m.containerNode !== document.body &&
      m.containerNode !== document.documentElement &&
      !others.some((o) => o.protected && m.containerNode.contains(o.node)),
  );
  return [...ok, ...others.filter((o) => !ok.some((m) => m.containerNode.contains(o.node)))];
}
