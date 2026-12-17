import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { getIssueType, getIssueRoot, watchIssueContext, isEligibleUrl } from '../../src/lib/jira-context-resolver';
import { listFields } from '../../src/lib/field-registry';

function setLocation(pathname: string, search = ''): void {
  window.location.href = `https://example.atlassian.net${pathname}${search}`;
}

function loadFixtureIntoDom(fileName: string): void {
  const html = fs.readFileSync(path.resolve(__dirname, '../fixtures', fileName), 'utf-8');
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  document.body.innerHTML = bodyMatch ? bodyMatch[1] : html;
}

afterEach(() => {
  window.location.href = 'https://example.atlassian.net/';
  document.body.innerHTML = '';
});

describe('getIssueType issue-key resolution', () => {
  it('matches the issue key from /browse/ path', () => {
    setLocation('/browse/ABC-123');

    const ctx = getIssueType();

    expect(ctx.issueKey).toBe('ABC-123');
  });

  it('falls back to the selectedIssue query param on board/backlog pages', () => {
    setLocation('/jira/software/c/projects/DEV/boards/2040/backlog', '?selectedIssue=DEV-99144');

    const ctx = getIssueType();

    expect(ctx.issueKey).toBe('DEV-99144');
  });

  it('rejects an invalid selectedIssue query param value', () => {
    setLocation('/jira/software/c/projects/DEV/boards/2040/backlog', '?selectedIssue=not-a-valid-key!!');

    const ctx = getIssueType();

    expect(ctx.issueKey).toBeNull();
  });
});

describe('projectKey derivation (S3)', () => {
  it('extracts projectKey from a /browse/ issue key', () => {
    setLocation('/browse/CSM-12');
    const ctx = getIssueType();
    expect(ctx.projectKey).toBe('CSM');
    expect(ctx.issueKey).toBe('CSM-12');
  });

  it('extracts projectKey from ?selectedIssue= (board panel)', () => {
    setLocation('/jira/software/c/projects/ITSM/boards/1', '?selectedIssue=ITSM-9');
    const ctx = getIssueType();
    expect(ctx.projectKey).toBe('ITSM');
    expect(ctx.issueKey).toBe('ITSM-9');
  });

  it('returns null projectKey when no issue is present', () => {
    setLocation('/jira/software/c/projects/DEV/boards/2040');
    const ctx = getIssueType();
    expect(ctx.projectKey).toBeNull();
    expect(ctx.issueKey).toBeNull();
  });

  it('extracts projectKey and issueKey from ?selectedIssue= on the /issues navigator view', () => {
    setLocation('/issues', '?jql=project%20%3D%20CSM&selectedIssue=CSM-34153');
    const ctx = getIssueType();
    expect(ctx.projectKey).toBe('CSM');
    expect(ctx.issueKey).toBe('CSM-34153');
  });
});

describe('watchIssueContext composite change-detection (S3)', () => {
  it('fires the callback when projectKey changes even if issueTypeId is the same', async () => {
    // Start on CSM project — no issue open yet so first poll sets baseline.
    setLocation('/browse/CSM-1');
    const cb = vi.fn();
    const stop = watchIssueContext(cb);

    // Navigate to a different project (same issueType will resolve to 'unknown' in both cases).
    setLocation('/browse/ITSM-2');

    // Real timers: wait for at least one interval tick (300ms) + debounce (300ms) + margin.
    // Using real timers avoids the fake-timer starvation where the 300ms setInterval
    // always resets the 300ms debounce at the same tick.
    await new Promise<void>(r => setTimeout(r, 800));

    stop();
    expect(cb).toHaveBeenCalled();
    const lastCtx = cb.mock.calls[cb.mock.calls.length - 1][0];
    expect(lastCtx.projectKey).toBe('ITSM');
  }, 5000);

  it(
    'keeps re-resolving and fires the real issueTypeId once the modal data-testid lands AFTER the pushState, with no further href change (regression guard for the late-testid race)',
    async () => {
      // Bare board URL: no selectedIssue, no issue open.
      setLocation('/jira/software/c/projects/DEV/boards/2040', '?quickFilters=1');
      const cb = vi.fn();
      const stop = watchIssueContext(cb);

      // No href change yet and no issue open — watchIssueContext's
      // unchanged-href guard means it never even calls the callback here.
      await new Promise<void>((r) => setTimeout(r, 800));
      expect(cb).not.toHaveBeenCalled();

      // Simulate the pushState that opens the issue panel: URL gains
      // ?selectedIssue=, but the modal's identifying data-testid hasn't
      // landed yet (mirrors real Jira: the modal node mounts before the
      // testid attribute is set in a later async mutation).
      setLocation('/jira/software/c/projects/DEV/boards/2040', '?selectedIssue=DEV-119113');
      const modal = document.createElement('div');
      modal.setAttribute('data-testid', 'some-other-modal');
      modal.innerHTML =
        '<button data-testid="issue-view-foundation.noneditable-issue-type.button" aria-label="Story" title="Story"></button>';
      document.body.appendChild(modal);

      await new Promise<void>((r) => setTimeout(r, 1500));
      const pending = cb.mock.calls[cb.mock.calls.length - 1]?.[0];
      expect(pending?.issueTypeId).toBe('unknown');

      // The testid lands later — no further location change at all.
      modal.setAttribute('data-testid', 'issue.views.issue-details.issue-modal.modal-dialog');

      await new Promise<void>((r) => setTimeout(r, 1500));
      stop();

      const resolved = cb.mock.calls[cb.mock.calls.length - 1]?.[0];
      expect(resolved?.issueTypeId).toBe('story');
      expect(resolved?.issueKey).toBe('DEV-119113');
    },
    8000,
  );
});

describe('isEligibleUrl', () => {
  it('accepts a /browse/ issue URL', () => {
    expect(isEligibleUrl('https://acme.atlassian.net/browse/A-1')).toBe(true);
  });

  it('accepts a /jira/ board URL', () => {
    expect(isEligibleUrl('https://acme.atlassian.net/jira/software/projects/ABC/boards/1')).toBe(true);
  });

  it('accepts an /issues navigator URL with selectedIssue', () => {
    expect(
      isEligibleUrl('https://x.atlassian.net/issues?jql=project%20%3D%20CSM&selectedIssue=CSM-34153'),
    ).toBe(true);
  });

  it('accepts a plain /issues URL', () => {
    expect(isEligibleUrl('https://x.atlassian.net/issues')).toBe(true);
  });

  it('rejects a non-jira path on an atlassian.net host', () => {
    expect(isEligibleUrl('https://acme.atlassian.net/wiki/x')).toBe(false);
  });

  it('rejects an /issues-prefixed path that is not the navigator', () => {
    expect(isEligibleUrl('https://x.atlassian.net/issuesfoo')).toBe(false);
  });

  it('accepts /issues/ with a trailing slash', () => {
    expect(isEligibleUrl('https://x.atlassian.net/issues/')).toBe(true);
  });

  it('rejects a suffix-spoofed host', () => {
    expect(isEligibleUrl('https://evilatlassian.net/browse/A-1')).toBe(false);
  });

  it('rejects an unrelated host', () => {
    expect(isEligibleUrl('https://evil.com/browse/A-1')).toBe(false);
  });

  it('rejects undefined', () => {
    expect(isEligibleUrl(undefined)).toBe(false);
  });

  it('rejects an unparseable string', () => {
    expect(isEligibleUrl('not a url')).toBe(false);
  });
});

describe('host on IssueContext', () => {
  it('returns a lowercased host', () => {
    setLocation('/browse/ABC-123');
    expect(getIssueType().host).toBe('example.atlassian.net');
  });
});

describe('projectKey path fallback (no issueKey)', () => {
  it('derives projectKey from the path when issueKey is null', () => {
    setLocation('/jira/software/projects/ABC/boards/1');
    const ctx = getIssueType();
    expect(ctx.issueKey).toBeNull();
    expect(ctx.projectKey).toBe('ABC');
  });
});

describe('board detail-panel scoping', () => {
  it('reads the panel issue type, not a board card behind it', () => {
    loadFixtureIntoDom('jira-board-panel.html');
    setLocation('/jira/software/c/projects/DEV/boards/2040', '?selectedIssue=DEV-119113');

    expect(getIssueType().issueTypeId).toBe('story');
  });

  it('scopes getIssueRoot to the detail panel on a board, and to document on /browse/', () => {
    loadFixtureIntoDom('jira-board-panel.html');

    setLocation('/jira/software/c/projects/DEV/boards/2040', '?selectedIssue=DEV-119113');
    const root = getIssueRoot();
    expect((root as Element).getAttribute?.('data-testid')).toBe(
      'issue.views.issue-details.issue-modal.modal-dialog'
    );
    // Panel fields are in scope; board-card fields (Priority/Assignee) are not.
    const labels = listFields(root).map((f) => f.label);
    expect(labels).toContain('Labels');
    expect(labels).not.toContain('Priority');
    expect(labels).not.toContain('Assignee');

    setLocation('/browse/DEV-119113');
    expect(getIssueRoot()).toBe(document);
  });

  it('returns an empty scope while the panel has not rendered yet', () => {
    document.body.innerHTML = '<div data-testid="platform-board-kit.ui.column"></div>';
    setLocation('/jira/software/c/projects/DEV/boards/2040', '?selectedIssue=DEV-119113');

    expect(listFields(getIssueRoot())).toHaveLength(0);
  });

  it('returns an empty scan root for a bare board URL (no selectedIssue, no /browse/) — regression guard for board-card leak', () => {
    // Board cards render issue-type icons and fields in the DOM, but no issue is
    // open. getIssueRoot() must NOT return document here; it must return an empty
    // fragment so listFields() finds nothing and the eye-icon UI stays off the board.
    document.body.innerHTML = '<div data-testid="platform-board-kit.ui.column"><span class="field">Priority</span></div>';
    setLocation('/jira/software/c/projects/DEV/boards/2040');

    const root = getIssueRoot();

    expect(root.querySelectorAll('*')).toHaveLength(0);
  });

  it('scopes getIssueRoot to the issue-layout container on the /issues navigator (no modal exists there) — regression guard', () => {
    document.body.innerHTML =
      '<div data-testid="issue.views.issue-details.issue-layout.issue-layout"><span>Labels</span></div>';
    setLocation('/issues', '?jql=project%20%3D%20DEMO&selectedIssue=DEMO-1');

    const root = getIssueRoot();

    expect((root as Element).getAttribute?.('data-testid')).toBe(
      'issue.views.issue-details.issue-layout.issue-layout'
    );
    expect(root).not.toBe(document);
  });

  it('prefers the board modal over the issue-layout container when both are present', () => {
    document.body.innerHTML =
      '<div data-testid="issue.views.issue-details.issue-modal.modal-dialog">' +
      '<div data-testid="issue.views.issue-details.issue-layout.issue-layout"><span>Labels</span></div>' +
      '</div>';
    setLocation('/jira/software/c/projects/DEV/boards/2040', '?selectedIssue=DEV-119113');

    const root = getIssueRoot();

    expect((root as Element).getAttribute?.('data-testid')).toBe(
      'issue.views.issue-details.issue-modal.modal-dialog'
    );
  });
});

describe('preview-panel root', () => {
  const PANEL = 'preview-panels.preview-panel';
  it.each([
    ['/issues', '?selectedIssue=ABC-1'],
    ['/jira/software/c/projects/ABC/boards/1', '?selectedIssue=ABC-1'],
  ])('scopes %s to the preview panel', (p, q) => {
    loadFixtureIntoDom('jira-work-item-preview.html');
    setLocation(p, q);
    const root = getIssueRoot() as Element;
    expect(root.getAttribute('data-testid')).toBe(PANEL);
    expect(listFields(root)).toHaveLength(8);
  });

  it('is an empty fragment without the panel, and document on /browse/', () => {
    document.body.innerHTML = '<div data-testid="platform-board-kit.ui.column"></div>';
    setLocation('/issues', '?selectedIssue=ABC-1');
    expect(getIssueRoot()).toBeInstanceOf(DocumentFragment);
    expect(getIssueRoot().querySelectorAll('*')).toHaveLength(0);
    setLocation('/jira/browse/ABC-1');
    expect(getIssueRoot()).toBe(document);
  });

  it('prefers the modal over the preview panel when both exist', () => {
    document.body.innerHTML =
      '<div data-testid="issue.views.issue-details.issue-modal.modal-dialog"><section data-testid="preview-panels.preview-panel"></section></div>';
    setLocation('/issues', '?selectedIssue=ABC-1');
    expect((getIssueRoot() as Element).getAttribute('data-testid')).toBe('issue.views.issue-details.issue-modal.modal-dialog');
  });

  it('scopes the work-item modal (narrow window) to its section, not the blanket/positioner', () => {
    loadFixtureIntoDom('jira-work-item-preview.html');
    setLocation('/issues', '?selectedIssue=ABC-1');
    const previewCount = listFields(getIssueRoot() as Element).length;
    loadFixtureIntoDom('jira-work-item-modal.html');
    const root = getIssueRoot() as Element;
    expect(root.tagName).toBe('SECTION');
    expect(root.getAttribute('data-testid')).toBe('work-item-modal.modal-dialog');
    const fields = listFields(root);
    expect(fields).toHaveLength(previewCount);
    expect(fields.every((f) => root.contains(f.containerNode))).toBe(true);
  });

  it('keeps the narrower issue-layout root for an old-layout body inside the preview and still scans the legacy field', () => {
    loadFixtureIntoDom('jira-work-item-preview-legacy.html');
    setLocation('/issues', '?selectedIssue=ABC-1');
    const root = getIssueRoot() as Element;
    expect(root.getAttribute('data-testid')).toContain('issue-details.issue-layout');
    expect(listFields(root)).toHaveLength(1);
  });
});
