import { getDocumentProxy } from 'unpdf';
import { parseGrids, type Grid, type ParseOptions, type V } from './parseReport';
import type { ParseResult } from './types';

/**
 * Reads a PDF report (usually the Google Sheet saved as PDF) by turning each page into rows and
 * cells from the text positions, then running the same reader as for Excel. Pictures inside the
 * PDF carry no text, so a PDF made only of screenshots gives no numbers.
 */

interface Item { str: string; x: number; y: number; w: number; h: number }

const MAX_PAGES = 60;

/** Text items on one page → rows (same line) → cells (split where the gap is wide). */
function pageRows(items: Item[]): V[][] {
  const sorted = items.filter((i) => i.str.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Item[][] = [];
  for (const it of sorted) {
    const line = lines[lines.length - 1];
    const tol = Math.max(2, Math.min(it.h || 8, 12) * 0.45);
    if (line && Math.abs(line[0].y - it.y) <= tol) line.push(it);
    else lines.push([it]);
  }
  const rows: V[][] = [];
  let lastY: number | null = null;
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    // a big vertical gap is a blank row, so tables stay apart
    const h = Math.max(...line.map((i) => i.h || 8));
    if (lastY != null && lastY - line[0].y > h * 2.2) rows.push([]);
    lastY = line[0].y;
    const cells: string[] = [];
    let end = -Infinity;
    for (const it of line) {
      const gap = it.x - end;
      const space = Math.max(1.5, (it.h || 8) * 0.3);
      if (cells.length && gap < space) cells[cells.length - 1] += (gap > (it.h || 8) * 0.15 ? ' ' : '') + it.str;
      else cells.push(it.str);
      end = it.x + it.w;
    }
    rows.push(cells.map((c) => c.replace(/\s+/g, ' ').trim()));
  }
  return rows;
}

export async function parsePdfReport(buf: Buffer, opts: ParseOptions = {}): Promise<ParseResult> {
  let grids: Grid[];
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    grids = [];
    for (let p = 1; p <= Math.min(pdf.numPages, MAX_PAGES); p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const items: Item[] = [];
      for (const raw of tc.items as unknown[]) {
        const it = raw as { str?: string; transform?: number[]; width?: number; height?: number };
        if (typeof it.str !== 'string' || !it.transform) continue;
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width ?? 0, h: it.height || Math.abs(it.transform[3]) || 8 });
      }
      grids.push({ name: `Page ${p}`, rows: pageRows(items) });
    }
    await pdf.cleanup?.();
  } catch (e) {
    if (process.env.DEBUG_PDF) console.error(e);
    return { report: null, errors: [{ sheet: 'File', message: 'This PDF could not be opened. It may be damaged or password protected.' }], warnings: [] };
  }
  return parseGrids(grids, opts, undefined, 'pdf');
}
