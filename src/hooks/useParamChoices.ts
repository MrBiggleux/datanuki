// Listes de choix des paramètres (`lib/paramChoices.ts`) : pour chaque paramètre comparé à
// une colonne, la table d'où viennent ses valeurs possibles (clé étrangère, ou clé primaire
// de la table elle-même). Rien n'est lu dans les tables ici : seulement le catalogue.

import { useEffect, useMemo, useState } from 'react';
import { tableColumns } from '../lib/paramChoiceActions';
import {
  columnTables,
  foreignKeySource,
  paramColumn,
  primaryKeySource,
  type ChoiceSource,
  type StatementTableRef,
} from '../lib/paramChoices';
import type { Dialect } from '../lib/sql/dialect';
import { findParams } from '../lib/sql/params';
import { splitStatements } from '../lib/sql/split';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { useRelations } from './useResultLinks';

interface ParamRef {
  tables: StatementTableRef[];
  column: string;
}

const NONE: Record<string, ChoiceSource> = {};

/** Origine des choix de chaque paramètre de `sql` (par nom tel qu'écrit, `:id`). */
export function useParamChoices(
  tabId: string | undefined,
  sql: string,
  dialect: Dialect,
): Record<string, ChoiceSource> {
  const id = tabId ?? '';
  const defaultSchema = useSessions(
    (s) => tabById(id)?.schema ?? s.byTab[id]?.info?.server.defaultSchema ?? '',
  );
  const connected = useSessions((s) => s.byTab[id]?.status === 'connected');
  // Colonne comparée à chaque paramètre (la première trouvée dans le script).
  const refs = useMemo(() => {
    const out: Record<string, ParamRef> = {};
    if (!tabId) return out;
    for (const statement of splitStatements(sql, dialect)) {
      for (const p of findParams(statement.text, dialect)) {
        if (out[p.name]) continue;
        const column = paramColumn(statement.text, p);
        if (!column) continue;
        const tables = columnTables(statement.text, column, defaultSchema);
        if (tables.length) out[p.name] = { tables, column: column.column };
      }
    }
    return out;
  }, [tabId, sql, dialect, defaultSchema]);
  const schemas = useMemo(
    () => [...new Set(Object.values(refs).flatMap((r) => r.tables.map((t) => t.schema)))],
    [refs],
  );
  const relations = useRelations(id, schemas);
  const foreign = useMemo(() => {
    const out: Record<string, ChoiceSource> = {};
    for (const [name, ref] of Object.entries(refs)) {
      const source = foreignKeySource(ref.tables, ref.column, relations);
      if (source) out[name] = source;
    }
    return out;
  }, [refs, relations]);

  // Sans clé étrangère : la clé primaire de l'unique table visée (colonnes lues au besoin).
  const [primary, setPrimary] = useState<Record<string, ChoiceSource>>(NONE);
  useEffect(() => {
    if (!tabId || !connected) return;
    let alive = true;
    const pending = Object.entries(refs).filter(
      ([name, ref]) => !foreign[name] && ref.tables.length === 1,
    );
    void Promise.all(
      pending.map(async ([name, ref]) => {
        const table = ref.tables[0];
        try {
          const source = primaryKeySource(
            table,
            ref.column,
            await tableColumns(tabId, table.schema, table.table),
          );
          return source ? ([name, source] as const) : null;
        } catch {
          return null;
        }
      }),
    ).then((found) => {
      if (!alive) return;
      const entries = found.filter((f) => f !== null);
      setPrimary(entries.length ? Object.fromEntries(entries) : NONE);
    });
    return () => {
      alive = false;
    };
  }, [tabId, connected, refs, foreign]);

  return useMemo(() => {
    const merged = { ...primary, ...foreign };
    return Object.keys(merged).length ? merged : NONE;
  }, [primary, foreign]);
}
