// Corrections appliquées depuis le bilan de santé (#110). Sans état, testé (`fixes.test.ts`).
//
// Le bilan ne modifie rien de lui-même : un constat propose un script, ouvert dans une feuille.
// Quelques corrections sont sûres au point de s'appliquer d'un clic (après confirmation, script
// affiché) : effet immédiat, sans redémarrage du serveur, sans toucher à la sécurité, et sans
// jugement à porter sur l'usage réel de la base. Les autres restent des scripts à relire :
// - redémarrage (SPFILE d'Oracle, shared_preload_libraries de PostgreSQL) ;
// - sécurité (désactiver sa, verrouiller un compte) : un compte coupé peut arrêter une
//   application ;
// - jugement (index jamais lus depuis le dernier redémarrage, slot de réplication inactif,
//   VACUUM de toute une base) : à décider en connaissant la base ;
// - lectures (plans des requêtes coûteuses) : rien à corriger.

import { PROVIDER_DIALECTS } from '../sql/dialect';
import { splitStatements } from '../sql/split';
import type { Provider } from '../types';
import { findingKey, type CheckId, type CheckResult, type Finding } from './model';

/** Constats corrigeables d'un clic, par contrôle : toutes les variantes, ou certaines. */
const APPLICABLE: Partial<Record<CheckId, 'all' | readonly string[]>> = {
  // Structure : créer l'index d'une clé étrangère, supprimer un index que d'autres couvrent
  // (ni unique, ni de contrainte : `droppable` de `structure.ts`).
  fkWithoutIndex: 'all',
  redundantIndex: 'all',
  // PostgreSQL : paramètres relus par pg_reload_conf() (contexte sighup), VACUUM d'une table,
  // extension déjà chargée.
  pgSettings: ['autovacuumOff', 'trackCountsOff', 'fsyncOff', 'fullPageWritesOff'],
  pgDeadTuples: 'all',
  pgStatStatements: ['notCreated'],
  // SQL Server : option avancée prise en compte par RECONFIGURE, options des bases, croissance
  // des fichiers.
  mssqlSettings: ['costThreshold'],
  mssqlDatabaseOptions: 'all',
  mssqlFileGrowth: 'all',
  // Oracle : reconstruction d'un index inutilisable.
  oraUnusableIndexes: 'all',
  // MySQL / MariaDB : journal des requêtes lentes, paramètre dynamique (SET PERSIST / GLOBAL).
  // innodb_flush_log_at_trx_commit reste à relire : souvent un choix de performance.
  mysqlSettings: ['slowLogOff'],
};

/** Contrôles dont la correction retire un objet : confirmation en rouge. */
const REMOVES: ReadonlySet<CheckId> = new Set(['redundantIndex']);

/** La correction de ce constat s'applique-t-elle depuis le bilan ? */
export function canApply(finding: Finding): boolean {
  if (!finding.script) return false;
  const rule = APPLICABLE[finding.check];
  return rule === 'all' || (!!rule && rule.includes(finding.variant));
}

/** Constats corrigeables d'une liste. */
export const applicable = (findings: readonly Finding[]) => findings.filter(canApply);

/** Une des corrections retire-t-elle un objet (index) ? */
export const removesObjects = (findings: readonly Finding[]) =>
  findings.some((f) => REMOVES.has(f.check));

/** Instructions des corrections, découpées selon la base, dans l'ordre des constats. */
export function fixStatements(provider: Provider, findings: readonly Finding[]): string[] {
  return applicable(findings).flatMap((f) =>
    splitStatements(f.script!, PROVIDER_DIALECTS[provider])
      .map((s) => s.text.trim())
      .filter(Boolean),
  );
}

/**
 * Attente avant de relancer les contrôles (ms) : pg_reload_conf() ne fait que signaler le
 * serveur, et une session relit sa configuration un peu plus tard (essayé sur PostgreSQL 16 :
 * la lecture suivante voit encore l'ancienne valeur).
 */
export const settleDelay = (statements: readonly string[]) =>
  statements.some((s) => /\bpg_reload_conf\s*\(/i.test(s)) ? 500 : 0;

/** Constats corrigés que le contrôle relancé signale encore. */
export function stillReported(fixed: readonly Finding[], results: readonly CheckResult[]) {
  const keys = new Set(results.flatMap((r) => r.findings.map(findingKey)));
  return fixed.filter((f) => keys.has(findingKey(f)));
}

/** Résultats d'un bilan où ceux des contrôles relancés remplacent les anciens (même ordre). */
export function replaceResults(
  results: readonly CheckResult[],
  fresh: readonly CheckResult[],
): CheckResult[] {
  const byId = new Map(fresh.map((r) => [r.id, r]));
  return results.map((r) => byId.get(r.id) ?? r);
}
