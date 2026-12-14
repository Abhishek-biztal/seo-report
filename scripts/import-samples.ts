/**
 * Parse the sample Excel files with the real uploader code and write the demo data store.
 * Run: npm run import:samples
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseReport } from '../src/lib/parseReport';

const root = join(__dirname, '..');
const samples = ['Grafdoer_2026-11.xlsx', 'Grafdoer_2026-12.xlsx'];

async function main() {
  const months: Record<string, unknown> = {};
  for (const f of samples) {
    const res = await parseReport(readFileSync(join(root, 'samples', f)));
    console.log(f, 'errors', res.errors.length, 'warnings', res.warnings.length);
    res.errors.forEach((e) => console.log('  ERR', e.sheet, e.cell ?? '', e.message));
    res.warnings.slice(0, 5).forEach((e) => console.log('  warn', e.sheet, e.cell ?? '', e.message));
    if (res.report) months[res.report.info.reportMonth] = res.report;
  }
  const client = {
    id: 'grafdoer',
    name: 'Grafdoer',
    website: 'https://grafdoer.com/',
    shareToken: 'grafdoer-demo-7k2p9x',
  };
  mkdirSync(join(root, 'data', 'demo'), { recursive: true });
  writeFileSync(join(root, 'data', 'demo', 'grafdoer.json'), JSON.stringify({ client, months }));
  console.log('months', Object.keys(months));
}
main();
