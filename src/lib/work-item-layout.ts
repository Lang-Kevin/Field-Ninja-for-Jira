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

const SUB_PARTS = new Set(['label', 'value-container', 'tag-group', 'trailing-actions', 'label-reveal']);
const MAX_UP = 6;

function fieldParts(el: Element): string[] | null {
  const tid = el.getAttribute('data-testid') ?? '';
  const p = tid.split('.');
  return p.length === 4 && tid.startsWith(PREFIX) ? p : null;
}

/**
 * One FieldMeta per field, found from its label (`work-item-field.<type>.<id>.label`). The state
 * element S (`P.<state>`, holds `P.value-container`) is `node`; the container is the nearest
 * ancestor-or-self of the label that is or contains S: S itself (label inside) or the anonymous
 * row (label in a preceding sibling branch). If that row also holds another field's label it is
 * too wide, so S is used instead (the label stays visible, nothing foreign is hidden).
 */
export function listWorkItemFields(root: ParentNode): FieldMeta[] {
  const out: FieldMeta[] = [];
  try {
    const all = Array.from(root.querySelectorAll<HTMLElement>(W.fieldRowPrefix)).filter((el) => !el.closest(W.linkedItems));
    const labels = all.filter((el) => fieldParts(el)?.[3] === 'label');
    const seen = new Set<HTMLElement>();
    for (const labelEl of labels) {
      try {
        const parts = fieldParts(labelEl)!;
        const P = parts.slice(0, 3).join('.');
        const fieldId = parts[2];
        const S = all.find((el) => {
          const p = fieldParts(el);
          return !!p && el.getAttribute('data-testid')!.startsWith(`${P}.`) && !SUB_PARTS.has(p[3]) && el.querySelector(`[data-testid="${P}.value-container"]`) !== null;
        });
        if (!S) continue;
        let container: HTMLElement | null = null;
        let cur = labelEl.parentElement;
        for (let i = 0; i < MAX_UP && cur && cur !== root && (root as Node).contains(cur); i++, cur = cur.parentElement) {
          if (cur === S || cur.contains(S)) {
            container = cur;
            break;
          }
        }
        if (!container) continue;
        const foreign = labels.some((l) => !l.getAttribute('data-testid')!.startsWith(`${P}.`) && container!.contains(l));
        if (foreign) container = S;
        if (seen.has(container)) continue;
        seen.add(container);
        const clone = labelEl.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.jfv-field-toggle').forEach((t) => t.remove());
        out.push({
          id: /^customfield_\d+$/.test(fieldId) ? `id_${fieldId}` : `fld:${fieldId}`,
          label: clone.textContent?.trim() || fieldId,
          node: S,
          containerNode: container,
          protected: fieldId === 'summary' || fieldId === 'status',
        });
      } catch {
        /* skip label */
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
      const box = p && p.querySelectorAll('button:not(.jfv-field-toggle)').length === 1 ? p : btn;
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
 * No section auto-hide on the new layout. Section state in content-entry is keyed by
 * data-testid; field groups share one test id, and auto-hiding the Apps section when every
 * *titled* app is hidden would also hide an app whose title has not rendered yet, which the
 * user never hid.
 */
export function listWorkItemSections(_root: ParentNode): HTMLElement[] {
  return [];
}
