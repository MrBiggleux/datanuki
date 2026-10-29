// Anciens documents Office (Word, Excel, PowerPoint 97-2003) et messages Outlook (.msg), lus
// dans leur conteneur OLE (`cfb.ts`) : le texte d'un .doc, les cellules d'un .xls (BIFF8),
// le texte des diapositives d'un .ppt, les propriétés d'un .msg. De quoi lire le contenu, pas
// le mettre en page. Module testé (`oleDocs.test.ts`).

import { oleKind, readCfb, type Cfb, type OleKind } from './cfb';
import type { Email, EmailAttachment } from './email';
import {
  MAX_SHEET_COLUMNS,
  MAX_SHEET_ROWS,
  type DocBlock,
  type OfficeDocument,
  type Sheet,
} from './office';

export { oleKind, type OleKind };

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf16 = (b: Uint8Array) => new TextDecoder('utf-16le').decode(b);
const ansi = (b: Uint8Array) => new TextDecoder('windows-1252').decode(b);

/* Word (.doc) */

/**
 * Texte d'un document Word 97-2003 : morceaux de la table des pièces (CLX), en UTF-16 ou
 * compressés en Windows-1252, jusqu'à la fin du texte principal (sans notes ni en-têtes).
 */
export function wordText(cfb: Cfb): string | null {
  const word = cfb.read('WordDocument');
  if (!word || word.length < 0x1aa) return null;
  const w = view(word);
  if (w.getUint16(0, true) !== 0xa5ec) return null;
  const table = cfb.read(w.getUint16(0x0a, true) & 0x0200 ? '1Table' : '0Table');
  if (!table) return null;
  const ccpText = w.getUint32(0x4c, true);
  const fcClx = w.getUint32(0x1a2, true);
  const lcbClx = w.getUint32(0x1a6, true);
  const clx = table.subarray(fcClx, fcClx + lcbClx);
  let at = 0;
  // Propriétés (Prc) d'abord, puis la table des pièces (Pcdt).
  while (clx[at] === 0x01) at += 3 + view(clx).getUint16(at + 1, true);
  if (clx[at] !== 0x02) return null;
  const lcb = view(clx).getUint32(at + 1, true);
  const plc = clx.subarray(at + 5, at + 5 + lcb);
  const p = view(plc);
  const n = Math.floor((lcb - 4) / 12);
  let text = '';
  for (let i = 0; i < n && text.length < ccpText; i++) {
    const count = p.getUint32((i + 1) * 4, true) - p.getUint32(i * 4, true);
    const fc = p.getUint32((n + 1) * 4 + i * 8 + 2, true);
    text +=
      fc & 0x40000000
        ? ansi(word.subarray((fc & 0x3fffffff) / 2, (fc & 0x3fffffff) / 2 + count))
        : utf16(word.subarray(fc, fc + count * 2));
  }
  return cleanWordText(text.slice(0, ccpText));
}

/**
 * Texte de Word débarrassé de ses marques : champs (code `\x13…\x14` retiré, résultat gardé),
 * fins de cellule (`\x07` → tabulation, fin de ligne d'un tableau → paragraphe), sauts de
 * ligne et de page, objets intégrés.
 */
export function cleanWordText(text: string): string {
  let out = '';
  // Pile des champs : `true` tant qu'on est dans le code (avant le séparateur \x14).
  const fields: boolean[] = [];
  // Deux marques de cellule de suite : fin de la ligne du tableau (le texte seul ne distingue
  // pas une cellule vide, que la mise en page de Word porte à part).
  let cell = false;
  for (const c of text) {
    const wasCell: boolean = cell;
    cell = false;
    if (c === '\x13') fields.push(true);
    else if (c === '\x14') fields[fields.length - 1] = false;
    else if (c === '\x15') fields.pop();
    else if (fields.at(-1)) continue;
    else if (c === '\x07') {
      out += wasCell ? '\r' : '\t';
      cell = !wasCell;
    } else if (c === '\x0b') out += '\n';
    else if (c === '\x0c' || c === '\r') out += '\r';
    else if (c === '\x1e') out += '-';
    else if (c >= ' ' || c === '\t') out += c;
  }
  return out;
}

/** Paragraphes d'un texte de Word (un par `\r`, les lignes d'un tableau séparées par des tabulations). */
export function wordBlocks(text: string): DocBlock[] {
  return (
    text
      .split('\r')
      .map((line) => line.replace(/\t+$/, ''))
      .map((line): DocBlock =>
        line.includes('\t')
          ? { kind: 'table', rows: [line.split('\t')] }
          : { kind: 'paragraph', style: 'p', runs: line ? [{ text: line }] : [] },
      )
      // Lignes de tableau consécutives : un seul tableau.
      .reduce<DocBlock[]>((blocks, block) => {
        const last = blocks.at(-1);
        if (block.kind === 'table' && last?.kind === 'table') last.rows.push(...block.rows);
        else blocks.push(block);
        return blocks;
      }, [])
  );
}

/* Excel (.xls, BIFF8) */

interface BiffRecord {
  type: number;
  data: Uint8Array;
  offset: number;
}

function biffRecords(stream: Uint8Array): BiffRecord[] {
  const out: BiffRecord[] = [];
  const v = view(stream);
  for (let at = 0; at + 4 <= stream.length;) {
    const type = v.getUint16(at, true);
    const length = v.getUint16(at + 2, true);
    out.push({ type, data: stream.subarray(at + 4, at + 4 + length), offset: at });
    at += 4 + length;
  }
  return out;
}

/** Lecture de chaînes réparties sur un enregistrement et ses CONTINUE (table SST). */
class Segments {
  private i = 0;
  private at = 0;
  constructor(private segments: Uint8Array[]) {}
  private ensure() {
    while (this.i < this.segments.length && this.at >= this.segments[this.i].length) {
      this.i++;
      this.at = 0;
    }
    return this.i < this.segments.length;
  }
  byte() {
    if (!this.ensure()) throw new Error('fin');
    return this.segments[this.i][this.at++];
  }
  u16() {
    return this.byte() | (this.byte() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number) {
    for (let k = 0; k < n; k++) this.byte();
  }
  string(): string {
    const count = this.u16();
    const flags = this.byte();
    let high = flags & 0x01;
    const runs = flags & 0x08 ? this.u16() : 0;
    const ext = flags & 0x04 ? this.u32() : 0;
    let text = '';
    for (let k = 0; k < count; k++) {
      // Un CONTINUE au milieu des caractères recommence par un octet d'options.
      if (this.at >= (this.segments[this.i]?.length ?? 0)) {
        this.ensure();
        high = this.byte() & 0x01;
      }
      text += String.fromCharCode(high ? this.u16() : this.byte());
    }
    this.skip(runs * 4 + ext);
    return text;
  }
}

/** Chaîne courte (BOUNDSHEET, LABEL, STRING) : longueur, options, caractères. */
function shortString(data: Uint8Array, at: number, lengthBytes: 1 | 2) {
  const v = view(data);
  const count = lengthBytes === 1 ? data[at] : v.getUint16(at, true);
  const high = data[at + lengthBytes] & 0x01;
  const start = at + lengthBytes + 1;
  return high
    ? utf16(data.subarray(start, start + count * 2))
    : ansi(data.subarray(start, start + count));
}

/** Nombre RK d'Excel (entier ou double tronqué, éventuellement divisé par 100). */
export function rkNumber(rk: number): number {
  let value: number;
  if (rk & 0x02) value = rk >> 2;
  else {
    const b = new DataView(new ArrayBuffer(8));
    b.setUint32(4, rk & 0xfffffffc, true);
    value = b.getFloat64(0, true);
  }
  return rk & 0x01 ? value / 100 : value;
}

const numberText = (n: number) => String(Math.round(n * 1e10) / 1e10);

/** Feuilles d'un classeur Excel 97-2003 (cellules en texte ; dates en numéros de série). */
export function xlsSheets(cfb: Cfb): Sheet[] | null {
  const stream = cfb.read('Workbook') ?? cfb.read('Book');
  if (!stream) return null;
  const records = biffRecords(stream);
  // BIFF8 seulement (Excel 97 et suivants).
  if (records[0]?.type !== 0x0809 || view(records[0].data).getUint16(0, true) !== 0x0600)
    return null;
  const sheets: { name: string; offset: number }[] = [];
  let shared: string[] = [];
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.type === 0x000a) break;
    if (r.type === 0x0085 && r.data[5] === 0)
      sheets.push({ name: shortString(r.data, 6, 1), offset: view(r.data).getUint32(0, true) });
    if (r.type === 0x00fc) {
      const segments = [r.data.subarray(8)];
      for (let j = i + 1; records[j]?.type === 0x003c; j++) segments.push(records[j].data);
      const reader = new Segments(segments);
      const unique = view(r.data).getUint32(4, true);
      shared = [];
      try {
        for (let k = 0; k < unique; k++) shared.push(reader.string());
      } catch {
        // Table tronquée : les chaînes lues restent.
      }
    }
  }
  return sheets.map(({ name, offset }) => {
    const rows: string[][] = [];
    let truncated = false;
    const set = (row: number, col: number, text: string) => {
      if (row >= MAX_SHEET_ROWS || col >= MAX_SHEET_COLUMNS) {
        truncated = true;
        return;
      }
      while (rows.length <= row) rows.push([]);
      const cells = rows[row];
      while (cells.length < col) cells.push('');
      cells[col] = text;
    };
    let pending: [number, number] | null = null;
    const start = records.findIndex((r) => r.offset === offset);
    for (let i = start + 1; start >= 0 && i < records.length; i++) {
      const { type, data } = records[i];
      if (type === 0x000a) break;
      const v = view(data);
      const row = () => v.getUint16(0, true);
      const col = () => v.getUint16(2, true);
      switch (type) {
        case 0x00fd: // LABELSST
          set(row(), col(), shared[v.getUint32(6, true)] ?? '');
          break;
        case 0x0203: // NUMBER
          set(row(), col(), numberText(v.getFloat64(6, true)));
          break;
        case 0x027e: // RK
          set(row(), col(), numberText(rkNumber(v.getUint32(6, true))));
          break;
        case 0x00bd: {
          // MULRK : plusieurs nombres RK sur une ligne.
          const first = col();
          const count = (data.length - 6) / 6;
          for (let k = 0; k < count; k++)
            set(row(), first + k, numberText(rkNumber(v.getUint32(4 + k * 6 + 2, true))));
          break;
        }
        case 0x0204: // LABEL
          set(row(), col(), shortString(data, 6, 2));
          break;
        case 0x0205: // BOOLERR
          set(row(), col(), data[7] ? '#ERR' : data[6] ? 'TRUE' : 'FALSE');
          break;
        case 0x0006: {
          // FORMULA : résultat gardé (nombre, ou chaîne dans l'enregistrement STRING suivant).
          if (v.getUint16(12, true) === 0xffff) {
            const kind = data[6];
            if (kind === 0) pending = [row(), col()];
            else if (kind === 1) set(row(), col(), data[8] ? 'TRUE' : 'FALSE');
          } else set(row(), col(), numberText(v.getFloat64(6, true)));
          break;
        }
        case 0x0207: // STRING (résultat de la formule précédente)
          if (pending) set(pending[0], pending[1], shortString(data, 0, 2));
          pending = null;
          break;
      }
    }
    return { name, rows, truncated };
  });
}

/* PowerPoint (.ppt) */

/** Texte des diapositives d'une présentation PowerPoint 97-2003 (une liste de lignes chacune). */
export function pptSlides(cfb: Cfb): string[][] | null {
  const stream = cfb.read('PowerPoint Document');
  if (!stream) return null;
  const v = view(stream);
  const listed: string[][] = [];
  const bySlide: string[][] = [];
  const lines = (text: string) =>
    text
      .split(/[\r\v]/)
      .map((l) => l.trim())
      .filter(Boolean);
  const walk = (start: number, end: number, mode: 'list' | 'slide' | null, depth: number) => {
    for (let at = start; at + 8 <= end && depth < 32;) {
      const verInstance = v.getUint16(at, true);
      const type = v.getUint16(at + 2, true);
      const length = v.getUint32(at + 4, true);
      const body = at + 8;
      const next = Math.min(end, body + length);
      if ((verInstance & 0x0f) === 0x0f) {
        // Conteneurs : liste du texte des diapositives (instance 0), ou une diapositive.
        if (type === 0x0ff0 && verInstance >> 4 === 0) walk(body, next, 'list', depth + 1);
        else if (type === 0x03ee) {
          bySlide.push([]);
          walk(body, next, 'slide', depth + 1);
        } else walk(body, next, mode, depth + 1);
      } else if (type === 0x03f3 && mode === 'list') listed.push([]);
      else if (type === 0x0fa0 || type === 0x0fa8) {
        const text =
          type === 0x0fa0 ? utf16(stream.subarray(body, next)) : ansi(stream.subarray(body, next));
        if (mode === 'list' && listed.length) listed.at(-1)!.push(...lines(text));
        else if (mode === 'slide' && bySlide.length) bySlide.at(-1)!.push(...lines(text));
      }
      at = next;
    }
  };
  walk(0, stream.length, null, 0);
  const slides = listed.some((s) => s.length) ? listed : bySlide.filter((s) => s.length);
  return slides;
}

/* Outlook (.msg) */

/** Propriété texte d'un message (`__substg1.0_XXXX001F` en UTF-16, ou `001E`). */
function msgString(cfb: Cfb, id: string, storage = ''): string {
  const prefix = storage ? `${storage}/` : '';
  const unicode = cfb.read(`${prefix}__substg1.0_${id}001F`);
  if (unicode) return utf16(unicode).replace(/\0+$/, '');
  const ascii = cfb.read(`${prefix}__substg1.0_${id}001E`);
  return ascii ? ansi(ascii).replace(/\0+$/, '') : '';
}

/** Date d'envoi d'un message (propriétés fixes : PR_CLIENT_SUBMIT_TIME, sinon de réception). */
function msgDate(cfb: Cfb): string {
  const props = cfb.read('__properties_version1.0');
  if (!props) return '';
  const v = view(props);
  for (let at = 32; at + 16 <= props.length; at += 16) {
    const tag = v.getUint32(at, true);
    const id = tag >>> 16;
    if ((tag & 0xffff) === 0x0040 && (id === 0x0039 || id === 0x0e06)) {
      const filetime = v.getBigUint64(at + 8, true);
      const ms = Number(filetime / 10000n) - 11644473600000;
      return new Date(ms).toUTCString();
    }
  }
  return '';
}

/** Message Outlook : en-têtes, corps texte ou HTML, pièces jointes. */
export function msgEmail(cfb: Cfb): Email {
  const name = msgString(cfb, '0C1A');
  const address = msgString(cfb, '5D01') || msgString(cfb, '0C1F') || msgString(cfb, '0065');
  const html = cfb.read('__substg1.0_10130102') ?? cfb.read('__substg1.0_1013001F') ?? null;
  const attachments: EmailAttachment[] = cfb.entries
    .filter((e) => e.type === 'storage' && /^__attach_version1\.0_#/i.test(e.path))
    .map((e) => ({
      name:
        msgString(cfb, '3707', e.path) ||
        msgString(cfb, '3704', e.path) ||
        msgString(cfb, '3001', e.path) ||
        'piece-jointe',
      mime: msgString(cfb, '370E', e.path) || 'application/octet-stream',
      bytes: cfb.read(`${e.path}/__substg1.0_37010102`) ?? new Uint8Array(),
      contentId: msgString(cfb, '3712', e.path) || undefined,
    }));
  const htmlText = html
    ? cfb.read('__substg1.0_10130102')
      ? new TextDecoder('utf-8').decode(html)
      : utf16(html)
    : undefined;
  return {
    subject: msgString(cfb, '0037'),
    from: name && address && name !== address ? `${name} <${address}>` : name || address,
    to: msgString(cfb, '0E04'),
    cc: msgString(cfb, '0E03'),
    date: msgDate(cfb),
    text: msgString(cfb, '1000') || undefined,
    html: htmlText?.replace(/\0+$/, ''),
    attachments,
  };
}

/* Lecture */

/** Contenu lisible d'un document OLE : texte, feuilles ou diapositives ; message à part. */
export function readOle(
  bytes: Uint8Array,
): { kind: OleKind; document?: OfficeDocument; email?: Email } | null {
  const cfb = readCfb(bytes);
  if (!cfb) return null;
  const kind = oleKind(cfb);
  switch (kind) {
    case 'doc': {
      const text = wordText(cfb);
      return {
        kind,
        document: text === null ? undefined : { kind: 'text', blocks: wordBlocks(text) },
      };
    }
    case 'xls': {
      const sheets = xlsSheets(cfb);
      return { kind, document: sheets ? { kind: 'sheets', sheets } : undefined };
    }
    case 'ppt': {
      const slides = pptSlides(cfb);
      return { kind, document: slides ? { kind: 'slides', slides } : undefined };
    }
    case 'msg':
      return { kind, email: msgEmail(cfb) };
    default:
      return { kind };
  }
}
