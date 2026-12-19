// Visionneuse des valeurs binaires (BLOB, RAW, bytea, varbinary…) : nature du contenu
// reconnue à ses premiers octets (images, PDF, documents Office et OpenDocument, archives,
// sons, vidéos, textes, JSON, XML) ou à l'aperçu de la grille (`previewInfo`), texte décodé,
// vidage hexadécimal par lignes de 16 octets, extension proposée à l'enregistrement. Module
// sans état, testé (`blob.test.ts`).

/** Nature d'un contenu binaire, pour choisir la vue et l'extension. */
export type BlobKind =
  | 'png'
  | 'jpeg'
  | 'gif'
  | 'webp'
  | 'bmp'
  | 'ico'
  | 'svg'
  | 'pdf'
  | 'docx'
  | 'xlsx'
  | 'pptx'
  | 'odt'
  | 'ods'
  | 'odp'
  | 'epub'
  | 'doc'
  | 'xls'
  | 'ppt'
  | 'msg'
  | 'ole'
  | 'rtf'
  | 'eml'
  | 'mp3'
  | 'wav'
  | 'mp4'
  | 'zip'
  | 'gzip'
  | 'json'
  | 'xml'
  | 'html'
  | 'markdown'
  | 'text'
  | 'binary';

/** Encodages proposés pour lire un contenu en texte. */
export type TextEncoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252';

export interface BlobInfo {
  kind: BlobKind;
  /** Type MIME (affichage d'une image, enregistrement). */
  mime: string;
  extension: string;
  /** Image affichable dans la fenêtre. */
  image: boolean;
  /** Contenu lisible en texte, et son encodage probable. */
  text: boolean;
  encoding: TextEncoding;
}

import type { CellValue, ColumnMeta } from './types';
import { oleKind, readCfb } from './cfb';
import { looksLikeEml } from './email';
import { looksLikeMarkdown } from './longText';
import { zipKind } from './zip';

const starts = (bytes: Uint8Array, signature: number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** Encodage d'un texte d'après sa marque d'ordre des octets, sinon UTF-8. */
export function textEncoding(bytes: Uint8Array): TextEncoding {
  if (starts(bytes, [0xff, 0xfe])) return 'utf-16le';
  if (starts(bytes, [0xfe, 0xff])) return 'utf-16be';
  // Sans marque : UTF-16 si un octet sur deux est nul (texte occidental).
  const sample = bytes.subarray(0, 512);
  let evenZero = 0;
  let oddZero = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] !== 0) continue;
    if (i % 2) oddZero++;
    else evenZero++;
  }
  if (sample.length >= 4 && oddZero > sample.length / 3 && evenZero === 0) return 'utf-16le';
  if (sample.length >= 4 && evenZero > sample.length / 3 && oddZero === 0) return 'utf-16be';
  return 'utf-8';
}

/** Texte d'un contenu dans un encodage (caractères invalides remplacés). */
export function decodeText(bytes: Uint8Array, encoding: TextEncoding): string {
  const text = new TextDecoder(encoding, { fatal: false }).decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Début d'un SVG : `<svg` après une éventuelle déclaration XML et des commentaires. Lu pas à
 * pas : une expression régulière avec `(<!--…-->)*` pouvait boucler longuement (ReDoS).
 */
function startsWithSvg(head: string): boolean {
  let rest = head.replace(/^<\?xml[^>]*>/, '').trimStart();
  while (rest.startsWith('<!--')) {
    const end = rest.indexOf('-->', 4);
    if (end < 0) return false;
    rest = rest.slice(end + 3).trimStart();
  }
  return /^<svg[\s>]/.test(rest);
}

/** Le contenu se lit-il comme du texte (peu de caractères de contrôle) ? */
function looksLikeText(text: string): boolean {
  if (!text) return true;
  const sample = text.slice(0, 4096);
  let control = 0;
  for (const c of sample) {
    const code = c.charCodeAt(0);
    if (code === 0xfffd || (code < 32 && c !== '\n' && c !== '\r' && c !== '\t')) control++;
  }
  return control <= sample.length * 0.02;
}

const INFO: Record<BlobKind, [mime: string, extension: string]> = {
  png: ['image/png', 'png'],
  jpeg: ['image/jpeg', 'jpg'],
  gif: ['image/gif', 'gif'],
  webp: ['image/webp', 'webp'],
  bmp: ['image/bmp', 'bmp'],
  ico: ['image/x-icon', 'ico'],
  svg: ['image/svg+xml', 'svg'],
  pdf: ['application/pdf', 'pdf'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
  odt: ['application/vnd.oasis.opendocument.text', 'odt'],
  ods: ['application/vnd.oasis.opendocument.spreadsheet', 'ods'],
  odp: ['application/vnd.oasis.opendocument.presentation', 'odp'],
  epub: ['application/epub+zip', 'epub'],
  doc: ['application/msword', 'doc'],
  xls: ['application/vnd.ms-excel', 'xls'],
  ppt: ['application/vnd.ms-powerpoint', 'ppt'],
  msg: ['application/vnd.ms-outlook', 'msg'],
  // Conteneur OLE dont les flux ne disent pas la nature (ou seuls ses premiers octets connus).
  ole: ['application/x-ole-storage', 'bin'],
  rtf: ['application/rtf', 'rtf'],
  eml: ['message/rfc822', 'eml'],
  mp3: ['audio/mpeg', 'mp3'],
  wav: ['audio/wav', 'wav'],
  mp4: ['video/mp4', 'mp4'],
  zip: ['application/zip', 'zip'],
  gzip: ['application/gzip', 'gz'],
  json: ['application/json', 'json'],
  xml: ['application/xml', 'xml'],
  html: ['text/html', 'html'],
  markdown: ['text/markdown', 'md'],
  text: ['text/plain', 'txt'],
  binary: ['application/octet-stream', 'bin'],
};

const IMAGES: BlobKind[] = ['png', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svg'];
const TEXTS: BlobKind[] = ['svg', 'json', 'xml', 'html', 'markdown', 'eml', 'text', 'rtf'];

/** Famille d'un contenu : icône de la grille, vue proposée par la visionneuse. */
export type BlobFamily =
  | 'image'
  | 'pdf'
  | 'document'
  | 'sheet'
  | 'slides'
  | 'email'
  | 'archive'
  | 'audio'
  | 'video'
  | 'text'
  | 'binary';

const FAMILIES: Partial<Record<BlobKind, BlobFamily>> = {
  pdf: 'pdf',
  docx: 'document',
  odt: 'document',
  epub: 'document',
  doc: 'document',
  ole: 'document',
  rtf: 'document',
  xlsx: 'sheet',
  ods: 'sheet',
  xls: 'sheet',
  pptx: 'slides',
  odp: 'slides',
  ppt: 'slides',
  eml: 'email',
  msg: 'email',
  zip: 'archive',
  gzip: 'archive',
  mp3: 'audio',
  wav: 'audio',
  mp4: 'video',
  binary: 'binary',
};

export const blobFamily = (kind: BlobKind): BlobFamily =>
  FAMILIES[kind] ?? (IMAGES.includes(kind) ? 'image' : 'text');

/**
 * Documents lus par la visionneuse (vue « Document ») : PDF, Office (récent ou 97-2003),
 * OpenDocument, ZIP, messages (.eml, .msg), Markdown.
 */
export const DOCUMENT_KINDS: BlobKind[] = [
  'pdf',
  'docx',
  'xlsx',
  'pptx',
  'doc',
  'xls',
  'ppt',
  'odt',
  'ods',
  'odp',
  'zip',
  'epub',
  'eml',
  'msg',
  'markdown',
];

/**
 * Nature d'un contenu d'après ses premiers octets (ou son texte). `partial` : seuls les
 * premiers octets sont connus (aperçu de la grille) : un JSON coupé reste du JSON.
 */
export function blobKind(bytes: Uint8Array, partial = false): BlobKind {
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (starts(bytes, ascii('GIF87a')) || starts(bytes, ascii('GIF89a'))) return 'gif';
  if (starts(bytes, ascii('RIFF')) && starts(bytes, ascii('WEBP'), 8)) return 'webp';
  if (starts(bytes, ascii('BM')) && bytes.length > 26) return 'bmp';
  if (starts(bytes, [0, 0, 1, 0]) && bytes.length > 22) return 'ico';
  if (starts(bytes, ascii('%PDF-'))) return 'pdf';
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04])) return (!partial && zipKind(bytes)) || 'zip';
  if (starts(bytes, [0x1f, 0x8b])) return 'gzip';
  if (starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    // Conteneur entier : ses flux disent s'il s'agit d'un .doc, .xls, .ppt ou .msg.
    const cfb = partial ? null : readCfb(bytes);
    return cfb ? oleKind(cfb) : 'ole';
  }
  if (starts(bytes, ascii('{\\rtf'))) return 'rtf';
  if (starts(bytes, ascii('ID3')) || starts(bytes, [0xff, 0xfb])) return 'mp3';
  if (starts(bytes, ascii('RIFF')) && starts(bytes, ascii('WAVE'), 8)) return 'wav';
  if (starts(bytes, ascii('ftyp'), 4)) return 'mp4';
  const text = decodeText(bytes.subarray(0, 8192), textEncoding(bytes));
  if (!looksLikeText(text)) return 'binary';
  const head = text.trimStart().slice(0, 512).toLowerCase();
  if (startsWithSvg(head)) return 'svg';
  if (/^<!doctype html|^<html[\s>]/.test(head)) return 'html';
  if (head.startsWith('<?xml') || /^<[a-z_][\w.-]*[\s>/]/.test(head)) return 'xml';
  if (looksLikeEml(text)) return 'eml';
  if (/^[[{]/.test(head)) {
    if (partial) return /^(\{\s*"|\[\s*[[{"\d-]|\[\s*\])/.test(head) ? 'json' : 'text';
    try {
      JSON.parse(decodeText(bytes, textEncoding(bytes)));
      return 'json';
    } catch {
      return 'text';
    }
  }
  return looksLikeMarkdown(text) ? 'markdown' : 'text';
}

/** Ce que la visionneuse sait d'un contenu (`kind` : nature déjà connue, celle du moteur). */
export function blobInfo(bytes: Uint8Array, known?: BlobKind): BlobInfo {
  const kind = known ?? blobKind(bytes);
  const [mime, extension] = INFO[kind];
  return {
    kind,
    mime,
    extension,
    image: IMAGES.includes(kind),
    text: TEXTS.includes(kind),
    encoding: textEncoding(bytes),
  };
}

/** Taille lisible (« 12,3 Ko ») dans la langue `locale`. */
export function byteSize(size: number, locale: string, units: [string, string, string, string]) {
  const [b, kb, mb, gb] = units;
  if (size < 1024) return `${size.toLocaleString(locale)} ${b}`;
  const scaled = [kb, mb, gb].reduce<[number, string]>(
    (acc, unit, i) => (size >= 1024 ** (i + 1) ? [size / 1024 ** (i + 1), unit] : acc),
    [size, b],
  );
  return `${scaled[0].toLocaleString(locale, { maximumFractionDigits: 1 })} ${scaled[1]}`;
}

/** Octets par ligne du vidage hexadécimal. */
export const HEX_WIDTH = 16;

/** Ligne `index` du vidage : position, octets en hexadécimal, caractères imprimables. */
export function hexLine(bytes: Uint8Array, index: number) {
  const start = index * HEX_WIDTH;
  const chunk = bytes.subarray(start, start + HEX_WIDTH);
  const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, '0').toUpperCase());
  return {
    offset: start.toString(16).padStart(8, '0').toUpperCase(),
    // Un espace de plus au milieu : deux groupes de huit octets, comme les éditeurs hexa.
    hex: [hex.slice(0, 8).join(' '), hex.slice(8).join(' ')].filter(Boolean).join('  '),
    ascii: Array.from(chunk, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '·')).join(''),
  };
}

/** Contenu entier en hexadécimal (`0x…`), pour le copier. */
export const hexText = (bytes: Uint8Array) =>
  `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('')}`;

/** Contenu en base64 (affichage d'une image en `data:`, copie). */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // Par tranches : `String.fromCharCode(...bytes)` dépasse la pile au-delà de ~100 Ko.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Texte mis en forme : JSON indenté, sinon tel quel. */
export function prettyText(text: string, kind: BlobKind): string {
  if (kind !== 'json') return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** Natures qu'indique le moteur après la taille (archives lues par `blob.rs`). */
const ENGINE_KINDS = new Set<string>([
  'docx',
  'xlsx',
  'pptx',
  'odt',
  'ods',
  'odp',
  'epub',
  'zip',
  'doc',
  'xls',
  'ppt',
  'msg',
]);

/**
 * Nature et taille d'une valeur binaire d'après son aperçu dans la grille (« 0x89504E47…
 * (27845 octets) », « 0x504B0304… (18342 octets, docx) ») ; `null` si ce n'en est pas un.
 */
export function previewInfo(preview: string): { kind: BlobKind; size: number } | null {
  const m = /^0x([0-9A-F]*)(?:… \((\d+) octets(?:, ([a-z0-9]+))?\))?$/i.exec(preview);
  if (!m || m[1].length % 2) return null;
  const bytes = new Uint8Array(m[1].length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(m[1].slice(i * 2, i * 2 + 2), 16);
  const engine = m[3] && ENGINE_KINDS.has(m[3]) ? (m[3] as BlobKind) : null;
  return {
    kind: engine ?? blobKind(bytes, m[2] !== undefined),
    size: m[2] !== undefined ? Number(m[2]) : bytes.length,
  };
}

/** Colonnes qui portent souvent le nom du fichier rangé dans une colonne binaire voisine. */
const NAME_COLUMN =
  /^(file_?name|filename|nom_?(de_?)?fichier|fichier|document_?name|nom_?document|name|nom)$/i;

/**
 * Nom de fichier d'une valeur binaire : celui d'une colonne voisine (`file_name`, `nom_fichier`…)
 * s'il y en a une, avec l'extension du contenu s'il n'en a pas ; sinon `colonne_ligne.ext`.
 */
export function blobFileName(
  columns: ColumnMeta[],
  row: readonly CellValue[] | undefined,
  column: number,
  extension: string,
  rowNumber: number,
): string {
  const index = columns.findIndex((c, i) => i !== column && NAME_COLUMN.test(c.name));
  const value = index >= 0 ? row?.[index] : null;
  if (typeof value === 'string' && value.trim()) {
    const name = value.trim().replace(/[\\/:*?"<>|]+/g, '_');
    return /\.[a-z0-9]{1,5}$/i.test(name) ? name : `${name}.${extension}`;
  }
  return `${(columns[column]?.name ?? 'contenu').toLowerCase()}_${rowNumber}.${extension}`;
}
