/**
 * Composants tiers livrés avec l'application, leurs licences et leurs notices (« Licences tierces »,
 * Réglages › À propos). La liste est composée à la compilation par `scripts/lib/notices.ts`, qui
 * partage ces types ; ce module n'en garde que ce que l'interface en fait.
 */

/** Origine d'un composant : code C / C++, crate Rust, paquet npm, bibliothèque Android, images. */
export const LICENSE_KINDS = ['native', 'rust', 'npm', 'android', 'images'] as const;
export type LicenseKind = (typeof LICENSE_KINDS)[number];

export interface LicenseNotice {
  /** Fichier d'où vient le texte (`LICENSE-MIT`), ou licence quand le composant n'en livre aucun. */
  file: string;
  /** Rang dans `LicenseData.texts` : un texte commun à cent composants n'est livré qu'une fois. */
  text: number;
}

export interface LicenseComponent {
  name: string;
  /** Vide pour un code repris par un autre composant (`via`), qui n'en dit pas la version. */
  version: string;
  /** Expression SPDX déclarée par le composant. */
  license: string;
  kind: LicenseKind;
  /** Composant qui embarque celui-ci (« DuckDB »). */
  via?: string;
  /** Page du composant, d'où l'on obtient son code source (demandé par la MPL). */
  url: string;
  notices: LicenseNotice[];
}

export interface LicenseData {
  texts: string[];
  components: LicenseComponent[];
}

/** Composants dont le nom, la licence ou l'origine contient chaque mot cherché. */
export function filterComponents(
  components: LicenseComponent[],
  query: string,
  kind: LicenseKind | 'all',
): LicenseComponent[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return components.filter((c) => {
    if (kind !== 'all' && c.kind !== kind) return false;
    const text = `${c.name} ${c.version} ${c.license} ${c.via ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
