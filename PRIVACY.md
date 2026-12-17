# Privacy Policy — Field Ninja for Jira

**Last updated: 2026-12-17**

Field Ninja for Jira does not collect, transmit, sell, or share any data. It
makes no network requests and has no analytics.

## What the extension stores

In `storage.sync` (the browser's extension storage):

- Your hidden-field preferences (which fields you have hidden, per site,
  project and Jira issue type).
- The list of site+project scopes you have activated with "Enable here".
- Your extension settings.

If you have browser sync turned on, the browser vendor syncs this data for
your own profile (Chrome Sync or Firefox Sync). It is never sent to any server
operated by us, because we don't run one.

In `storage.local` (stays on this device):

- A cache of field, tab and section names read from the Jira page, used only
  to list fields in the popup and options page.

Export files you create contain the site hostname and project keys.

## What the extension does NOT do

- No analytics, telemetry, or crash reporting.
- No third-party scripts or trackers.
- No account, sign-up, or login.
- No access to issue content, comments, attachments, or any Jira data beyond
  reading field, tab and section names and containers on the page to let you
  toggle their visibility.

## Where it runs

The content script loads on Jira Cloud pages matching these patterns, and
stays inert until you activate a site+project with "Enable here":

- `https://*.atlassian.net/browse/*`
- `https://*.atlassian.net/jira/*`
- `https://*.atlassian.net/issues*`

## Permissions

- `storage` — to save your preferences, activated scopes and settings, and
  the local name cache described above.
- `scripting` — to re-inject the extension's own bundled content script into
  already-open matching Jira tabs after install, update or activation. Only
  files shipped inside the extension are injected.
- Host access to `https://*.atlassian.net/*` — so the content script can run
  on the Jira Cloud pages above and adjust the visibility of elements
  already present in the page.
