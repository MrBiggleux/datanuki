import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Clé d'une table : « SCHÉMA.TABLE ». */
const tableKey = (schema: string, table: string) => `${schema}.${table}`;

interface ParamLabelsState {
  /** Colonne lisible choisie pour les listes de choix, par connexion puis table. */
  labels: Record<string, Record<string, string>>;
  /** Choisit la colonne lisible d'une table ; `null` : celle devinée. */
  setLabel: (connectionId: string, schema: string, table: string, label: string | null) => void;
}

/**
 * Listes de choix des paramètres (`lib/paramChoices.ts`) : colonne affichée à côté de la clé,
 * choisie dans la liste et gardée pour la connexion (sinon devinée : `ScriptName`, `LABEL`…).
 */
export const useParamLabels = create<ParamLabelsState>()(
  persist(
    (set) => ({
      labels: {},
      setLabel: (connectionId, schema, table, label) =>
        set((s) => {
          const tables = { ...s.labels[connectionId] };
          if (label === null) delete tables[tableKey(schema, table)];
          else tables[tableKey(schema, table)] = label;
          return { labels: { ...s.labels, [connectionId]: tables } };
        }),
    }),
    { name: 'datanuki.paramLabels', version: 1 },
  ),
);

/** Colonne lisible choisie pour une table (`undefined` : aucune, elle sera devinée). */
export const chosenLabel = (
  s: ParamLabelsState,
  connectionId: string | null | undefined,
  schema: string,
  table: string,
) => (connectionId ? s.labels[connectionId]?.[tableKey(schema, table)] : undefined);
