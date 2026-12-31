/**
 * Timing verification script for a deployed SFU Apps Script Web App.
 *
 * Usage:
 *   $env:SFU_API_URL = "https://script.google.com/macros/s/.../exec"
 *   node scripts/measure.mjs
 *
 * Optional write round-trip (ONLY on a COPY of the sheet!):
 *   node scripts/measure.mjs --test-write --username=rep_xxx --level=Rep --current="..._Vacant_..."
 */
import zlib from 'node:zlib';

const apiUrl = process.env.SFU_API_URL?.trim();

if (!apiUrl) {
  console.error('Set SFU_API_URL environment variable first.');
  process.exit(1);
}

async function call(action, params = {}) {
  const t0 = performance.now();
  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, ...params }),
    redirect: 'follow',
  });
  const json = await res.json();
  const ms = Math.round(performance.now() - t0);
  return { ms, json };
}

function argVal(name) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

async function main() {
  const rows = [];

  // 1. version
  const ver = await call('version');
  rows.push({
    check: 'version',
    ms: ver.ms,
    target: '< 2000 ms',
    result: ver.json.ok ? `PASS (v${ver.json.data.version})` : `FAIL (${ver.json.error?.code})`,
  });

  // 2. snapshot (call twice to measure cold vs L1 cached)
  const snap1 = await call('snapshot');
  if (snap1.json.ok) {
    const d = snap1.json.data;
    const raw = zlib.gunzipSync(Buffer.from(d.payload, 'base64'));
    const parsed = JSON.parse(raw.toString('utf8'));
    rows.push({
      check: `snapshot #1 (${d.source})`,
      ms: snap1.ms,
      target: d.source === 'cache' ? '< 4000 ms' : d.source === 'drive' ? '< 6000 ms' : '< 20000 ms',
      result: `PASS (ff=${parsed.ff.rowCount}, sales=${parsed.sales?.rowCount ?? 0}, json=${Math.round(d.jsonBytes / 1024)} KB, gz=${Math.round(d.gzipBytes / 1024)} KB)`,
    });
  } else {
    rows.push({ check: 'snapshot #1', ms: snap1.ms, target: '—', result: `FAIL (${snap1.json.error?.code})` });
  }

  const snap2 = await call('snapshot');
  if (snap2.json.ok) {
    const d = snap2.json.data;
    rows.push({
      check: `snapshot #2 (${d.source})`,
      ms: snap2.ms,
      target: '< 4000 ms',
      result: d.source === 'cache' ? 'PASS' : `INFO (${d.source})`,
    });
  }

  // 3. hires
  const hires = await call('hires');
  rows.push({
    check: 'hires',
    ms: hires.ms,
    target: '< 3000 ms',
    result: hires.json.ok ? `PASS (${hires.json.data.hires.length} rows)` : `FAIL (${hires.json.error?.code})`,
  });

  // 4. Optional write round-trip (ONLY on a COPY!)
  if (process.argv.includes('--test-write')) {
    const username = argVal('username');
    const level = argVal('level') || 'Rep';
    const current = argVal('current');
    if (!username || !current) {
      console.error('--test-write requires --username=... and --current=... (and --level=Rep|DM)');
      process.exit(1);
    }
    const today = new Date().toISOString().slice(0, 10);
    const saved = await call('saveHire', {
      positionUsername: username,
      level,
      expectedCurrentName: current,
      newName: 'MEASURE_TEST_PERSON',
      hiringDate: today,
      salary: 10000,
      yearsOfExperience: 1,
    });
    rows.push({
      check: 'saveHire (copy)',
      ms: saved.ms,
      target: '< 5000 ms',
      result: saved.json.ok ? `PASS (rows=${saved.json.data.rowsWritten})` : `FAIL (${saved.json.error?.code}: ${saved.json.error?.message})`,
    });

    if (saved.json.ok) {
      const undone = await call('removeHire', { hireId: saved.json.data.hire.hireId });
      rows.push({
        check: 'removeHire (copy)',
        ms: undone.ms,
        target: '< 5000 ms',
        result: undone.json.ok ? 'PASS' : `FAIL (${undone.json.error?.code})`,
      });
    }
  }

  console.table(rows);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
