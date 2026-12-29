// Partage de connexions : phrase de passe proposée, texte reçu retrouvé dans un message
// collé ou dans un fichier, QR code (tracé SVG, image PNG) et lecture d'un QR code dans une image. Le
// chiffrement est fait par le moteur (`share.rs`). Logique testée (`share.test.ts`).

import qrcode from 'qrcode-generator';

/** Extension d'un partage enregistré en fichier (le texte, tel quel). */
export const SHARE_EXTENSION = 'dnk';
/**
 * Longueur maximale d'un texte en QR code (le plus grand, niveau de correction M) : quelques
 * connexions. Au-delà, le partage s'envoie en texte ou en fichier.
 */
export const MAX_QR_LENGTH = 2331;
/** Longueur minimale d'une phrase de passe (comme le moteur). */
export const MIN_PASSPHRASE = 8;
/** Durées de validité proposées, en heures ; `null` : sans limite. */
export const EXPIRY_HOURS = [1, 24, 168, null] as const;
export type ExpiryHours = (typeof EXPIRY_HOURS)[number];

// Sans caractères faciles à confondre en les dictant (0 / o, 1 / l / i).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * Phrase de passe aléatoire en groupes de quatre (« k7mq-x3fp-… ») : cinq groupes donnent
 * près de 100 bits, facile à dicter au téléphone. `random` remplit un tableau (tests).
 */
export function generatePassphrase(
  groups = 5,
  random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (b) => crypto.getRandomValues(b),
): string {
  const chars: string[] = [];
  // Tirage sans biais : les octets au-delà du dernier multiple de la taille sont rejetés.
  const limit = 256 - (256 % ALPHABET.length);
  while (chars.length < groups * 4) {
    for (const byte of random(new Uint8Array(groups * 8))) {
      if (byte < limit && chars.length < groups * 4) chars.push(ALPHABET[byte % ALPHABET.length]);
    }
  }
  return Array.from({ length: groups }, (_, i) => chars.slice(i * 4, i * 4 + 4).join('')).join('-');
}

/**
 * Texte d'un partage trouvé dans un message collé (phrase d'accompagnement, retours à la
 * ligne d'une messagerie, jusqu'à une ligne vide) ; `null` s'il n'y en a pas.
 */
export function extractShare(text: string): string | null {
  const found = /DNK[12]\.[\w-]+(?:\r?\n[\w-]+)*/.exec(text);
  if (!found) return null;
  const share = found[0].replace(/\s+/g, '');
  return share.length > 'DNK1.'.length ? share : null;
}

/** Le partage tient-il dans un QR code ? */
export const fitsQr = (text: string) => text.length <= MAX_QR_LENGTH;

/** Modules d'un QR code (niveau de correction M : lisible même un peu abîmé). */
export function qrModules(text: string): boolean[][] {
  const code = qrcode(0, 'M');
  code.addData(text, 'Byte');
  code.make();
  const count = code.getModuleCount();
  return Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, col) => code.isDark(row, col)),
  );
}

/**
 * Tracé SVG des modules sombres (un rectangle par suite de modules d'une ligne), décalé de
 * `margin` modules : la zone de silence exigée par les lecteurs.
 */
export function qrPath(modules: boolean[][], margin = 4): string {
  const parts: string[] = [];
  modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      parts.push(`M${start + margin} ${y + margin}h${x - start}v1h${start - x}z`);
    }
  });
  return parts.join('');
}

/**
 * Largeur d'affichage d'un QR code de `count` modules (zone de silence comprise), en pixels :
 * un nombre entier par module, deux au moins, sinon une capture d'écran ne se relit pas.
 */
export const qrWidth = (count: number, wanted = 280) =>
  count * Math.max(2, Math.floor(wanted / count));

/** Couleurs du QR code, lues dans le thème (`--qr-ink`, `--qr-paper`). */
function qrColors() {
  const style = getComputedStyle(document.documentElement);
  return {
    ink: style.getPropertyValue('--qr-ink').trim() || 'black',
    paper: style.getPropertyValue('--qr-paper').trim() || 'white',
  };
}

/** Image PNG du QR code (`cell` pixels par module, zone de silence de quatre modules). */
export async function qrPng(modules: boolean[][], cell = 8): Promise<Uint8Array> {
  const margin = 4;
  const size = (modules.length + margin * 2) * cell;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  const { ink, paper } = qrColors();
  context.fillStyle = paper;
  context.fillRect(0, 0, size, size);
  context.fillStyle = ink;
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) context.fillRect((x + margin) * cell, (y + margin) * cell, cell, cell);
    }),
  );
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('png');
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Lit le QR code d'une image (fichier choisi, image collée) : texte du partage, ou `null`
 * si l'image n'en contient pas. jsQR n'est chargé qu'à la première lecture.
 */
export async function readQrImage(image: Blob): Promise<string | null> {
  const [{ default: jsQR }, bitmap] = await Promise.all([import('jsqr'), createImageBitmap(image)]);
  // Une photo de plusieurs mégapixels ralentirait la lecture sans l'améliorer.
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const found = jsQR(context.getImageData(0, 0, width, height).data, width, height, {
    inversionAttempts: 'attemptBoth',
  });
  return found ? extractShare(found.data) : null;
}

/**
 * Partage contenu dans un fichier reçu : QR code d'une image, sinon texte d'un fichier
 * enregistré par Datanuki ; `null` s'il n'y en a pas.
 */
export async function readShareFile(file: File): Promise<string | null> {
  if (file.type.startsWith('image/')) return readQrImage(file);
  // Un partage pèse quelques Kio : inutile de lire un gros fichier choisi par erreur.
  if (file.size > 5_000_000) return null;
  return extractShare(await file.text());
}

/** Nom libre pour une connexion importée : « Ventes », sinon « Ventes (2) »… */
export function uniqueName(name: string, taken: string[]): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let i = 2; ; i++) {
    const candidate = `${name} (${i})`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/** Noms libres pour plusieurs connexions importées, différents aussi entre eux. */
export function uniqueNames(names: string[], taken: string[]): string[] {
  const used = [...taken];
  return names.map((name) => {
    const free = uniqueName(name, used);
    used.push(free);
    return free;
  });
}
