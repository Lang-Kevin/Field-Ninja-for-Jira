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
        // outermost only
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
