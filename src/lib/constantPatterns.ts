// Packages de constantes reconnus par leur nom (Réglages › Éditeur) : motifs communs à toutes
// les connexions Oracle, en plus des packages marqués à la main dans l'arborescence. Un motif
// est un joker (`*CONSTANTS`, `PKG_?_CST`) ou une expression régulière entre barres obliques
// (`/^K_.+$/`) ; la casse est ignorée. Il est comparé au nom du package, et à
// `SCHÉMA.PACKAGE` s'il contient un point (`APP.*CONSTANTS` : ceux du schéma APP). Un package
// reconnu peut être démarqué pour une connexion (exclusion). Module sans état, testé.

import { packageKey } from '../store/constants';

/** Motif compilé ; `null` s'il est vide ou invalide (expression régulière mal formée). */
export function compilePattern(pattern: string): RegExp | null {
  const text = pattern.trim();
  if (!text) return null;
  const regex = /^\/(.+)\/([a-z]*)$/s.exec(text);
  if (regex) {
    try {
      // Sans `g` ni `y` : `test` garderait sa position d'une recherche à l'autre.
      const flags = new Set(regex[2].replace(/[gy]/g, '') + 'i');
      return new RegExp(regex[1], [...flags].join(''));
    } catch {
      return null;
    }
  }
  const body = text
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${body}$`, 'i');
}

/** Motifs valides d'une liste (les invalides sont ignorés, signalés par `invalidPatterns`). */
export const compilePatterns = (patterns: readonly string[]): RegExp[] =>
  patterns.map(compilePattern).filter((p): p is RegExp => !!p);

/** Motifs non vides qui ne se compilent pas. */
export const invalidPatterns = (patterns: readonly string[]): string[] =>
  patterns.filter((p) => p.trim() && !compilePattern(p));

/** Package reconnu par l'un des motifs (nom seul, ou `SCHÉMA.PACKAGE` pour un motif à point). */
export function matchesPackage(patterns: readonly RegExp[], schema: string, name: string): boolean {
  return patterns.some((re) => re.test(re.source.includes('\\.') ? `${schema}.${name}` : name));
}

/** Choix d'une connexion : packages marqués à la main, et reconnus mais démarqués. */
export interface ConstantChoices {
  flagged: string[];
  excluded: string[];
}

/** Package de constantes pour la connexion : marqué, ou reconnu et pas démarqué. */
export function isConstantPackage(
  choices: ConstantChoices,
  patterns: readonly RegExp[],
  schema: string,
  name: string,
): boolean {
  const key = packageKey(schema, name);
  if (choices.flagged.includes(key)) return true;
  return !choices.excluded.includes(key) && matchesPackage(patterns, schema, name);
}

/**
 * Packages de constantes connus (« SCHÉMA.PACKAGE », triés, sans doublon) : les marqués, et
 * parmi `packages` (ceux des schémas lus) les reconnus par un motif et pas démarqués.
 */
export function constantPackageKeys(
  choices: ConstantChoices,
  patterns: readonly RegExp[],
  packages: readonly { schema: string; name: string }[],
): string[] {
  const keys = new Set(choices.flagged);
  for (const p of packages)
    if (isConstantPackage(choices, patterns, p.schema, p.name))
      keys.add(packageKey(p.schema, p.name));
  return [...keys].sort();
}

/**
 * Nouveaux choix après un clic sur « Package de constantes » : un package reconnu par un motif
 * est démarqué par une exclusion (et remarqué en la retirant) ; les autres, à la main.
 */
export function toggledChoices(
  choices: ConstantChoices,
  patterns: readonly RegExp[],
  schema: string,
  name: string,
): ConstantChoices & { on: boolean } {
  const key = packageKey(schema, name);
  const on = !isConstantPackage(choices, patterns, schema, name);
  const matched = matchesPackage(patterns, schema, name);
  const flagged = choices.flagged.filter((k) => k !== key);
  const excluded = choices.excluded.filter((k) => k !== key);
  if (on && !matched) flagged.push(key);
  if (!on && matched) excluded.push(key);
  return { flagged, excluded, on };
}
