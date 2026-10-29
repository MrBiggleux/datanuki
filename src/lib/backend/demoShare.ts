// Démonstration : partage d'une connexion au même format que le moteur (`share.rs` :
// `DNK1.` + base64url des itérations, du sel, du nonce et du chiffré AES-256-GCM ; clé
// PBKDF2-HMAC-SHA256), par WebCrypto. Un texte produit par l'application s'ouvre ici, et
// inversement.

import type { EngineError } from '../../i18n/errors';
import type { ConnectionConfig, SharePreview } from '../types';

const engineError = (code: string, detail?: string, subject?: string): EngineError => ({
  code,
  detail,
  subject,
});

const PREFIX = 'DNK1.';
const AAD = new TextEncoder().encode('datanuki-share-v1');
const ITERATIONS = 600_000;
const SALT_LEN = 16;
const NONCE_LEN = 12;
const MIN_PASSPHRASE = 8;

/** Contenu chiffré, comme `Shared` du moteur. */
export interface DemoShared {
  config: ConnectionConfig;
  password?: string;
  sharedAt: number;
  expiresAt?: number;
}

const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base = text.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base + '='.repeat((4 - (base.length % 4)) % 4)), (c) =>
    c.charCodeAt(0),
  );
}

async function key(passphrase: string, salt: BufferSource, iterations: number) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Chiffre un partage avec `passphrase` (8 caractères au moins). */
export async function sealShare(shared: DemoShared, passphrase: string): Promise<string> {
  if ([...passphrase].length < MIN_PASSPHRASE)
    throw engineError('missingParameter', undefined, 'passphrase');
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: AAD },
      await key(passphrase, salt, ITERATIONS),
      new TextEncoder().encode(JSON.stringify(shared)),
    ),
  );
  const bytes = new Uint8Array(4 + SALT_LEN + NONCE_LEN + data.length);
  new DataView(bytes.buffer).setUint32(0, ITERATIONS);
  bytes.set(salt, 4);
  bytes.set(nonce, 4 + SALT_LEN);
  bytes.set(data, 4 + SALT_LEN + NONCE_LEN);
  return PREFIX + toBase64Url(bytes);
}

/** Déchiffre un partage (blancs ignorés) ; mêmes erreurs que le moteur. */
export async function openShare(
  text: string,
  passphrase: string,
  now = Date.now(),
): Promise<DemoShared> {
  const compact = text.replace(/\s+/g, '');
  if (!compact.startsWith(PREFIX)) throw engineError('unsupported', undefined, 'DNK1');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64Url(compact.slice(PREFIX.length));
  } catch {
    throw engineError('unsupported', undefined, 'DNK1');
  }
  if (bytes.length < 4 + SALT_LEN + NONCE_LEN + 16)
    throw engineError('unsupported', undefined, 'DNK1');
  const iterations = new DataView(bytes.buffer).getUint32(0);
  if (iterations === 0 || iterations > 10 * ITERATIONS)
    throw engineError('unsupported', undefined, 'DNK1');
  let shared: DemoShared;
  try {
    const plain = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: bytes.slice(4 + SALT_LEN, 4 + SALT_LEN + NONCE_LEN),
        additionalData: AAD,
      },
      await key(passphrase, bytes.slice(4, 4 + SALT_LEN), iterations),
      bytes.slice(4 + SALT_LEN + NONCE_LEN),
    );
    shared = JSON.parse(new TextDecoder().decode(plain)) as DemoShared;
  } catch {
    throw engineError('wrongPassword');
  }
  if (shared.expiresAt !== undefined && shared.expiresAt < now) throw engineError('shareExpired');
  return shared;
}

export const sharePreview = (shared: DemoShared): SharePreview => ({
  config: shared.config,
  hasPassword: !!shared.password,
  sharedAt: shared.sharedAt,
  ...(shared.expiresAt !== undefined ? { expiresAt: shared.expiresAt } : {}),
});
