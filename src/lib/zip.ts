// Lecture d'une archive ZIP (documents Office et OpenDocument d'une valeur binaire) : fichiers
// du répertoire central, contenu d'un fichier (rangé tel quel ou compressé par deflate, lu par
// DecompressionStream), nature du document (`zipKind`, même lecture que `blob.rs` du moteur :
// modifier les deux ensemble). Module testé (`zip.test.ts`).

export interface ZipEntry {
  name: string;
  /** 0 : rangé tel quel ; 8 : deflate. */
  method: number;
  compressedSize: number;
  size: number;
  /** Position de l'en-tête local du fichier. */
  offset: number;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Fichiers d'une archive ZIP ; `null` si ce n'en est pas une (ou si elle est tronquée). */
export function zipEntries(bytes: Uint8Array): ZipEntry[] | null {
  if (bytes.length < 22) return null;
  const data = view(bytes);
  if (data.getUint32(0, true) !== LOCAL_HEADER) return null;
  // Fin du répertoire central : dans les 22 + 65 535 derniers octets (commentaire compris).
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 65_535); at--) {
    if (data.getUint32(at, true) === END_OF_CENTRAL) {
      end = at;
      break;
    }
  }
  if (end < 0) return null;
  const count = Math.min(data.getUint16(end + 10, true), 4096);
  let at = data.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || data.getUint32(at, true) !== CENTRAL_HEADER) break;
    const nameLength = data.getUint16(at + 28, true);
    entries.push({
      method: data.getUint16(at + 10, true),
      compressedSize: data.getUint32(at + 20, true),
      size: data.getUint32(at + 24, true),
      offset: data.getUint32(at + 42, true),
      name: decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
    });
    at += 46 + nameLength + data.getUint16(at + 30, true) + data.getUint16(at + 32, true);
  }
  return entries;
}

/** Octets compressés d'un fichier de l'archive (après son en-tête local). */
function rawEntry(bytes: Uint8Array, entry: ZipEntry): Uint8Array {
  const data = view(bytes);
  const start =
    entry.offset +
    30 +
    data.getUint16(entry.offset + 26, true) +
    data.getUint16(entry.offset + 28, true);
  return bytes.subarray(start, start + entry.compressedSize);
}

/**
 * Taille décompressée au plus d'un fichier de l'archive : un document Office pèse quelques
 * mégaoctets ; une « bombe » de quelques centaines de kilo-octets en donnerait des centaines.
 */
export const MAX_ENTRY_SIZE = 64 * 1024 * 1024;

/**
 * Contenu d'un fichier de l'archive ; `null` pour une compression inconnue, ou au-delà de
 * `limit` octets une fois décompressé (lu par morceaux, arrêté dès qu'il dépasse).
 */
export async function readEntry(
  bytes: Uint8Array,
  entry: ZipEntry,
  limit = MAX_ENTRY_SIZE,
): Promise<Uint8Array | null> {
  const raw = rawEntry(bytes, entry);
  if (entry.method === 0) return raw.length <= limit ? raw : null;
  if (entry.method !== 8) return null;
  // Copie : le flux ne doit pas garder une vue sur tout le contenu de la cellule.
  const reader = new Blob([raw.slice()])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Texte (UTF-8) d'un fichier de l'archive par son nom ; `null` s'il n'y est pas. */
export async function readText(bytes: Uint8Array, entries: ZipEntry[], name: string) {
  const entry = entries.find((e) => e.name === name);
  const content = entry && (await readEntry(bytes, entry));
  return content ? new TextDecoder().decode(content) : null;
}

/** Nature d'un document rangé dans une archive. */
export type ZipKind = 'docx' | 'xlsx' | 'pptx' | 'odt' | 'ods' | 'odp' | 'epub' | 'zip';

const MIMETYPES: Record<string, ZipKind> = {
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/epub+zip': 'epub',
};

/** Nature du document d'une archive ZIP (Word, Excel…), `null` si ce n'en est pas une. */
export function zipKind(bytes: Uint8Array): ZipKind | null {
  const entries = zipEntries(bytes);
  if (!entries) return null;
  const mimetype = entries.find((e) => e.name === 'mimetype' && e.method === 0 && e.size < 256);
  if (mimetype) {
    const kind = MIMETYPES[new TextDecoder().decode(rawEntry(bytes, mimetype)).trim()];
    if (kind) return kind;
  }
  const has = (name: string) => entries.some((e) => e.name === name);
  if (has('word/document.xml')) return 'docx';
  if (has('xl/workbook.xml')) return 'xlsx';
  if (has('ppt/presentation.xml')) return 'pptx';
  return 'zip';
}

/* Écriture (démonstration, tests) */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Archive ZIP aux fichiers rangés tels quels (sans compression), lisible par tout outil. */
export function storedZip(files: [name: string, content: string | Uint8Array][]): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? encoder.encode(content) : content;
    const nameBytes = encoder.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const l = view(local);
    l.setUint32(0, LOCAL_HEADER, true);
    l.setUint16(4, 20, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    const entry = new Uint8Array(46 + nameBytes.length);
    const c = view(entry);
    c.setUint32(0, CENTRAL_HEADER, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, nameBytes.length, true);
    c.setUint32(42, offset, true);
    entry.set(nameBytes, 46);
    parts.push(local, data);
    central.push(entry);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, e) => sum + e.length, 0);
  const end = new Uint8Array(22);
  const e = view(end);
  e.setUint32(0, END_OF_CENTRAL, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...parts, ...central, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
