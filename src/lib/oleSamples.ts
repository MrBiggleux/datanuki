// Fichiers fictifs au format des anciens documents Office (.doc, .xls, .ppt) et d'Outlook
// (.msg), écrits dans un conteneur OLE (`writeCfb`) : pour les tests de `oleDocs.ts` et la
// table des documents de la démonstration. Juste ce que la lecture utilise (pas de mise en
// page) : de quoi vérifier la lecture, pas produire un fichier que Word rouvrirait tel quel.

import { writeCfb } from './cfb';

const latin1 = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);

function utf16(text: string): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  const v = new DataView(out.buffer);
  for (let i = 0; i < text.length; i++) v.setUint16(i * 2, text.charCodeAt(i), true);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Petit tampon écrit au fil de l'eau (entiers en petit-boutiste). */
class Writer {
  private parts: Uint8Array[] = [];
  get length() {
    return this.parts.reduce((n, p) => n + p.length, 0);
  }
  bytes(b: Uint8Array) {
    this.parts.push(b);
    return this;
  }
  u8(n: number) {
    return this.bytes(Uint8Array.of(n));
  }
  u16(n: number) {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, n, true);
    return this.bytes(b);
  }
  u32(n: number) {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n >>> 0, true);
    return this.bytes(b);
  }
  f64(n: number) {
    const b = new Uint8Array(8);
    new DataView(b.buffer).setFloat64(0, n, true);
    return this.bytes(b);
  }
  done() {
    return concat(this.parts);
  }
}

/* Word */

/**
 * Document Word 97-2003 : texte en deux morceaux de la table des pièces (le premier en
 * Windows-1252 « compressé », le second en UTF-16), comme Word les range. Paragraphes séparés
 * par `\r`, cellules d'un tableau par `\x07` (deux de suite : fin de la ligne).
 */
export function sampleDoc(text: string): Uint8Array {
  const half = Math.floor(text.length / 2);
  const first = text.slice(0, half);
  const second = text.slice(half);
  const textAt = 0x400;
  const firstBytes = latin1(first);
  const secondAt = textAt + firstBytes.length + (firstBytes.length % 2);
  const word = new Uint8Array(secondAt + second.length * 2);
  const w = new DataView(word.buffer);
  w.setUint16(0, 0xa5ec, true);
  w.setUint16(0x0a, 0x0200, true); // flux de la table : 1Table
  w.setUint32(0x4c, text.length, true);
  word.set(firstBytes, textAt);
  word.set(utf16(second), secondAt);
  const plc = new Writer()
    .u32(0)
    .u32(first.length)
    .u32(text.length)
    // Morceau compressé : position × 2, bit 30 levé.
    .u16(0)
    .u32((textAt * 2) | 0x40000000)
    .u16(0)
    .u16(0)
    .u32(secondAt)
    .u16(0)
    .done();
  const clx = new Writer().u8(0x02).u32(plc.length).bytes(plc).done();
  w.setUint32(0x1a2, 0, true);
  w.setUint32(0x1a6, clx.length, true);
  return writeCfb([
    { path: 'WordDocument', data: word },
    { path: '1Table', data: clx },
  ]);
}

/* Excel */

export type SampleCell = string | number | boolean;

function record(out: Writer, type: number, data: Uint8Array) {
  out.u16(type).u16(data.length).bytes(data);
}

/**
 * Classeur Excel 97-2003 (BIFF8) : textes de la table partagée (SST), nombres en RK quand ils
 * sont entiers, sinon NUMBER, booléens en BOOLERR.
 */
export function sampleXls(sheets: { name: string; rows: SampleCell[][] }[]): Uint8Array {
  const shared: string[] = [];
  const bof = (kind: number) => new Writer().u16(0x0600).u16(kind).u32(0).u32(0).u32(0).done();
  const sheetStreams = sheets.map(({ rows }) => {
    const out = new Writer();
    record(out, 0x0809, bof(0x0010));
    rows.forEach((cells, r) =>
      cells.forEach((value, c) => {
        const head = new Writer().u16(r).u16(c).u16(0);
        if (typeof value === 'string') {
          let index = shared.indexOf(value);
          if (index < 0) index = shared.push(value) - 1;
          record(out, 0x00fd, head.u32(index).done());
        } else if (typeof value === 'boolean') {
          record(
            out,
            0x0205,
            head
              .u8(value ? 1 : 0)
              .u8(0)
              .done(),
          );
        } else if (Number.isInteger(value) && Math.abs(value) < 2 ** 29) {
          record(out, 0x027e, head.u32((value << 2) | 0x02).done());
        } else record(out, 0x0203, head.f64(value).done());
      }),
    );
    record(out, 0x000a, new Uint8Array());
    return out.done();
  });
  const sst = new Writer().u32(shared.length).u32(shared.length);
  for (const text of shared) {
    const wide = [...text].some((c) => c.charCodeAt(0) > 0xff);
    sst
      .u16(text.length)
      .u8(wide ? 1 : 0)
      .bytes(wide ? utf16(text) : latin1(text));
  }
  // Globales : BOF, une BOUNDSHEET par feuille (position du BOF de la feuille), SST, EOF.
  const boundsheet = (name: string, offset: number) =>
    new Writer().u32(offset).u8(0).u8(0).u8(name.length).u8(1).bytes(utf16(name)).done();
  const globalsSize = (offsets: number[]) => {
    const out = new Writer();
    record(out, 0x0809, bof(0x0005));
    sheets.forEach((s, i) => record(out, 0x0085, boundsheet(s.name, offsets[i])));
    record(out, 0x00fc, sst.done());
    record(out, 0x000a, new Uint8Array());
    return out.done();
  };
  const size = globalsSize(sheets.map(() => 0)).length;
  const offsets: number[] = [];
  let at = size;
  for (const stream of sheetStreams) {
    offsets.push(at);
    at += stream.length;
  }
  return writeCfb([{ path: 'Workbook', data: concat([globalsSize(offsets), ...sheetStreams]) }]);
}

/* PowerPoint */

/** Présentation PowerPoint 97-2003 : texte de chaque diapositive dans la liste du document. */
export function samplePpt(slides: string[][]): Uint8Array {
  const atom = (type: number, data: Uint8Array, instance = 0) =>
    new Writer()
      .u16(instance << 4)
      .u16(type)
      .u32(data.length)
      .bytes(data)
      .done();
  const container = (type: number, children: Uint8Array[], instance = 0) => {
    const body = concat(children);
    return new Writer()
      .u16((instance << 4) | 0x0f)
      .u16(type)
      .u32(body.length)
      .bytes(body)
      .done();
  };
  const list = container(
    0x0ff0,
    slides.flatMap((lines, i) => [
      atom(
        0x03f3,
        new Writer()
          .u32(i + 1)
          .u32(0)
          .u32(0)
          .u32(256 + i)
          .u32(0)
          .done(),
      ),
      // Titre en UTF-16, corps en Windows-1252, comme PowerPoint selon les caractères.
      ...lines.map((line, j) => (j === 0 ? atom(0x0fa0, utf16(line)) : atom(0x0fa8, latin1(line)))),
    ]),
  );
  return writeCfb([{ path: 'PowerPoint Document', data: container(0x03e8, [list]) }]);
}

/* Outlook */

export interface SampleMessage {
  subject: string;
  fromName: string;
  fromAddress: string;
  to: string;
  cc?: string;
  /** Date d'envoi (ISO). */
  date: string;
  body: string;
  html?: string;
  attachments?: { name: string; mime: string; data: Uint8Array }[];
}

/** Message Outlook : propriétés en flux `__substg1.0_…`, date dans `__properties_version1.0`. */
export function sampleMsg(message: SampleMessage): Uint8Array {
  const text = (id: string, value: string) => ({
    path: `__substg1.0_${id}001F`,
    data: utf16(value),
  });
  // FILETIME : centaines de nanosecondes depuis 1601.
  const filetime = (BigInt(Date.parse(message.date)) + 11644473600000n) * 10000n;
  const props = new Uint8Array(32 + 16);
  const p = new DataView(props.buffer);
  p.setUint32(32, (0x0039 << 16) | 0x0040, true);
  p.setUint32(36, 0x06, true);
  p.setBigUint64(40, filetime, true);
  const files = [
    { path: '__properties_version1.0', data: props },
    text('0037', message.subject),
    text('0C1A', message.fromName),
    text('5D01', message.fromAddress),
    text('0E04', message.to),
    text('1000', message.body),
  ];
  if (message.cc) files.push(text('0E03', message.cc));
  if (message.html)
    files.push({ path: '__substg1.0_10130102', data: new TextEncoder().encode(message.html) });
  (message.attachments ?? []).forEach((a, i) => {
    const storage = `__attach_version1.0_#${i.toString(16).toUpperCase().padStart(8, '0')}`;
    files.push(
      { path: `${storage}/__substg1.0_3707001F`, data: utf16(a.name) },
      { path: `${storage}/__substg1.0_370E001F`, data: utf16(a.mime) },
      { path: `${storage}/__substg1.0_37010102`, data: a.data },
    );
  });
  return writeCfb(files);
}
