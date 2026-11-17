// Démonstration : environnement chiffré au même format que le moteur (`environment.rs` :
// PBKDF2-HMAC-SHA256, AES-256-GCM, enveloppe JSON), par WebCrypto ; le fichier exporté est
// téléchargé, le fichier choisi lu dans le navigateur.

import type { EngineError } from '../../i18n/errors';

const engineError = (code: string, detail?: string, subject?: string): EngineError => ({
  code,
  detail,
  subject,
});

const FORMAT = 'datanuki-environment';
const AAD = new TextEncoder().encode('datanuki-environment-v1');
const ITERATIONS = 600_000;

interface Envelope {
  format: string;
  version: number;
  kdf: string;
  iterations: number;
  salt: string;
  nonce: string;
  data: string;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function key(password: string, salt: BufferSource, iterations: number) {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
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

/** Chiffre le contenu (objet sérialisé en JSON) avec `password`. */
export async function sealEnvironment(content: unknown, password: string): Promise<string> {
  if (!password) throw engineError('missingParameter', undefined, 'password');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: AAD },
      await key(password, salt, ITERATIONS),
      new TextEncoder().encode(JSON.stringify(content)),
    ),
  );
  const envelope: Envelope = {
    format: FORMAT,
    version: 1,
    kdf: 'pbkdf2-sha256',
    iterations: ITERATIONS,
    salt: toBase64(salt),
    nonce: toBase64(nonce),
    data: toBase64(data),
  };
  return JSON.stringify(envelope, null, 2);
}

/** Déchiffre un environnement ; mot de passe faux ou fichier abîmé : `wrongPassword`. */
export async function openEnvironment<T>(text: string, password: string): Promise<T> {
  let envelope: Envelope;
  try {
    envelope = JSON.parse(text) as Envelope;
  } catch {
    throw engineError('unsupported', undefined, FORMAT);
  }
  // Garde-fou du moteur (`environment.rs`) : un nombre d'itérations absurde est refusé.
  const iterations = envelope.iterations;
  if (
    envelope.format !== FORMAT ||
    envelope.kdf !== 'pbkdf2-sha256' ||
    !Number.isInteger(iterations) ||
    iterations <= 0 ||
    iterations > 10 * ITERATIONS
  )
    throw engineError('unsupported', undefined, FORMAT);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.nonce), additionalData: AAD },
      await key(password, fromBase64(envelope.salt), envelope.iterations),
      fromBase64(envelope.data),
    );
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  } catch {
    throw engineError('wrongPassword');
  }
}
