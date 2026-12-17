import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isWorkItemLayout, listWorkItemFields } from '../../src/lib/work-item-layout';
import { JIRA_SELECTORS } from '../../src/lib/jira-selectors';
import { validateExport, EXPORT_FORMAT } from '../../src/lib/export-schema';

beforeEach(() => {
  const html = fs.readFileSync(path.resolve(__dirname, '../fixtures/jira-work-item-full.html'), 'utf-8');
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)![1];
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('work-item-layout scanner', () => {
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
    for (const sel of [JIRA_SELECTORS.workItem.summary, JIRA_SELECTORS.workItem.statusLozenge, JIRA_SELECTORS.workItem.linkedItems]) {
      expect(document.querySelectorAll(sel).length).toBeGreaterThan(0);
      for (const el of Array.from(document.querySelectorAll(sel))) expect(nodes.some((n) => n === el || el.contains(n) || n.contains(el))).toBe(false);
    }
  });
  it('ignores label/value/tag/trailing/drag-handle sub-elements', () => {
    expect(listWorkItemFields(document)).toHaveLength(6);
  });
  it('ids pass export validation', () => {
    const ids = listWorkItemFields(document).map((m) => m.id);
    const r = validateExport({
      format: EXPORT_FORMAT,
      version: 1,
      prefs: { 'example.atlassian.net:PROJ': { '10001': ids } },
      activations: [],
    });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.prefs['example.atlassian.net:PROJ']['10001']).toEqual(ids);
  });
});
