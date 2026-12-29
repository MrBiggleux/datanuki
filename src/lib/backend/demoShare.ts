// Démonstration : partage de connexions aux mêmes formats que le moteur (`share.rs` : `DNK1.`
// pour une seule, `DNK2.` pour plusieurs, puis base64url des itérations, du sel, du nonce et du chiffré AES-256-GCM ; clé
// PBKDF2-HMAC-SHA256), par WebCrypto. Un texte produit par l'application s'ouvre ici, et
// inversement.

import type { EngineError } from '../../i18n/errors';
import type { ConnectionConfig, SharePreview } from '../types';

const engineError = (code: string, detail?: string, subject?: string): EngineError => ({
  code,
  detail,
  subject,
});

/** Préfixe du texte et données authentifiées avec lui : une connexion seule, ou plusieurs. */
const ONE = { prefix: 'DNK1.', aad: new TextEncoder().encode('datanuki-share-v1') };
const MANY = { prefix: 'DNK2.', aad: new TextEncoder().encode('datanuki-share-v2') };
const ITERATIONS = 600_000;
const SALT_LEN = 16;
const NONCE_LEN = 12;
const MIN_PASSPHRASE = 8;

interface SharedConnection {
  config: ConnectionConfig;
  password?: string;
  /** Identifiant chez qui la partage. */
  origin?: string;
}

/** Contenu d'un partage, comme `Shared` du moteur. */
export interface DemoShared {
  connections: SharedConnection[];
  sharedAt: number;
  expiresAt?: number;
}

/** Contenu chiffré au format `DNK1` : la connexion à la racine. */
type SharedOne = SharedConnection & Omit<DemoShared, 'connections'>;

const toBase64Url = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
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
  const { connections, ...dates } = shared;
  if (!connections.length) throw engineError('missingParameter', undefined, 'connections');
  const { prefix, aad } = connections.length === 1 ? ONE : MANY;
  const content = connections.length === 1 ? { ...connections[0], ...dates } : shared;
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_LEN));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad },
      await key(passphrase, salt, ITERATIONS),
      new TextEncoder().encode(JSON.stringify(content)),
    ),
  );
  const bytes = new Uint8Array(4 + SALT_LEN + NONCE_LEN + data.length);
  new DataView(bytes.buffer).setUint32(0, ITERATIONS);
  bytes.set(salt, 4);
  bytes.set(nonce, 4 + SALT_LEN);
  bytes.set(data, 4 + SALT_LEN + NONCE_LEN);
  return prefix + toBase64Url(bytes);
}

/** Déchiffre un partage (blancs ignorés) ; mêmes erreurs que le moteur. */
export async function openShare(
  text: string,
  passphrase: string,
  now = Date.now(),
): Promise<DemoShared> {
  const compact = text.replace(/\s+/g, '');
  const format = [ONE, MANY].find((f) => compact.startsWith(f.prefix));
  if (!format) throw engineError('unsupported', undefined, 'DNK1');
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = fromBase64Url(compact.slice(format.prefix.length));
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
        additionalData: format.aad,
      },
      await key(passphrase, bytes.slice(4, 4 + SALT_LEN), iterations),
      bytes.slice(4 + SALT_LEN + NONCE_LEN),
    );
    const content = JSON.parse(new TextDecoder().decode(plain)) as DemoShared | SharedOne;
    if ('connections' in content) shared = content;
    else {
      const { config, password, origin, ...dates } = content;
      shared = { connections: [{ config, password, origin }], ...dates };
    }
  } catch {
    throw engineError('wrongPassword');
  }
  if (shared.expiresAt !== undefined && shared.expiresAt < now) throw engineError('shareExpired');
  return shared;
}

export const sharePreview = (shared: DemoShared): SharePreview => ({
  connections: shared.connections.map(({ config, password, origin }) => ({
    config,
    hasPassword: !!password,
    ...(origin ? { origin } : {}),
  })),
  sharedAt: shared.sharedAt,
  ...(shared.expiresAt !== undefined ? { expiresAt: shared.expiresAt } : {}),
});
