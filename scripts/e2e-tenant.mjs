// Tenant config shared by both e2e runners. Default is the gitignored
// tests/tenant.local.json (template: tests/tenant.example.json);
// `--tenant=<path>` points at another file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const flag = process.argv.find((a) => a === '--tenant' || a.startsWith('--tenant='));
const rel = flag?.slice('--tenant='.length);
if (flag && !rel) throw new Error('use --tenant=<file> (one argument, with a value)');
const file = path.resolve(ROOT, rel ?? 'tests/tenant.local.json');
if (!fs.existsSync(file)) {
  throw new Error(`tenant file ${file} not found: copy tests/tenant.example.json to tests/tenant.local.json and fill it in (or pass --tenant=<file>)`);
}

let parsed;
try {
  parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
} catch (e) {
  throw new Error(`tenant file ${file} is not valid JSON: ${e.message}`);
}
if (typeof parsed?.host !== 'string' || !parsed.host) {
  throw new Error(`tenant file ${file} needs a non-empty string "host"`);
}
export const tenant = parsed;

// auth.json holds login credentials. Fail closed: the tenant file must opt in
// with a real `"autoLogin": true`, so a typo never types them elsewhere.
export const autoLogin = tenant.autoLogin === true;
