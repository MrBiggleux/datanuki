// Empreinte SCRAM-SHA-256 d'un mot de passe PostgreSQL, calculée ici (WebCrypto) comme le fait
// `\password` de psql : `ALTER ROLE … PASSWORD 'SCRAM-SHA-256$…'` n'envoie jamais le mot de
// passe en clair, qui finirait sinon dans les journaux du serveur (log_statement) et dans
// pg_stat_statements. Format : RFC 5802 et `scram_build_secret` de PostgreSQL.

/** Itérations par défaut de PostgreSQL (`scram_iterations`). */
export const SCRAM_ITERATIONS = 4096;

const encoder = new TextEncoder();

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function hmac(
  key: Uint8Array<ArrayBuffer>,
  message: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, encoder.encode(message)));
}

/**
 * Empreinte d'un mot de passe ; `salt` (16 octets) tiré au hasard sauf pour les tests. Le
 * mot de passe est normalisé en NFKC (l'essentiel de SASLprep, que PostgreSQL applique).
 */
export async function scramSha256(
  password: string,
  salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16)),
  iterations = SCRAM_ITERATIONS,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password.normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const salted = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256),
  );
  const clientKey = await hmac(salted, 'Client Key');
  const storedKey = new Uint8Array(await crypto.subtle.digest('SHA-256', clientKey));
  const serverKey = await hmac(salted, 'Server Key');
  return `SCRAM-SHA-256$${iterations}:${base64(salt)}$${base64(storedKey)}:${base64(serverKey)}`;
}
