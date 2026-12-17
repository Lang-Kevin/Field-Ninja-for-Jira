import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { listFields, listPanels, listControls, listMainPanels } from '../../src/lib/field-registry';

beforeEach(() => {
  const html = fs.readFileSync(path.resolve(__dirname, '../fixtures/jira-jsm-legacy-main.html'), 'utf-8');
  document.body.innerHTML = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)![1];
});
afterEach(() => {
  document.body.innerHTML = '';
});

const q = (sel: string) => document.querySelector(sel)!;
const tid = (t: string) => q(`[data-testid="${t}"]`);

describe('legacy JSM main column', () => {
  it('fixture is the old layout', () => {
    expect(document.querySelector('[data-testid="work-item-layout.columns"]')).toBeNull();
  });

  it('gives each rich-text custom field its own container', () => {
    const fields = listFields(document.body);
    const ids = ['20001', '20002', '20003'];
    const containers = ids.map((n) => {
      const f = fields.find((x) => x.id === `id_customfield_${n}`);
      expect(f, n).toBeDefined();
      const c = f!.containerNode;
      expect(c).not.toBe(q('#tab'));
      expect(c.contains(tid(`issue.views.issue-base.common.customfield_${n}.label`))).toBe(true);
      expect(c.contains(tid(`issue.views.field.rich-text.customfield_${n}`))).toBe(true);
      expect(c.contains(tid('issue.views.field.rich-text.description'))).toBe(false);
      for (const m of ids.filter((x) => x !== n)) {
        expect(c.contains(tid(`issue.views.field.rich-text.customfield_${m}`))).toBe(false);
      }
      return c;
    });
    expect(new Set(containers).size).toBe(3);
  });

  it('gives main-column select fields their own container', () => {
    const fields = listFields(document.body);
    for (const id of ['customfield_20004', 'components']) {
      const own = tid(`issue.views.field.select.common.select-inline-edit.${id}`);
      const f = fields.find((x) => x.containerNode.contains(own));
      expect(f, id).toBeDefined();
      expect(own.contains(f!.containerNode) || f!.containerNode.contains(own)).toBe(true);
      expect(f!.containerNode.contains(tid('issue.views.field.rich-text.customfield_20001'))).toBe(false);
    }
  });

  it('keeps description in a container holding only the description', () => {
    const f = listFields(document.body).find((x) => x.containerNode.contains(tid('issue.views.field.rich-text.description')));
    expect(f).toBeDefined();
    expect(f!.containerNode.contains(tid('issue.views.field.rich-text.customfield_20001'))).toBe(false);
    expect(f!.containerNode).not.toBe(q('#tab'));
  });

  it('never returns the tab content or its ancestors as a container', () => {
    const tab = q('#tab');
    const all = [...listFields(document.body), ...listPanels(document.body), ...listControls(document.body), ...listMainPanels(document.body)];
    for (const m of all) expect(m.containerNode.contains(tab), m.label).toBe(false);
  });

  it('skips unnamed panel chrome and non-container elements', () => {
    const junk = [
      'servicedesk-request-details-panel.ui.reporter-and-channel.avatar',
      'servicedesk-request-details-panel.ui.reporter-and-channel.avatar--inner',
      'servicedesk-request-details-panel.ui.reporter-and-channel.avatar--image',
      'smart-related-issues-panel.ui.header.expander.expand-button',
      'issue-view-base.context.side-panel.container',
      'issue.views.issue-base.context.context-panel.back',
      'context-panel.header-breadcrumb',
    ].map(tid);
    const panels = listPanels(document.body);
    for (const m of panels) {
      expect(junk).not.toContain(m.node);
      expect(junk).not.toContain(m.containerNode);
      expect(m.label).not.toBe('unknown field');
    }
  });

  it('exposes the request details block as one main panel with a fixed label and stable id', () => {
    const anchor = tid('servicedesk-request-details-panel.ui.reporter-and-channel');
    const p = listMainPanels(document.body).filter((m) => m.node === anchor);
    expect(p).toHaveLength(1);
    expect(p[0].id).toBe('main:request-details');
    expect(p[0].label).toBe('Request details');
    expect(p[0].containerNode.contains(anchor)).toBe(true);
    expect(p[0].containerNode.contains(tid('issue.views.field.rich-text.description'))).toBe(false);
    expect(listPanels(document.body).some((m) => m.node === anchor)).toBe(false);
  });
});
