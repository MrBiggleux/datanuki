import { useMemo } from 'react';
import { constantPatterns, sessionPackages } from '../lib/constantActions';
import { constantPackageKeys, isConstantPackage } from '../lib/constantPatterns';
import { excludedOf, flaggedOf, useConstants } from '../store/constants';
import { useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';

/**
 * Reconnaît un package de constantes d'une connexion (marqué, ou reconnu par un motif des
 * réglages et pas démarqué). Astuce React : la fonction renvoyée ne change que si les choix
 * ou les motifs changent, les lignes de l'arborescence ne sont pas redessinées pour rien.
 */
export function useIsConstantPackage(connectionId: string | null | undefined) {
  const flagged = useConstants((s) => flaggedOf(s, connectionId));
  const excluded = useConstants((s) => excludedOf(s, connectionId));
  const source = useSettings((s) => s.constantPatterns);
  return useMemo(() => {
    const patterns = constantPatterns(source);
    return (schema: string, name: string) =>
      isConstantPackage({ flagged, excluded }, patterns, schema, name);
  }, [flagged, excluded, source]);
}

/** Packages de constantes de l'onglet (« SCHÉMA.PACKAGE ») parmi les schémas lus. */
export function useConstantKeys(tabId: string, connectionId: string | null | undefined) {
  const flagged = useConstants((s) => flaggedOf(s, connectionId));
  const excluded = useConstants((s) => excludedOf(s, connectionId));
  const source = useSettings((s) => s.constantPatterns);
  const routines = useSessions((s) => s.byTab[tabId]?.routines);
  return useMemo(
    () =>
      constantPackageKeys(
        { flagged, excluded },
        constantPatterns(source),
        sessionPackages(routines),
      ),
    [flagged, excluded, source, routines],
  );
}
