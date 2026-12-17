/**
 * work-item-layout.test.ts
 *
 * The new Jira "work-item-layout" issue view, end to end through the built
 * extension: full-page scan, hiding by pref, section hiding, preview-panel
 * scoping (HR-12), legacy body inside the preview panel, and late app titles.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Page } from 'puppeteer';
import { launchExtension, type ExtensionTestContext } from './setup';

const TIMEOUT = 20000;
const GROUP = '[data-testid="work-item-dynamic-field-mapper.pinned-fields-section"]';
const DETAILS = '[data-testid="work-item-layout.layout-sidebar.reorder-section.details"]';

describe('work-item layout', () => {
  let ctx: ExtensionTestContext;
  beforeAll(async () => {
    ctx = await launchExtension();
  }, 30000);
  afterAll(async () => {
    await ctx.teardown();
  });

  async function open(url: string): Promise<Page> {
    const page = await ctx.browser.newPage();
    try {
      await page.goto(url, { waitUntil: 'networkidle0' });
      await page.waitForSelector('.jfv-field-toggle', { timeout: 5000 });
    } catch (e) {
      await page.close();
      throw e;
    }
    return page;
  }
  const previewUrl = (f: string) => `${ctx.fixtureServer.url}/issues?fixture=${f}&selectedIssue=DEV-1`;
  const toggleCount = (page: Page) => page.$$eval('.jfv-field-toggle', (b) => b.length);

  it('1. toggles every field row, panel and control, none in summary/status/linked items', async () => {
    const page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
    try {
      // 8 field rows + 3 panels (app-1, dev, automation) + 2 controls
      expect(await toggleCount(page)).toBe(13);
      const bad = await page.$$eval(
        '.jfv-field-toggle',
        (b) =>
          b.filter((t) =>
            t.closest(
              '[data-testid="work-item-layout.layout-header.summary-field-wrapper"], [data-testid^="issue.fields.status.common.ui.status-lozenge."], [data-testid="linked-work-items.linked-work-items"]',
            ),
          ).length,
      );
      expect(bad).toBe(0);
    } finally {
      await page.close();
    }
  }, TIMEOUT);

  it('2. a pre-seeded pref hides that row', async () => {
    const seed = await ctx.browser.newPage();
    await seed.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
    await seed.evaluate(() =>
      chrome.storage.sync.set({ 'jiraFieldVisibility:v4:localhost:TEST': { unknown: ['id_customfield_10001'] } }),
    );
    await seed.close();
    let page: Page | undefined;
    try {
      page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
      await page.waitForFunction(
        () => {
          // label-beside row: the anonymous parent of the state element is the container
          const row = document.querySelector('[data-testid="work-item-field.multi-select.customfield_10001.admin-pinned-field"]')?.parentElement;
          return !!row && getComputedStyle(row).display === 'none';
        },
        { timeout: 5000 },
      );
    } finally {
      await page?.close();
      const clean = await ctx.browser.newPage();
      await clean.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
      await clean.evaluate(() => chrome.storage.sync.remove('jiraFieldVisibility:v4:localhost:TEST'));
      await clean.close();
    }
  }, TIMEOUT);

  it('2a. a hidden label-beside row hides its label too; neighbours stay visible', async () => {
    const seed = await ctx.browser.newPage();
    await seed.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
    await seed.evaluate(() =>
      chrome.storage.sync.set({ 'jiraFieldVisibility:v4:localhost:TEST': { unknown: ['id_customfield_10001'] } }),
    );
    await seed.close();
    let page: Page | undefined;
    try {
      page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
      const label = '[data-testid="work-item-field.multi-select.customfield_10001.label"]';
      await page.waitForFunction(
        (l) => {
          const row = document.querySelector(l)?.parentElement?.parentElement;
          return !!row && getComputedStyle(row).display === 'none';
        },
        { timeout: 5000 },
        label,
      );
      expect(await page.$eval(label, (e) => (e as HTMLElement).offsetParent)).toBeNull();
      const vis = (id: string) => page!.$eval(`[data-testid$=".${id}.label"]`, (e) => (e as HTMLElement).offsetParent !== null);
      expect(await vis('reporter')).toBe(true);
      expect(await vis('duedate')).toBe(true);
    } finally {
      await page?.close();
      const clean = await ctx.browser.newPage();
      await clean.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
      await clean.evaluate(() => chrome.storage.sync.remove('jiraFieldVisibility:v4:localhost:TEST'));
      await clean.close();
    }
  }, TIMEOUT);

  it('2b. hiding the titled app hides only its section; the apps wrapper and the untitled app stay', async () => {
    const seed = await ctx.browser.newPage();
    await seed.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
    await seed.evaluate(() =>
      chrome.storage.sync.set({ 'jiraFieldVisibility:v4:localhost:TEST': { unknown: ['app:app-1/mod-a'] } }),
    );
    await seed.close();
    let page: Page | undefined;
    try {
      page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
      const app = (n: number) => `section[data-testid$="extension/app-${n}/env-${n}/static/mod-${n === 1 ? 'a' : 'b'}"]`;
      await page.waitForFunction((s) => getComputedStyle(document.querySelector(s)!).display === 'none', { timeout: 5000 }, app(1));
      await new Promise((r) => setTimeout(r, 600));
      const d = (sel: string) => page!.$eval(sel, (e) => getComputedStyle(e).display);
      expect(await d(app(2))).not.toBe('none');
      expect(await d('[data-testid="work-item-layout.layout-sidebar.reorder-section.apps"]')).not.toBe('none');
    } finally {
      await page?.close();
      const clean = await ctx.browser.newPage();
      await clean.goto(`chrome-extension://${ctx.extensionId}/popup.html`);
      await clean.evaluate(() => chrome.storage.sync.remove('jiraFieldVisibility:v4:localhost:TEST'));
      await clean.close();
    }
  }, TIMEOUT);

  it('3. hiding every row of the second group leaves the first group, both groups and details visible', async () => {
    const page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
    try {
      await page.evaluate((sel) => {
        const g = document.querySelectorAll(sel)[1];
        for (const b of Array.from(g.querySelectorAll<HTMLButtonElement>('.jfv-field-toggle'))) b.click();
      }, GROUP);
      const d = (sel: string) => page.$$eval(sel, (els) => els.map((e) => getComputedStyle(e).display));
      const row = '[data-testid="work-item-field.number.customfield_10002.unpinned-field"]';
      await page.waitForFunction((r) => getComputedStyle(document.querySelector(r)!).display === 'none', { timeout: 5000 }, row);
      await new Promise((r) => setTimeout(r, 600));
      expect(await d(row)).toEqual(['none']);
      for (const id of ['reporter.admin-pinned-field', 'duedate.admin-pinned-field', 'customfield_10001.admin-pinned-field']) {
        const got = await d(`[data-testid$=".${id}"]`);
        expect(got).toHaveLength(1);
        expect(got).not.toContain('none');
      }
      expect(await d(GROUP)).toEqual(['block', 'block']);
      expect(await d(DETAILS)).not.toContain('none');
    } finally {
      await page.close();
    }
  }, TIMEOUT);

  it('4. preview panel: decoy rows outside the panel get no toggle', async () => {
    const page = await open(previewUrl('jira-work-item-preview.html'));
    try {
      expect(await toggleCount(page)).toBe(13);
      const outside = await page.$$eval(
        '.jfv-field-toggle',
        (b) => b.filter((t) => !t.closest('[data-testid="preview-panels.preview-panel"]')).length,
      );
      expect(outside).toBe(0);
    } finally {
      await page.close();
    }
  }, TIMEOUT);

  it('5. preview panel with the old layout body: the legacy field gets a toggle', async () => {
    const page = await open(previewUrl('jira-work-item-preview-legacy.html'));
    try {
      expect(await toggleCount(page)).toBe(1);
      expect(await page.$('[aria-label="Hide Assignee field"]')).not.toBeNull();
    } finally {
      await page.close();
    }
  }, TIMEOUT);

  it('6. the user-pinned row gets a toggle', async () => {
    const page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
    try {
      const n = await page.$$eval('[aria-label="Hide Field F field"]', (b) => b.length);
      expect(n).toBe(1);
    } finally {
      await page.close();
    }
  }, TIMEOUT);

  it('7. the untitled app section gets a toggle once its title appears', async () => {
    const page = await open(ctx.fixtureUrl('jira-work-item-full.html'));
    try {
      expect(await page.$('[aria-label="Hide App B field"]')).toBeNull();
      await page.evaluate(() => {
        const t = document.querySelectorAll('[data-testid="issue-view-layout-group.context-panel-app-title"]')[1];
        t.textContent = 'App B';
      });
      await page.waitForSelector('[aria-label="Hide App B field"]', { timeout: 5000 });
    } finally {
      await page.close();
    }
  }, TIMEOUT);
});
