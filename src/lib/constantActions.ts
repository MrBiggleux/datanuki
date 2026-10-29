// Packages de constantes (Oracle) : marqués depuis l'arborescence, lus dans leur source
// (déchiffrée s'il est wrappé), puis leurs constantes remplacées dans les requêtes avant
// l'exécution (`withConstants`) et proposées par l'auto-complétion.

import { t } from '../i18n';
import { excludedOf, flaggedOf, packageKey, useConstants } from '../store/constants';
import { sessionOf } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById } from '../store/tabs';
import { errorText, notify, record } from '../store/toasts';
import { backend } from './backend';
import {
  packageConstants,
  substitutable,
  substituteConstants,
  type ConstantPackage,
} from './sql/packages';
import { isWrapped, unwrapPlsql } from './sql/unwrap';
import { compilePatterns, constantPackageKeys, toggledChoices } from './constantPatterns';
import type { DbObject, RoutineName } from './types';

/** Motifs compilés des réglages, gardés tant que la liste ne change pas. */
let compiled: { source: readonly string[]; patterns: RegExp[] } | null = null;

/** Motifs des packages de constantes (Réglages › Éditeur), compilés une fois. */
export function constantPatterns(
  source: readonly string[] = useSettings.getState().constantPatterns,
) {
  if (compiled?.source !== source) compiled = { source, patterns: compilePatterns(source) };
  return compiled.patterns;
}

/** Packages des routines lues d'une session (tous les schémas lus), sans doublon. */
export function sessionPackages(routines: Record<string, RoutineName[]> | undefined) {
  const out: { schema: string; name: string }[] = [];
  for (const [schema, list] of Object.entries(routines ?? {})) {
    const names = new Set<string>();
    for (const r of list) {
      if (r.kind === 'package') names.add(r.name);
      if (r.package) names.add(r.package);
    }
    for (const name of names) out.push({ schema, name });
  }
  return out;
}

/**
 * Packages de constantes de l'onglet (« SCHÉMA.PACKAGE ») : marqués à la main, ou reconnus
 * par un motif parmi les packages des schémas lus, moins ceux démarqués.
 */
export function constantKeys(tabId: string): string[] {
  const connectionId = tabById(tabId)?.connectionId;
  if (!connectionId) return [];
  const state = useConstants.getState();
  return constantPackageKeys(
    { flagged: flaggedOf(state, connectionId), excluded: excludedOf(state, connectionId) },
    constantPatterns(),
    sessionPackages(sessionOf(tabId)?.routines),
  );
}

/** Lectures en cours, par session et package. */
const reading = new Map<string, Promise<ConstantPackage | null>>();

const splitKey = (key: string) => {
  const dot = key.indexOf('.');
  return { schema: key.slice(0, dot), name: key.slice(dot + 1) };
};

/**
 * Lit les constantes d'un package (source déchiffré s'il est wrappé) ; `null` en cas d'échec,
 * signalé (notification affichée si `loud`, sinon dans l'historique seul).
 */
function readPackage(sessionId: string, key: string, connectionId: string, loud = false) {
  const id = `${sessionId}\n${key}`;
  let promise = reading.get(id);
  if (!promise) {
    const { schema, name } = splitKey(key);
    promise = (async () => {
      try {
        let source = await backend.objectSource(sessionId, { schema, name, kind: 'package' });
        if (isWrapped(source)) source = (await unwrapPlsql(source)).text;
        const value = { schema, name, constants: packageConstants(source, name) };
        useConstants.getState().put(sessionId, value);
        return value;
      } catch (error) {
        const title = t('constants.readFailed', { name: key });
        if (loud) notify.error(title, error, { connectionId });
        else record('error', title, errorText(error), error, { connectionId });
        return null;
      } finally {
        reading.delete(id);
      }
    })();
    reading.set(id, promise);
  }
  return promise;
}

/**
 * Constantes des packages marqués de la connexion de l'onglet (seulement `keys` si donnés),
 * lues au besoin. Session fermée : rien.
 */
export async function loadConstants(
  tabId: string,
  keys?: string[],
  loud = false,
): Promise<ConstantPackage[]> {
  const tab = tabById(tabId);
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!tab?.connectionId || !sessionId) return [];
  const flagged = keys ?? constantKeys(tabId);
  const loaded = useConstants.getState().loaded[sessionId] ?? {};
  const found = await Promise.all(
    flagged.map((key) => loaded[key] ?? readPackage(sessionId, key, tab.connectionId!, loud)),
  );
  return found.filter((p): p is ConstantPackage => !!p);
}

/** Marque ou démarque un package de constantes ; marqué, ses constantes sont lues et comptées. */
export async function toggleConstantPackage(tabId: string, object: DbObject) {
  const tab = tabById(tabId);
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!tab?.connectionId) return;
  const key = packageKey(object.schema, object.name);
  const state = useConstants.getState();
  const { flagged, excluded, on } = toggledChoices(
    { flagged: flaggedOf(state, tab.connectionId), excluded: excludedOf(state, tab.connectionId) },
    constantPatterns(),
    object.schema,
    object.name,
  );
  state.setChoices(tab.connectionId, flagged, excluded);
  if (!sessionId) return;
  useConstants.getState().forget(sessionId, key);
  if (!on) return;
  const [found] = await loadConstants(tabId, [key], true);
  if (!found) return;
  const source = { connectionId: tab.connectionId };
  if (found.constants.length)
    notify.success(
      t('constants.read', { count: found.constants.length, name: object.name }),
      found.constants
        .slice(0, 8)
        .map((c) => `${c.name} = ${c.value}`)
        .join('\n'),
      source,
    );
  else notify.info(t('constants.none', { name: object.name }), undefined, source);
}

/** Relit les constantes des packages de constantes (après une modification d'un package). */
export function refreshConstants(tabId: string) {
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!sessionId) return;
  useConstants.getState().forget(sessionId);
  void loadConstants(tabId);
}

/**
 * Requête (SELECT, DML) dont les constantes des packages marqués sont remplacées par leur
 * valeur ; `log` dit lesquelles. Les blocs PL/SQL et le DDL sont laissés tels quels (la
 * constante y est lue par la base).
 */
export async function withConstants(
  tabId: string,
  sql: string,
  log: (text: string) => void,
): Promise<string> {
  const tab = tabById(tabId);
  const flagged = constantKeys(tabId);
  if (!tab || !flagged.length || !substitutable(sql)) return sql;
  // Seuls les packages cités dans la requête sont lus.
  const upper = sql.toUpperCase();
  const cited = flagged.filter((key) => upper.includes(splitKey(key).name.toUpperCase()));
  if (!cited.length) return sql;
  const packages = await loadConstants(tabId, cited);
  const { sql: replaced, used } = substituteConstants(sql, packages, tab.schema);
  if (used.length)
    log(
      t('workspace.console.constants', {
        values: used.map((u) => `${u.name} = ${u.value}`).join(', '),
      }),
    );
  return replaced;
}
