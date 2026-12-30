/**
 * Règles de l'APK publié (`scripts/android-release.mjs`), sans accès au disque : nom du fichier,
 * réglages de signature écrits pour Gradle, lecture des outils du SDK et contrôle du paquet.
 */

export const APPLICATION = 'io.github.mrbiggleux.datanuki';

/** Nom de l'APK dans une release ; sa fin est cherchée par l'application (`updates.rs`, `SUFFIX`). */
export const apkName = (version) => `Datanuki_${version}_android-arm64.apk`;

/** Code de version que Tauri tire de `x.y.z` : Android refuse d'installer un code plus petit. */
export function versionCode(version) {
  const [major, minor, patch] = version.split(/[-+]/)[0].split('.').map(Number);
  return major * 1_000_000 + minor * 1000 + patch;
}

/** Fichier `.properties` de Java : tout caractère qui n'est ni lettre ni chiffre y est échappé. */
export function properties(values) {
  const escape = (text) =>
    [...text]
      .flatMap((c) =>
        /[A-Za-z0-9]/.test(c) ? c : [...Array(c.length).keys()].map((i) => unit(c, i)),
      )
      .join('');
  const unit = (c, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`;
  return Object.entries(values)
    .map(([key, value]) => `${key}=${escape(value)}\n`)
    .join('');
}

/** Empreinte SHA-256 d'un certificat, telle qu'elle se compare : 64 chiffres hexadécimaux. */
export const fingerprint = (text) => text.replace(/[^0-9a-f]/gi, '').toLowerCase();

/** Même empreinte, telle que Google et `keytool` l'écrivent (`AB:CD:…`). */
export const readable = (digest) => digest.toUpperCase().match(/../g).join(':');

/** Sortie de `apksigner verify --print-certs` : signataires de l'APK. */
export function signers(output) {
  const found = new Map();
  // « Signer #1 certificate DN: … », ou « V2 Signer: certificate DN: … » selon la version.
  for (const [, signer, field, value] of output.matchAll(
    /^(.*?[Ss]igner.*?):? certificate (DN|SHA-256 digest): (.+)$/gm,
  ))
    found.set(signer, { ...found.get(signer), [field === 'DN' ? 'name' : 'digest']: value.trim() });
  const unique = new Map([...found.values()].map((s) => [s.digest, s]));
  return [...unique.values()];
}

/** Sortie de `aapt2 dump badging` : ce que l'APK dit de lui-même. */
export function badging(output) {
  const first = /^package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'/m.exec(
    output,
  );
  if (!first) throw new Error('aapt2 : description de l’APK illisible');
  const abis = /^native-code: (.+)$/m.exec(output)?.[1] ?? '';
  return {
    name: first[1],
    versionCode: Number(first[2]),
    versionName: first[3],
    abis: [...abis.matchAll(/'([^']+)'/g)].map((m) => m[1]),
    debuggable: /^application-debuggable/m.test(output),
  };
}

/**
 * Raisons de ne pas publier cet APK (liste vide : il peut l'être). `expected` : empreinte du
 * certificat habituel, quand elle est connue ; une autre clé empêcherait toute mise à jour.
 */
export function problems({ version, info, certificates, classes, expected }) {
  const found = [];
  const want = (ok, text) => ok || found.push(text);
  want(info.name === APPLICATION, `application ${info.name} au lieu de ${APPLICATION}`);
  want(info.versionName === version, `version ${info.versionName} au lieu de ${version}`);
  want(
    info.versionCode === versionCode(version),
    `code de version ${info.versionCode} au lieu de ${versionCode(version)}`,
  );
  want(info.abis.join() === 'arm64-v8a', `processeurs : ${info.abis.join(', ') || 'aucun'}`);
  want(!info.debuggable, 'APK de débogage');
  // Appelées par leur nom depuis Rust : une règle ProGuard perdue les renommerait sans erreur.
  want(classes, 'classe Native absente (proguard-rules.pro)');
  want(certificates.length === 1, `${certificates.length} signataire(s) au lieu d'un`);
  const [own] = certificates;
  want(!/CN=Android Debug/i.test(own?.name ?? ''), 'signé avec une clé de débogage');
  if (expected)
    want(
      own && fingerprint(own.digest) === fingerprint(expected),
      'signé avec une autre clé que les versions précédentes',
    );
  return found;
}
