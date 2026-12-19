import 'server-only';
import JSZip from 'jszip';
import type { AssetSource } from './store';

/**
 * Pulls the screenshots out of an .xlsx file (Google Search Console, Google Analytics, Clarity …)
 * and works out which tool each one is from, using the name of the sheet it sits on.
 *
 * Handles both kinds of picture a sheet can hold:
 *  - pictures floating over the cells (Insert → Image → over cells), stored as drawings
 *  - pictures placed inside a cell (Insert → Image → in cell / Excel "Place in cell"), stored as rich values
 * Anything that cannot be tied to a sheet is still kept, as "other".
 */

export interface SheetImage {
  source: AssetSource;
  title: string;
  mime: string;
  data: Buffer;
  sort: number;
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const MAX_IMAGES = 60;
const MIN_BYTES = 3 * 1024; // skips tiny icons
const MIN_W = 360, MIN_H = 160; // logos and icons are smaller than a real screenshot

/** 'gsc' | 'ga' | 'clarity' when the text names one of the tools, else null */
export function toolIn(text: string): AssetSource | null {
  const s = text.toLowerCase();
  if (/clarity/.test(s)) return 'clarity';
  if (/(\bgsc\b|search\s*console|webmaster|ai\s*overview|\baio\b)/.test(s)) return 'gsc';
  if (/(\bga\s*4?\b|google\s*analytics|\banalytics\b)/.test(s)) return 'ga';
  return null;
}
export const sourceFor = (sheet: string): AssetSource => toolIn(sheet) ?? 'other';

/** pixel size from the file header (PNG, JPEG, GIF); null when unknown */
function imageSize(b: Buffer): { w: number; h: number } | null {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}
const unxml = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const attrs = (tag: string) => Object.fromEntries([...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

/** resolves "../media/image1.png" against "xl/drawings/" */
function resolve(baseDir: string, target: string) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseDir.split('/').filter(Boolean);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

async function rels(zip: JSZip, relsPath: string): Promise<Record<string, string>> {
  const xml = await zip.file(relsPath)?.async('string');
  if (!xml) return {};
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (a.Id && a.Target && a.TargetMode !== 'External') out[a.Id] = a.Target;
  }
  return out;
}

export async function extractImages(buf: Buffer): Promise<SheetImage[]> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(buf); } catch { return []; }

  // sheet name -> sheet xml path, in workbook order
  const wbXml = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  const wbRels = await rels(zip, 'xl/_rels/workbook.xml.rels');
  const sheets = [...wbXml.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const a = attrs(m[0]);
    const target = wbRels[a['r:id']];
    return { name: (a.name ?? '').replace(/&amp;/g, '&').replace(/&apos;/g, "'").replace(/&quot;/g, '"'), path: target ? resolve('xl', target) : '' };
  }).filter((s) => s.path);

  type Found = { media: string; sheet: string; order: number; tool: AssetSource | null; label: string };
  const found: Found[] = [];
  const seen = new Set<string>();
  const add = (f: Found) => { if (!seen.has(f.media + '|' + f.sheet)) { seen.add(f.media + '|' + f.sheet); found.push(f); } };

  // shared strings, for the headings written above the screenshots
  const sstXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? '';
  const sst = [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')).trim());
  const colNum = (ref: string) => ref.replace(/\d+/g, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1; // 0-based
  const rowNum = (ref: string) => (Number(ref.replace(/\D+/g, '')) || 1) - 1; // 0-based
  /** the tool named in the nearest heading above (or left of) row/col, and the text right above it */
  const near = (cells: { r: number; c: number; t: string }[], row: number, col: number) => {
    let best: { r: number; c: number; t: string; tool: AssetSource } | null = null;
    let caption = '';
    let capRow = -1;
    for (const x of cells) {
      if (x.r > row || x.r < row - 60 || x.c < col - 3 || x.c > col + 15) continue;
      const tool = toolIn(x.t);
      if (tool && (!best || x.r > best.r || (x.r === best.r && Math.abs(x.c - col) < Math.abs(best.c - col)))) best = { ...x, tool };
      if (x.r >= row - 3 && x.r > capRow && x.t.length <= 90) { caption = x.t; capRow = x.r; }
    }
    return { tool: best?.tool ?? null, caption: best && best.r >= row - 3 ? best.t : caption };
  };

  // in-cell pictures: rich value index -> media path
  let richMedia: string[] = [];
  const rvRelXml = await zip.file('xl/richData/richValueRel.xml')?.async('string');
  if (rvRelXml) {
    const rr = await rels(zip, 'xl/richData/_rels/richValueRel.xml.rels');
    const relOrder = [...rvRelXml.matchAll(/<rel\b[^>]*>/g)].map((m) => rr[attrs(m[0])['r:id']]).map((t) => (t ? resolve('xl/richData', t) : ''));
    const rvXml = (await zip.file('xl/richData/rdrichvalue.xml')?.async('string')) ?? '';
    richMedia = [...rvXml.matchAll(/<rv\b[^>]*>([\s\S]*?)<\/rv>/g)].map((m) => {
      const first = /<v[^>]*>([^<]*)<\/v>/.exec(m[1]);
      const i = first ? Number(first[1]) : NaN;
      return Number.isInteger(i) ? relOrder[i] ?? '' : '';
    });
  }
  // cell vm="n" (1-based) -> rich value index, through xl/metadata.xml when present
  const metaXml = await zip.file('xl/metadata.xml')?.async('string');
  const vmToRv: number[] = [];
  if (metaXml) {
    const rvb = [...metaXml.matchAll(/<xlrd:rvb\b[^>]*\bi="(\d+)"/g)].map((m) => Number(m[1]));
    const vm = /<valueMetadata\b[\s\S]*?<\/valueMetadata>/.exec(metaXml)?.[0] ?? '';
    for (const b of vm.matchAll(/<bk>[\s\S]*?<rc\b[^>]*\bv="(\d+)"[^>]*\/>[\s\S]*?<\/bk>/g)) vmToRv.push(rvb[Number(b[1])] ?? Number(b[1]));
  }

  for (let si = 0; si < sheets.length; si++) {
    const sh = sheets[si];
    const dir = sh.path.slice(0, sh.path.lastIndexOf('/'));
    const file = sh.path.slice(sh.path.lastIndexOf('/') + 1);
    const sheetXml = (await zip.file(sh.path)?.async('string')) ?? '';
    const shRels = await rels(zip, `${dir}/_rels/${file}.rels`);
    const cells: { r: number; c: number; t: string }[] = [];
    for (const m of sheetXml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = attrs(m[1]);
      if (!a.r || !m[2]) continue;
      let t = '';
      if (a.t === 's') t = sst[Number(/<v>(\d+)<\/v>/.exec(m[2])?.[1] ?? -1)] ?? '';
      else if (a.t === 'inlineStr' || a.t === 'str') t = unxml([...m[2].matchAll(/<t[^>]*>([\s\S]*?)<\/t>|<v>([\s\S]*?)<\/v>/g)].map((x) => x[1] ?? x[2] ?? '').join('')).trim();
      if (t && /[a-z]/i.test(t)) cells.push({ r: rowNum(a.r), c: colNum(a.r), t });
    }
    const sheetTool = toolIn(sh.name);

    // floating pictures
    for (const m of sheetXml.matchAll(/<drawing\b[^>]*r:id="([^"]+)"/g)) {
      const dTarget = shRels[m[1]];
      if (!dTarget) continue;
      const dPath = resolve(dir, dTarget);
      const dDir = dPath.slice(0, dPath.lastIndexOf('/'));
      const dRels = await rels(zip, `${dDir}/_rels/${dPath.slice(dPath.lastIndexOf('/') + 1)}.rels`);
      const dXml = (await zip.file(dPath)?.async('string')) ?? '';
      let k = 0;
      for (const anchor of dXml.matchAll(/<xdr:(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)\b[\s\S]*?<\/xdr:(?:twoCellAnchor|oneCellAnchor|absoluteAnchor)>/g)) {
        const row = Number(/<xdr:from>[\s\S]*?<xdr:row>(\d+)<\/xdr:row>/.exec(anchor[0])?.[1] ?? 0);
        const col = Number(/<xdr:from>[\s\S]*?<xdr:col>(\d+)<\/xdr:col>/.exec(anchor[0])?.[1] ?? 0);
        const pic = /<xdr:cNvPr\b[^>]*>/.exec(anchor[0])?.[0] ?? '';
        const pa = attrs(pic);
        const descTool = toolIn(`${unxml(pa.descr ?? '')} ${unxml(pa.title ?? '')}`);
        const n = near(cells, row, col);
        for (const b of anchor[0].matchAll(/r:embed="([^"]+)"/g)) {
          const t = dRels[b[1]];
          if (t) add({ media: resolve(dDir, t), sheet: sh.name, order: si * 1e9 + row * 1e3 + col + (k++) / 1e3, tool: descTool ?? n.tool ?? sheetTool, label: n.caption });
        }
      }
    }
    // in-cell pictures
    if (richMedia.length) {
      for (const c of sheetXml.matchAll(/<c\b[^>]*\bvm="(\d+)"[^>]*>/g)) {
        const vm = Number(c[1]);
        const rv = vmToRv.length ? vmToRv[vm - 1] : vm - 1;
        const media = rv != null ? richMedia[rv] : '';
        const ref = attrs(c[0]).r ?? 'A1';
        const col = colNum(ref), row = rowNum(ref);
        const n = near(cells, row, col);
        if (media) add({ media, sheet: sh.name, order: si * 1e9 + row * 1e3 + col, tool: n.tool ?? sheetTool, label: n.caption });
      }
    }
  }

  // pictures not tied to any sheet
  const tied = new Set(found.map((f) => f.media));
  zip.forEach((path) => { if (/^xl\/media\//.test(path) && !tied.has(path)) found.push({ media: path, sheet: '', order: 9e12 + found.length, tool: null, label: '' }); });

  found.sort((a, b) => a.order - b.order);
  const out: SheetImage[] = [];
  const used = new Set<string>();
  for (const f of found) {
    if (out.length >= MAX_IMAGES) break;
    if (used.has(f.media)) continue;
    const ext = (f.media.split('.').pop() ?? '').toLowerCase();
    const mime = MIME[ext];
    if (!mime) continue;
    const data = await zip.file(f.media)?.async('nodebuffer');
    if (!data || data.length < MIN_BYTES) continue;
    const size = imageSize(data);
    if (size && (size.w < MIN_W || size.h < MIN_H)) continue;
    used.add(f.media);
    out.push({ source: f.tool ?? 'other', title: (f.label || f.sheet || 'Screenshot').slice(0, 200), mime, data, sort: out.length });
  }
  return out;
}
