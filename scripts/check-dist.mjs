/**
 * Fails the build if dist/ contains:
 *  - any *.map source map file
 *  - any SFU access key pattern (sfuo_... / sfuv_...)
 *  - process.env.SFU_SHEET_ID (when provided locally)
 *  - real employee names sampled from local Data/*.xlsx (when present)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const DATA_DIR = path.resolve(process.cwd(), 'Data');

if (!fs.existsSync(DIST_DIR)) {
  console.error('check-dist: dist/ does not exist.');
  process.exit(1);
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(DIST_DIR);
const failures = [];

// 1. Source maps
const mapFiles = files.filter((f) => f.endsWith('.map'));
if (mapFiles.length > 0) {
  failures.push(`Source map files found in dist/: ${mapFiles.join(', ')}`);
}

// 2. Collect text bundle contents
const textFiles = files.filter((f) => /\.(js|mjs|css|html|json|txt)$/i.test(f));
const contents = textFiles.map((f) => ({
  file: path.relative(process.cwd(), f),
  text: fs.readFileSync(f, 'utf8'),
}));

// 3. Access key patterns
const keyRe = /\bsfu[ov]_[a-f0-9]{16,}\b/i;
for (const item of contents) {
  if (keyRe.test(item.text)) {
    failures.push(`Potential SFU access key found in ${item.file}`);
  }
}

// 4. Sheet ID (optional local env var)
const sheetId = process.env.SFU_SHEET_ID?.trim();
if (sheetId) {
  for (const item of contents) {
    if (item.text.includes(sheetId)) {
      failures.push(`Google Sheet ID (SFU_SHEET_ID) found in ${item.file}`);
    }
  }
}

// 5. Real employee names sampled from Data/*.xlsx if present locally
if (fs.existsSync(DATA_DIR)) {
  const xlsxFiles = fs
    .readdirSync(DATA_DIR)
    .filter((n) => /\.xlsx$/i.test(n) && /allocation/i.test(n));
  if (xlsxFiles.length > 0) {
    const XLSX = require('xlsx');
    const wb = XLSX.readFile(path.join(DATA_DIR, xlsxFiles[0]), { sheetRows: 400 });
    const sheet = wb.Sheets['FFAllocation'];
    if (sheet) {
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const header = rows[0] || [];
      const nameIdx = header.indexOf('Emp1Name');
      if (nameIdx >= 0) {
        const samples = new Set();
        for (let r = 1; r < rows.length && samples.size < 30; r++) {
          const val = String(rows[r]?.[nameIdx] ?? '').trim();
          if (val.length >= 12 && !/vac/i.test(val) && !/dummy|others/i.test(val)) {
            samples.add(val);
          }
        }
        for (const name of samples) {
          for (const item of contents) {
            if (item.text.includes(name)) {
              failures.push(`Real employee name from Data/ leaked into ${item.file}`);
              break;
            }
          }
        }
      }
    }
  }
}

if (failures.length > 0) {
  console.error('check-dist FAILED:');
  for (const msg of failures) console.error('  - ' + msg);
  process.exit(1);
}

console.log(`check-dist PASSED (${files.length} files checked, 0 maps, 0 secrets).`);
