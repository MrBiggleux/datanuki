// Conteneur OLE (« Compound File Binary ») des anciens documents Office (.doc, .xls, .ppt) et
// des messages Outlook (.msg) : un petit système de fichiers (secteurs, FAT, mini-flux, arbre
// des répertoires) dans un seul fichier. Lecture des flux par leur chemin ; écriture d'un
// conteneur simple pour les tests et la démonstration. Module testé (`oleDocs.test.ts`).

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE = 0xffffffff;
const FAT_SECTOR = 0xfffffffd;
const NO_STREAM = 0xffffffff;

export interface CfbEntry {
  name: string;
  /** Chemin depuis la racine (« __attach_version1.0_#00000000/__substg1.0_3707001F »). */
  path: string;
  type: 'storage' | 'stream';
  size: number;
}

export interface Cfb {
  entries: CfbEntry[];
  /** Contenu d'un flux par son chemin (casse ignorée) ; `null` s'il n'y est pas. */
  read(path: string): Uint8Array | null;
}

/** Le contenu commence-t-il par la signature d'un conteneur OLE ? */
export const isCfb = (bytes: Uint8Array) =>
  bytes.length >= 512 && SIGNATURE.every((b, i) => bytes[i] === b);

/** Nature d'un document OLE d'après ses flux (`ole` : flux inconnus). */
export type OleKind = 'doc' | 'xls' | 'ppt' | 'msg' | 'ole';

export function oleKind(cfb: Cfb): OleKind {
  const names = new Set(cfb.entries.map((e) => e.path.toLowerCase()));
  if (names.has('worddocument')) return 'doc';
  if (names.has('workbook') || names.has('book')) return 'xls';
  if (names.has('powerpoint document')) return 'ppt';
  if ([...names].some((n) => n.startsWith('__substg1.0_'))) return 'msg';
  return 'ole';
}

/** Conteneur OLE lu ; `null` s'il n'en est pas un ou s'il est abîmé. */
export function readCfb(bytes: Uint8Array): Cfb | null {
  if (!isCfb(bytes)) return null;
  try {
    return parse(bytes);
  } catch {
    return null;
  }
}

function parse(bytes: Uint8Array): Cfb {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = (at: number) => view.getUint32(at, true);
  const sectorSize = 1 << view.getUint16(0x1e, true);
  const miniSize = 1 << view.getUint16(0x20, true);
  const cutoff = u32(0x38);
  const sectorAt = (i: number) => (i + 1) * sectorSize;

  // Secteurs de la FAT : les 109 premiers dans l'en-tête, la suite dans la chaîne DIFAT.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const s = u32(0x4c + i * 4);
    if (s < 0xfffffffa) fatSectors.push(s);
  }
  let difat = u32(0x44);
  for (let n = u32(0x48); n > 0 && difat < 0xfffffffa; n--) {
    const base = sectorAt(difat);
    const per = sectorSize / 4 - 1;
    for (let i = 0; i < per; i++) {
      const s = u32(base + i * 4);
      if (s < 0xfffffffa) fatSectors.push(s);
    }
    difat = u32(base + per * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const base = sectorAt(s);
    if (base + sectorSize > bytes.length) break;
    for (let i = 0; i < sectorSize / 4; i++) fat.push(u32(base + i * 4));
  }

  /** Secteurs d'une chaîne (protégée contre les boucles d'un fichier abîmé). */
  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; s < table.length && !seen.has(s); s = table[s]) {
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const readChain = (start: number, size?: number) => {
    const sectors = chain(start, fat);
    const out = new Uint8Array(sectors.length * sectorSize);
    sectors.forEach((s, i) => {
      const at = sectorAt(s);
      out.set(bytes.subarray(at, Math.min(at + sectorSize, bytes.length)), i * sectorSize);
    });
    return size === undefined ? out : out.subarray(0, size);
  };

  const dir = readChain(u32(0x30));
  const dirView = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const count = Math.floor(dir.length / 128);
  const entry = (id: number) => {
    const at = id * 128;
    const nameLength = Math.min(64, dirView.getUint16(at + 64, true));
    let name = '';
    for (let i = 0; i + 1 < nameLength - 1; i += 2)
      name += String.fromCharCode(dirView.getUint16(at + i, true));
    return {
      name,
      type: dir[at + 66],
      left: dirView.getUint32(at + 68, true),
      right: dirView.getUint32(at + 72, true),
      child: dirView.getUint32(at + 76, true),
      start: dirView.getUint32(at + 116, true),
      size: dirView.getUint32(at + 120, true),
    };
  };

  const root = entry(0);
  const miniStream = readChain(root.start, root.size);
  const miniFatBytes = u32(0x3c) < 0xfffffffa ? readChain(u32(0x3c)) : new Uint8Array();
  const miniFatView = new DataView(
    miniFatBytes.buffer,
    miniFatBytes.byteOffset,
    miniFatBytes.byteLength,
  );
  const miniFat = Array.from({ length: miniFatBytes.length >> 2 }, (_, i) =>
    miniFatView.getUint32(i * 4, true),
  );

  const streams = new Map<string, { start: number; size: number }>();
  const entries: CfbEntry[] = [];
  const visited = new Set<number>();
  const visit = (id: number, parent: string) => {
    if (id === NO_STREAM || id >= count || visited.has(id)) return;
    visited.add(id);
    const e = entry(id);
    visit(e.left, parent);
    const path = parent ? `${parent}/${e.name}` : e.name;
    if (e.type === 1) {
      entries.push({ name: e.name, path, type: 'storage', size: 0 });
      visit(e.child, path);
    } else if (e.type === 2) {
      entries.push({ name: e.name, path, type: 'stream', size: e.size });
      streams.set(path.toLowerCase(), { start: e.start, size: e.size });
    }
    visit(e.right, parent);
  };
  visit(root.child, '');

  return {
    entries,
    read(path) {
      const s = streams.get(path.toLowerCase());
      if (!s) return null;
      if (s.size >= cutoff) return readChain(s.start, s.size);
      const sectors = chain(s.start, miniFat);
      const out = new Uint8Array(sectors.length * miniSize);
      sectors.forEach((m, i) =>
        out.set(miniStream.subarray(m * miniSize, (m + 1) * miniSize), i * miniSize),
      );
      return out.subarray(0, s.size);
    },
  };
}

/* Écriture (tests, démonstration) */

/**
 * Conteneur OLE version 3 (secteurs de 512 octets) avec ces flux, rangés par leur chemin
 * (« dossier/flux ») ; flux de moins de 4 096 octets dans le mini-flux, comme le veut la norme.
 */
export function writeCfb(files: { path: string; data: Uint8Array }[]): Uint8Array {
  interface Node {
    name: string;
    type: 1 | 2 | 5;
    data?: Uint8Array;
    children: Node[];
    id?: number;
    start?: number;
  }
  const root: Node = { name: 'Root Entry', type: 5, children: [] };
  for (const file of files) {
    let node = root;
    const parts = file.path.split('/');
    parts.forEach((part, i) => {
      if (i === parts.length - 1) {
        node.children.push({ name: part, type: 2, data: file.data, children: [] });
        return;
      }
      let next = node.children.find((c) => c.name === part && c.type === 1);
      if (!next) {
        next = { name: part, type: 1, children: [] };
        node.children.push(next);
      }
      node = next;
    });
  }
  const nodes: Node[] = [];
  const number = (n: Node) => {
    n.id = nodes.length;
    nodes.push(n);
    n.children.forEach(number);
  };
  number(root);
  const small = nodes.filter((n) => n.type === 2 && n.data!.length < 4096);
  const large = nodes.filter((n) => n.type === 2 && n.data!.length >= 4096);

  const S = 512;
  const sectorsFor = (size: number) => Math.ceil(size / S);
  const dirSectors = sectorsFor(nodes.length * 128);
  let miniSectors = 0;
  for (const n of small) {
    n.start = miniSectors;
    miniSectors += Math.ceil(n.data!.length / 64) || 1;
  }
  const miniStreamSize = miniSectors * 64;
  const miniStreamSectors = sectorsFor(miniStreamSize);
  const miniFatSectors = sectorsFor(miniSectors * 4);
  const largeSectors = large.reduce((sum, n) => sum + sectorsFor(n.data!.length), 0);
  const others = dirSectors + miniFatSectors + miniStreamSectors + largeSectors;
  let fatCount = 1;
  while ((fatCount + others) * 4 > fatCount * S) fatCount++;

  const fat = new Array<number>(fatCount * (S / 4)).fill(FREE);
  let next = 0;
  for (let i = 0; i < fatCount; i++) fat[next++] = FAT_SECTOR;
  const region = (length: number) => {
    const start = next;
    for (let i = 0; i < length; i++) {
      fat[next] = i === length - 1 ? END_OF_CHAIN : next + 1;
      next++;
    }
    return length ? start : END_OF_CHAIN;
  };
  const dirStart = region(dirSectors);
  const miniFatStart = region(miniFatSectors);
  const miniStreamStart = region(miniStreamSectors);
  for (const n of large) n.start = region(sectorsFor(n.data!.length));

  const out = new Uint8Array((1 + next) * S);
  const view = new DataView(out.buffer);
  SIGNATURE.forEach((b, i) => (out[i] = b));
  view.setUint16(0x18, 0x3e, true);
  view.setUint16(0x1a, 3, true);
  view.setUint16(0x1c, 0xfffe, true);
  view.setUint16(0x1e, 9, true);
  view.setUint16(0x20, 6, true);
  view.setUint32(0x2c, fatCount, true);
  view.setUint32(0x30, dirStart, true);
  view.setUint32(0x38, 4096, true);
  view.setUint32(0x3c, miniFatSectors ? miniFatStart : END_OF_CHAIN, true);
  view.setUint32(0x40, miniFatSectors, true);
  view.setUint32(0x44, END_OF_CHAIN, true);
  for (let i = 0; i < 109; i++) view.setUint32(0x4c + i * 4, i < fatCount ? i : FREE, true);
  const at = (sector: number) => (sector + 1) * S;
  fat.forEach((v, i) => view.setUint32(at(0) + i * 4, v, true));

  // Répertoire : frères chaînés par le lien de droite (arbre dégénéré, mais valide à lire).
  const rightOf = new Map<Node, number>();
  for (const n of nodes)
    n.children.forEach((c, i) => rightOf.set(c, n.children[i + 1]?.id ?? NO_STREAM));
  nodes.forEach((n) => {
    const base = at(dirStart) + n.id! * 128;
    const name = n.name.slice(0, 31);
    for (let i = 0; i < name.length; i++) view.setUint16(base + i * 2, name.charCodeAt(i), true);
    view.setUint16(base + 64, (name.length + 1) * 2, true);
    out[base + 66] = n.type;
    out[base + 67] = 1;
    view.setUint32(base + 68, NO_STREAM, true);
    view.setUint32(base + 72, rightOf.get(n) ?? NO_STREAM, true);
    view.setUint32(base + 76, n.children[0]?.id ?? NO_STREAM, true);
    if (n.type === 5) {
      view.setUint32(base + 116, miniSectors ? miniStreamStart : END_OF_CHAIN, true);
      view.setUint32(base + 120, miniStreamSize, true);
    } else if (n.type === 2) {
      view.setUint32(base + 116, n.start!, true);
      view.setUint32(base + 120, n.data!.length, true);
    }
  });
  // Entrées vides jusqu'au bout du dernier secteur du répertoire.
  for (let id = nodes.length; id < dirSectors * 4; id++) {
    const base = at(dirStart) + id * 128;
    view.setUint32(base + 68, NO_STREAM, true);
    view.setUint32(base + 72, NO_STREAM, true);
    view.setUint32(base + 76, NO_STREAM, true);
  }
  // Mini-flux et sa FAT.
  for (const n of small) {
    const length = Math.ceil(n.data!.length / 64) || 1;
    for (let i = 0; i < length; i++)
      view.setUint32(
        at(miniFatStart) + (n.start! + i) * 4,
        i === length - 1 ? END_OF_CHAIN : n.start! + i + 1,
        true,
      );
    out.set(n.data!, at(miniStreamStart) + n.start! * 64);
  }
  for (let i = miniSectors; i < miniFatSectors * (S / 4); i++)
    view.setUint32(at(miniFatStart) + i * 4, FREE, true);
  for (const n of large) out.set(n.data!, at(n.start!));
  return out;
}
