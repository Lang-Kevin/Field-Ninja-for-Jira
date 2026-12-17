// Tenant config shared by both e2e runners. Default is the seeded test tenant
// (tests/tenant.json); `--tenant=<path>` points at another file, e.g. the
// gitignored tests/tenant.local.json for a read-only run against an existing site.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const flag = process.argv.find((a) => a === '--tenant' || a.startsWith('--tenant='));
const rel = flag?.slice('--tenant='.length);
if (flag && !rel) throw new Error('use --tenant=<file> (one argument, with a value)');
const file = path.resolve(ROOT, rel ?? 'tests/tenant.json');

export const tenant = JSON.parse(fs.readFileSync(file, 'utf8'));

// auth.json holds the seeded tenant's credentials. Fail closed: a --tenant file
// must opt in with a real `"autoLogin": true`, so a typo never types them elsewhere.
export const autoLogin = flag ? tenant.autoLogin === true : tenant.autoLogin !== false;
