// Transfert de l'environnement vers une autre machine : réglages de l'interface (stockage
// local) joints à ce que garde le moteur, dans un fichier chiffré par un mot de passe
// (`environment.rs`). Après un import, l'application est rechargée pour tout relire.

/** Clés du stockage local transférées : celles de Datanuki, hors démonstration. */
const transferable = (key: string) =>
  key.startsWith('datanuki.') && !key.startsWith('datanuki.demo.');

/** Réglages de l'interface à exporter (thème, disposition, signets, packages de constantes…). */
export function uiSettings(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      const value = key ? localStorage.getItem(key) : null;
      if (key && value !== null && transferable(key)) out[key] = value;
    }
  } catch {
    // Stockage indisponible : rien à exporter.
  }
  return out;
}

/** Reprend les réglages importés (seules les clés de Datanuki sont écrites). */
export function applyUiSettings(values: Record<string, string>) {
  try {
    for (const [key, value] of Object.entries(values))
      if (transferable(key)) localStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : réglages ignorés.
  }
}

/** Nom proposé pour le fichier exporté : `datanuki-2026-10-28.datanuki`. */
export const environmentFileName = (date = new Date()) =>
  `datanuki-${date.toISOString().slice(0, 10)}.datanuki`;

/** Robustesse minimale d'un mot de passe d'export : 10 caractères. */
export const MIN_PASSWORD = 10;
