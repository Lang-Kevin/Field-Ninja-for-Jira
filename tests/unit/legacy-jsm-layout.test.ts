import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { listFields, listPanels, listControls, listMainPanels, withMainPanels } from '../../src/lib/field-registry';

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
    const seen: Element[] = [];
    for (const id of ['customfield_20004', 'components']) {
      const own = tid(`issue.views.field.select.common.select-inline-edit.${id}`);
      const f = fields.find((x) => x.containerNode.contains(own));
      if (f) seen.push(f.containerNode);
      expect(f, id).toBeDefined();
      expect(own.contains(f!.containerNode) || f!.containerNode.contains(own)).toBe(true);
      expect(f!.containerNode.contains(tid('issue.views.field.rich-text.customfield_20001'))).toBe(false);
    }
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
    expect(seen[0].contains(seen[1])).toBe(false);
    expect(seen[1].contains(seen[0])).toBe(false);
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
    // positive control: named non-app panel and Forge app panel are still listed
    expect(panels.some((m) => m.node === tid('sample-named-panel') && m.label === 'Sample named panel')).toBe(true);
    expect(panels.some((m) => m.id === 'app:app1/mod' && m.label === 'Sample app')).toBe(true);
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

describe('main-panel slot and foreign-field checks (synthetic DOMs)', () => {
  const REQ = 'servicedesk-request-details-panel.ui.reporter-and-channel';
  const pad = '<div></div>'.repeat(4);
  const all = () => [...listFields(document.body), ...listPanels(document.body), ...listControls(document.body)];

  it('narrow main-panel slot never swallows description or other fields (tab with 3 blocks)', () => {
    document.body.innerHTML = `<div>${pad}<div id="tab3">
      <div id="blk1"><div><div data-testid="${REQ}">Sample person</div></div></div>
      <div><div data-testid="issue.views.field.rich-text.description">Desc</div></div>
      <div><h2 data-testid="issue.views.issue-base.common.customfield_30001.label">Custom</h2><div data-testid="issue.views.field.rich-text.customfield_30001">v</div></div>
    </div><div></div></div>`;
    const desc = tid('issue.views.field.rich-text.description');
    const cf = tid('issue.views.field.rich-text.customfield_30001');
    const main = listMainPanels(document.body);
    expect(main).toHaveLength(1);
    expect(main[0].id).toBe('main:request-details');
    expect(main[0].containerNode.contains(desc)).toBe(false);
    expect(main[0].containerNode.contains(cf)).toBe(false);
    const merged = withMainPanels(all(), main);
    expect(merged.some((m) => m.id === 'id_customfield_30001')).toBe(true);
    expect(merged.some((m) => m.id !== 'main:request-details' && m.containerNode.contains(desc))).toBe(true);
  });

  it('listPanels keeps an anchor that listMainPanels rejects, exactly once', () => {
    // request anchor nests a similar-incidents anchor: both slots hold the other's anchor -> []
    document.body.innerHTML = `<div><div id="stack">${pad}<div id="x"><div data-testid="${REQ}">Sample person<div data-testid="smart-related-issues-panel.ui.similar-incidents.header">Similar</div></div></div></div></div>`;
    expect(listMainPanels(document.body)).toEqual([]);
    const anchor = tid(REQ);
    expect(listPanels(document.body).filter((m) => m.node === anchor)).toHaveLength(1);
  });

  const wrapper = (id: string, title: string) =>
    `<div data-testid="issue.views.field.select.common.select-inline-edit.${id}" data-component-selector="jira-issue-field-heading-field-wrapper"><div data-testid="issue-field-heading-styled-field-heading.${id}"><span>${title}</span></div><div><div>v</div></div></div>`;

  it('tokenless system select fields (Jira field wrapper) get separate containers despite a stray label', () => {
    document.body.innerHTML = `<div id="t5"><label>Stray</label><div>${wrapper('components', 'Components')}${wrapper('fixversions', 'Fix versions')}</div></div>`;
    const fields = listFields(document.body);
    const cs = ['components', 'fixversions'].map((id) => {
      const w = tid(`issue.views.field.select.common.select-inline-edit.${id}`);
      const f = fields.find((x) => x.containerNode.contains(w));
      expect(f, id).toBeDefined();
      return f!.containerNode;
    });
    expect(cs[0]).not.toBe(cs[1]);
    expect(cs[0].contains(cs[1])).toBe(false);
    expect(cs[1].contains(cs[0])).toBe(false);
  });

  it('a field identified only by id="customfield_N" is foreign to a neighbouring custom field', () => {
    document.body.innerHTML = `<div id="t9"><div id="p9"><div id="customfield_20009">Nine</div><h2 data-testid="issue.views.issue-base.common.customfield_20010.label">Ten</h2><div data-testid="issue.views.field.rich-text.customfield_20010">v</div></div></div>`;
    const fields = listFields(document.body);
    const a = fields.find((f) => f.id === 'id_customfield_20009')?.containerNode;
    const b = fields.find((f) => f.id === 'id_customfield_20010')?.containerNode;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(a).not.toBe(b);
    expect(a!.contains(b!)).toBe(false);
    expect(b!.contains(a!)).toBe(false);
  });
});
