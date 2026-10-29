// Messages électroniques d'une valeur binaire : .eml (MIME) lu ici, .msg (Outlook) lu par
// `oleDocs.ts`, même modèle pour la visionneuse (en-têtes, texte, HTML, pièces jointes). Le
// HTML n'est jamais injecté dans l'application : il s'affiche dans un cadre isolé, sans script
// ni ressource extérieure (`emailHtmlDocument`). Module testé (`email.test.ts`).

export interface EmailAttachment {
  name: string;
  mime: string;
  bytes: Uint8Array;
  /** Identifiant d'une image intégrée au HTML (`cid:`). */
  contentId?: string;
}

export interface Email {
  subject: string;
  from: string;
  to: string;
  cc: string;
  date: string;
  text?: string;
  html?: string;
  attachments: EmailAttachment[];
}

/** Octets → texte, un caractère par octet (en-têtes et corps encodés restent tels quels). */
export function binaryString(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

const toBytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);

/** Texte dans un encodage (étiquette inconnue : UTF-8). */
export function decodeCharset(bytes: Uint8Array, charset = 'utf-8'): string {
  try {
    return new TextDecoder(charset.trim().toLowerCase() || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

function base64(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  try {
    return toBytes(atob(clean + '='.repeat((4 - (clean.length % 4)) % 4)));
  } catch {
    return new Uint8Array();
  }
}

function quotedPrintable(text: string, header = false): Uint8Array {
  const source = header ? text.replace(/_/g, ' ') : text.replace(/=\r?\n/g, '');
  return toBytes(
    source.replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    ),
  );
}

/** En-tête décodé (mots encodés RFC 2047 : `=?utf-8?B?…?=`, `=?iso-8859-1?Q?…?=`). */
export function decodeHeader(value: string): string {
  return value
    .replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, '$1')
    .replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset: string, enc: string, data: string) =>
      decodeCharset(
        enc.toUpperCase() === 'B' ? base64(data) : quotedPrintable(data, true),
        charset.split('*')[0],
      ),
    );
}

interface Part {
  headers: Map<string, string>;
  body: string;
}

function splitPart(raw: string): Part {
  const match = /\r?\n\r?\n/.exec(raw);
  const head = match ? raw.slice(0, match.index) : raw;
  const body = match ? raw.slice(match.index + match[0].length) : '';
  const headers = new Map<string, string>();
  // Lignes repliées : une ligne qui commence par une espace continue la précédente.
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':');
    if (at <= 0) continue;
    const name = line.slice(0, at).trim().toLowerCase();
    if (!headers.has(name)) headers.set(name, line.slice(at + 1).trim());
  }
  return { headers, body };
}

/** Valeur principale et paramètres d'un en-tête (`text/plain; charset="utf-8"`). */
export function headerParams(value = ''): { value: string; params: Record<string, string> } {
  const [main, ...rest] = value.split(';');
  const params: Record<string, string> = {};
  for (const item of rest) {
    const at = item.indexOf('=');
    if (at < 0) continue;
    let key = item.slice(0, at).trim().toLowerCase();
    let v = item
      .slice(at + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1');
    // RFC 2231 : `filename*=utf-8''nom%C3%A9.pdf`.
    if (key.endsWith('*')) {
      key = key.slice(0, -1);
      const parts = /^([^']*)'[^']*'(.*)$/.exec(v);
      try {
        v = parts ? decodeURIComponent(parts[2]) : decodeURIComponent(v);
      } catch {
        // Laissé tel quel.
      }
    }
    params[key] = v;
  }
  return { value: main.trim().toLowerCase(), params };
}

function decodeBody(part: Part): Uint8Array {
  const encoding = (part.headers.get('content-transfer-encoding') ?? '').toLowerCase();
  if (encoding === 'base64') return base64(part.body);
  if (encoding === 'quoted-printable') return quotedPrintable(part.body);
  return toBytes(part.body);
}

function walk(part: Part, email: Email, depth = 0) {
  const type = headerParams(part.headers.get('content-type') ?? 'text/plain');
  const disposition = headerParams(part.headers.get('content-disposition'));
  if (type.value.startsWith('multipart/') && type.params.boundary && depth < 20) {
    const boundary = `--${type.params.boundary}`;
    const sections = part.body.split(boundary).slice(1);
    for (const section of sections) {
      if (section.startsWith('--')) break;
      // Le saut de ligne avant la frontière lui appartient (RFC 2046), pas à la partie.
      walk(splitPart(section.replace(/^\r?\n/, '').replace(/\r?\n$/, '')), email, depth + 1);
    }
    return;
  }
  const name = decodeHeader(disposition.params.filename ?? type.params.name ?? '');
  const bytes = decodeBody(part);
  const inline = disposition.value !== 'attachment' && !name;
  if (inline && type.value === 'text/plain' && email.text === undefined)
    email.text = decodeCharset(bytes, type.params.charset);
  else if (inline && type.value === 'text/html' && email.html === undefined)
    email.html = decodeCharset(bytes, type.params.charset);
  else
    email.attachments.push({
      name: name || (type.value === 'message/rfc822' ? 'message.eml' : 'piece-jointe'),
      mime: type.value,
      bytes,
      contentId: part.headers.get('content-id')?.replace(/^<|>$/g, ''),
    });
}

/** Message .eml (MIME) : en-têtes, corps texte et HTML, pièces jointes. */
export function parseEml(bytes: Uint8Array): Email {
  const part = splitPart(binaryString(bytes));
  const header = (name: string) => decodeHeader(part.headers.get(name) ?? '');
  const email: Email = {
    subject: header('subject'),
    from: header('from'),
    to: header('to'),
    cc: header('cc'),
    date: header('date'),
    attachments: [],
  };
  walk(part, email);
  return email;
}

/** Le texte a-t-il l'air d'un message .eml ? (en-têtes RFC 5322 en tête du contenu) */
export function looksLikeEml(text: string): boolean {
  const head = text.slice(0, 2048);
  const names = [...head.matchAll(/^([A-Za-z-]+):/gm)].map((m) => m[1].toLowerCase());
  const known = [
    'from',
    'to',
    'subject',
    'date',
    'message-id',
    'mime-version',
    'received',
    'return-path',
  ];
  return /^[A-Za-z-]+:/.test(head) && names.filter((n) => known.includes(n)).length >= 2;
}

/** Date lisible dans la langue de l'interface (texte d'origine s'il ne se lit pas). */
export function emailDate(date: string, locale: string): string {
  const time = Date.parse(date);
  return Number.isNaN(time)
    ? date
    : new Date(time).toLocaleString(locale, { dateStyle: 'full', timeStyle: 'short' });
}

/**
 * Document du cadre isolé qui affiche le HTML d'un message : images intégrées (`cid:`) en
 * `data:`, et une politique de sécurité qui interdit scripts et ressources extérieures (aucun
 * pixel espion chargé). Fond clair (couleurs du système en schéma clair) : les messages HTML
 * sont presque toujours écrits pour lui.
 */
export function emailHtmlDocument(email: Email): string {
  let html = email.html ?? '';
  for (const a of email.attachments)
    if (a.contentId && a.mime.startsWith('image/')) {
      let binary = '';
      for (let i = 0; i < a.bytes.length; i += 0x8000)
        binary += String.fromCharCode(...a.bytes.subarray(i, i + 0x8000));
      html = html.split(`cid:${a.contentId}`).join(`data:${a.mime};base64,${btoa(binary)}`);
    }
  const policy = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><base target="_blank"><style>:root{color-scheme:light}body{font-family:system-ui,sans-serif;font-size:14px;margin:12px;color:CanvasText;background:Canvas}img{max-width:100%}</style></head><body>${html}</body></html>`;
}
