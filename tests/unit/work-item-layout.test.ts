import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isWorkItemLayout, listWorkItemFields, listWorkItemPanels, listWorkItemControls, listWorkItemSections } from '../../src/lib/work-item-layout';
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
      'id_customfield_10005', 'id_customfield_10006',
    ]);
  });
  it('label inside (variant A): container is the state element', () => {
    const m = listWorkItemFields(document).find((x) => x.id === 'fld:duedate')!;
    expect(m.containerNode).toBe(m.node);
    expect(m.containerNode.getAttribute('data-testid')).toBe('work-item-field.date.duedate.admin-pinned-field');
  });
  it('label beside (variant B): container is the anonymous row', () => {
    const m = listWorkItemFields(document).find((x) => x.id === 'fld:reporter')!;
    const label = document.querySelector('[data-testid="work-item-field.user.reporter.label"]')!;
    expect(m.node.getAttribute('data-testid')).toBe('work-item-field.user.reporter.admin-pinned-field');
    expect(m.containerNode.getAttribute('data-testid')).toBeNull();
    expect(m.containerNode.contains(label)).toBe(true);
    expect(m.containerNode.contains(m.node)).toBe(true);
    expect(m.containerNode.querySelectorAll('label')).toHaveLength(1);
  });
  it('too-wide row (two fields share one parent): each uses its own state element', () => {
    const f = listWorkItemFields(document);
    const a = f.find((x) => x.id === 'id_customfield_10005')!;
    const b = f.find((x) => x.id === 'id_customfield_10006')!;
    expect(a.containerNode).toBe(a.node);
    expect(b.containerNode).toBe(b.node);
    expect(a.containerNode).not.toBe(b.containerNode);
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
    expect(listWorkItemFields(document)).toHaveLength(8); // label-reveal and other sub-parts are not fields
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
    const p = listWorkItemPanels(document);
    expect(p.find((m) => m.id === 'sec:dev')!.label).toBe('Development');
    expect(p.find((m) => m.id === 'sec:automation')!.label).toBe('Automation');
  });
  it('controls: agents and rovo, compact, legacy ids', () => {
    const c = listWorkItemControls(document);
    expect(c.map((m) => m.id).sort()).toEqual(['ctl:ai-agents', 'ctl:rovo']);
    expect(c.every((m) => m.compact)).toBe(true);
    const rovoBtn = document.querySelector('[data-testid="platform-ai-button"]')!;
    const agentsBtn = document.querySelector('[data-testid="work-item-agents-button.button"]')!;
    expect(c.find((m) => m.id === 'ctl:rovo')!.containerNode).toBe(rovoBtn.parentElement);
    expect(c.find((m) => m.id === 'ctl:ai-agents')!.containerNode).toBe(agentsBtn.parentElement);
  });
  it('our own toggle inside the Agents container does not flip it to the button', () => {
    const before = listWorkItemControls(document).find((m) => m.id === 'ctl:ai-agents')!.containerNode;
    const tgl = document.createElement('button');
    tgl.className = 'jfv-field-toggle';
    before.appendChild(tgl);
    expect(listWorkItemControls(document).find((m) => m.id === 'ctl:ai-agents')!.containerNode).toBe(before);
    expect(before.tagName).not.toBe('BUTTON');
  });
  it('no section auto-hide on the new layout', () => {
    expect(listWorkItemSections(document)).toEqual([]);
  });
  it('field rows inside linked items are ignored', () => {
    expect(document.querySelector('[data-testid="linked-work-items.linked-work-items"] [data-testid$="customfield_10009.label"]')).not.toBeNull();
    expect(listWorkItemFields(document).some((m) => m.id === 'id_customfield_10009')).toBe(false);
  });
});
