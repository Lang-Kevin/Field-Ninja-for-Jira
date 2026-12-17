import { JIRA_SELECTORS } from './jira-selectors';
import type { FieldMeta } from '../types/field-meta';

const W = JIRA_SELECTORS.workItem;
const PREFIX = 'work-item-field.';

export function isWorkItemLayout(root: ParentNode): boolean {
  try {
    return root.querySelector(W.layout) !== null;
  } catch {
    return false;
  }
}

/** One FieldMeta per field row (4-segment testid + a `.label` child); keyed on the label, not the state. */
export function listWorkItemFields(root: ParentNode): FieldMeta[] {
  const out: FieldMeta[] = [];
  try {
    const rows: HTMLElement[] = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(W.fieldRowPrefix))) {
      try {
        const tid = el.getAttribute('data-testid') ?? '';
        const parts = tid.split('.');
        if (parts.length !== 4 || !tid.startsWith(PREFIX)) continue;
        if (el.closest(W.linkedItems)) continue;
        const labelEl = Array.from(el.querySelectorAll<HTMLElement>(W.fieldRowPrefix)).find(
          (c) => c.getAttribute('data-testid') === `${PREFIX}${parts[1]}.${parts[2]}.label`,
        );
        if (!labelEl) continue;
        // outermost only: relies on querySelectorAll document order (ancestors before descendants)
        if (rows.some((r) => r.contains(el))) continue;
        rows.push(el);
        const fieldId = parts[2];
        out.push({
          id: /^customfield_\d+$/.test(fieldId) ? `id_${fieldId}` : `fld:${fieldId}`,
          label: labelEl.textContent?.trim() || fieldId,
          node: el,
          containerNode: el,
          protected: fieldId === 'summary' || fieldId === 'status',
        });
      } catch {
        /* skip row */
      }
    }
  } catch {
    /* never throws */
  }
  return out;
}

/** `app:<appId>/<moduleKey>` from a Forge app section testid; envId is dropped (changes per environment). */
export function appIdFromTestid(testid: string): string | null {
  const m = testid.match(/context-group-ari:cloud:ecosystem::extension\/([^/]+)\/[^/]+\/static\/([^/]+)$/);
  return m ? `app:${m[1]}/${m[2]}` : null;
}

/** Floating Rovo button: nearest fixed-position ancestor within 3 levels, else the button's parent. */
export function rovoControl(root: ParentNode): FieldMeta | null {
  try {
    const rovo = root.querySelector(JIRA_SELECTORS.rovoButton);
    if (!rovo) return null;
    let box: Element = rovo.parentElement ?? rovo;
    let cur = rovo.parentElement;
    for (let i = 0; i < 3 && cur; i++, cur = cur.parentElement) {
      if (getComputedStyle(cur).position === 'fixed') {
        box = cur;
        break;
      }
    }
    if (!(box instanceof HTMLElement)) return null;
    return { id: 'ctl:rovo', label: 'Rovo', node: box, containerNode: box, compact: true };
  } catch {
    return null;
  }
}

const SIDEBAR_PREFIX = 'work-item-layout.layout-sidebar.reorder-section.';
const HIDEABLE_SECTIONS: Record<string, string> = { dev: 'Development', automation: 'Automation' };

/** Forge app sections (titled only) plus the dev/automation sidebar sections. */
export function listWorkItemPanels(root: ParentNode): FieldMeta[] {
  const out: FieldMeta[] = [];
  try {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(W.appSection))) {
      try {
        const id = appIdFromTestid(el.getAttribute('data-testid') ?? '');
        const label = el.querySelector(W.appTitle)?.textContent?.trim();
        if (!id || !label) continue; // title not rendered yet: observer re-scans
        out.push({ id, label, node: el, containerNode: el, protected: false });
      } catch {
        /* skip */
      }
    }
    for (const el of Array.from(root.querySelectorAll<HTMLElement>(W.sidebarSection))) {
      const key = (el.getAttribute('data-testid') ?? '').slice(SIDEBAR_PREFIX.length);
      if (Object.hasOwn(HIDEABLE_SECTIONS, key)) out.push({ id: `sec:${key}`, label: HIDEABLE_SECTIONS[key], node: el, containerNode: el, protected: false });
    }
  } catch {
    /* never throws */
  }
  return out;
}

export function listWorkItemControls(root: ParentNode): FieldMeta[] {
  const out: FieldMeta[] = [];
  try {
    const btn = root.querySelector<HTMLElement>(W.agentsButton);
    if (btn) {
      const p = btn.parentElement;
      const box = p && p.querySelectorAll('button').length === 1 ? p : btn;
      out.push({ id: 'ctl:ai-agents', label: 'Agents', node: box, containerNode: box, compact: true });
    }
    const rovo = rovoControl(root);
    if (rovo) out.push(rovo);
  } catch {
    /* never throws */
  }
  return out;
}

/**
 * Apps section only. Section state in content-entry is keyed by data-testid, and the
 * pinned-fields-section groups share one testid (hiding one would hide all); `details` is
 * excluded too: its "Show more details" button reveals unrendered fields.
 */
export function listWorkItemSections(root: ParentNode): HTMLElement[] {
  try {
    return Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${SIDEBAR_PREFIX}apps"]`));
  } catch {
    return [];
  }
}
