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
const MIN_BYTES = 3 * 1024; // skips tiny icons and logos

export function sourceFor(sheet: string): AssetSource {
  const s = sheet.toLowerCase();
  if (/clarity/.test(s)) return 'clarity';
  if (/(gsc|search\s*console|console|webmaster)/.test(s)) return 'gsc';
  if (/(\bga\d?\b|ga4|analytic)/.test(s)) return 'ga';
  return 'other';
}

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

  const found: { media: string; sheet: string; order: number }[] = [];
  const seen = new Set<string>();
  const add = (media: string, sheet: string, order: number) => { if (!seen.has(media + '|' + sheet)) { seen.add(media + '|' + sheet); found.push({ media, sheet, order }); } };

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
        for (const b of anchor[0].matchAll(/r:embed="([^"]+)"/g)) {
          const t = dRels[b[1]];
          if (t) add(resolve(dDir, t), sh.name, si * 1e9 + row * 1e3 + col + (k++) / 1e3);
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
        const col = ref.replace(/\d+/g, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
        const row = Number(ref.replace(/\D+/g, '')) || 0;
        if (media) add(media, sh.name, si * 1e9 + row * 1e3 + col);
      }
    }
  }

  // pictures not tied to any sheet
  const tied = new Set(found.map((f) => f.media));
  zip.forEach((path) => { if (/^xl\/media\//.test(path) && !tied.has(path)) found.push({ media: path, sheet: '', order: 9e12 + found.length }); });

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
    used.add(f.media);
    out.push({ source: f.sheet ? sourceFor(f.sheet) : 'other', title: f.sheet || 'Screenshot', mime, data, sort: out.length });
  }
  return out;
}
