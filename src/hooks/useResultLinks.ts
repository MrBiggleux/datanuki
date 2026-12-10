// Clés étrangères d'un résultat (`lib/foreignKeys.ts`) : relations lues avec
// l'auto-complétion de la session, colonnes du résultat qui mènent à un enregistrement lié.

import { useEffect, useMemo, useState } from 'react';
import { enumSource } from '../lib/enumLabelActions';
import { resultEnums, type EnumLabels, type EnumSource } from '../lib/enumLabels';
import { linkValues, resultLinks, type QueryTable, type ResultLink } from '../lib/foreignKeys';
import { statementTables } from '../lib/sql/complete';
import { catalogName } from '../lib/sql/ident';
import type { CellValue, ColumnMeta, Relation, Row } from '../lib/types';
import type { Run } from '../store/results';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';

const NO_RELATIONS: Relation[] = [];
const unquote = (name: string) => name.replace(/^["[`]|["\]`]$/g, '');

/**
 * Clés étrangères des schémas donnés, lues avec l'auto-complétion de la session (chargées à
 * la demande pour un schéma pas encore lu).
 */
export function useRelations(tabId: string, schemas: string[]): Relation[] {
  const bySchema = useSessions((s) => s.byTab[tabId]?.relations);
  const connected = useSessions((s) => s.byTab[tabId]?.status === 'connected');
  const key = schemas.join('\n');
  useEffect(() => {
    if (!connected) return;
    for (const schema of key.split('\n'))
      if (schema && !bySchema?.[schema]) void useSessions.getState().loadCompletion(tabId, schema);
  }, [tabId, key, bySchema, connected]);
  return useMemo(
    () => (bySchema ? key.split('\n').flatMap((s) => bySchema[s] ?? NO_RELATIONS) : NO_RELATIONS),
    [bySchema, key],
  );
}

/**
 * Colonnes clés étrangères d'un résultat : tables de la requête (jointures comprises) et
 * leurs clés étrangères, lues dans le catalogue de la session. Rien n'est lu dans les tables
 * avant qu'on ouvre un enregistrement lié.
 */
export function useResultLinks(tabId: string, run: Run): Record<number, ResultLink> | undefined {
  const defaultSchema = useSessions(
    (s) => tabById(tabId)?.schema ?? s.byTab[tabId]?.info?.server.defaultSchema ?? '',
  );
  const tables = useMemo<QueryTable[]>(() => {
    if (run.set || !/^\s*(select|with)\b/i.test(run.sql)) return [];
    return statementTables(run.sql).map(({ path }) => ({
      schema: path.length >= 2 ? unquote(path[path.length - 2]) : null,
      table: unquote(path[path.length - 1]),
    }));
  }, [run.sql, run.set]);
  const schemas = useMemo(
    () => [...new Set(tables.map((t) => t.schema ?? defaultSchema))].filter(Boolean),
    [tables, defaultSchema],
  );
  const relations = useRelations(tabId, schemas);
  const columns = run.outcome?.columns;
  return useMemo(() => {
    if (!columns || !tables.length || !relations.length) return undefined;
    const links = resultLinks(columns, tables, relations, defaultSchema);
    return Object.keys(links).length ? links : undefined;
  }, [columns, tables, relations, defaultSchema]);
}

/** Enregistrement à afficher : clé étrangère suivie et valeurs de la clé. */
export interface LinkTarget {
  relation: Relation;
  values: CellValue[];
  /** Colonnes du résultat d'où viennent les valeurs (leur type écrit les littéraux). */
  metas: ColumnMeta[];
}

export const linkTarget = (
  link: ResultLink,
  row: Row,
  columns: ColumnMeta[],
): LinkTarget | null => {
  const values = linkValues(link, row);
  return values
    ? { relation: link.relation, values, metas: link.columns.map((i) => columns[i]) }
    : null;
};

/**
 * Libellés des codes du résultat (`lib/enumLabels.ts`) : commentaires et contraintes CHECK des
 * tables de la requête (`enumSource`, lus une fois), seulement pour une requête qui lit des
 * tables.
 */
export function useResultEnums(tabId: string, run: Run): Record<number, EnumLabels> | undefined {
  const sessionId = useSessions((s) => s.byTab[tabId]?.info?.sessionId);
  const provider = useSessions((s) => s.byTab[tabId]?.info?.provider);
  const defaultSchema = useSessions(
    (s) => tabById(tabId)?.schema ?? s.byTab[tabId]?.info?.server.defaultSchema ?? '',
  );
  const completion = useSessions((s) => s.byTab[tabId]?.completion);
  const columns = run.outcome?.columns;
  // Noms tels que le catalogue les range : `from customers` sous Oracle désigne CUSTOMERS,
  // `FROM Customers` sous PostgreSQL désigne customers (`catalogName`).
  const tables = useMemo(() => {
    if (run.set || !/^\s*(select|with)\b/i.test(run.sql)) return [];
    return statementTables(run.sql).map(({ path }) => {
      const schema =
        path.length >= 2
          ? catalogName(path[path.length - 2], provider, Object.keys(completion ?? {}))
          : defaultSchema;
      const known = (completion?.[schema] ?? []).map((t) => t.table);
      return { schema, table: catalogName(path[path.length - 1], provider, known) };
    });
  }, [run.sql, run.set, defaultSchema, provider, completion]);
  // Astuce React : le résultat garde la clé de sa lecture ; une lecture plus ancienne (autre
  // requête) est ignorée au rendu plutôt que remise à zéro dans l'effet.
  const key = `${sessionId ?? ''}\n${run.id}\n${tables.map((t) => `${t.schema}.${t.table}`).join(',')}`;
  const [state, setState] = useState<{ key: string; enums?: Record<number, EnumLabels> }>({
    key: '',
  });
  useEffect(() => {
    if (!sessionId || !columns?.length || !tables.length) return;
    let cancelled = false;
    void Promise.all(tables.map((t) => enumSource(sessionId, t.schema, t.table))).then(
      (sources) => {
        if (cancelled) return;
        const found = resultEnums(
          columns,
          sources.filter((s): s is EnumSource => !!s),
        );
        setState({ key, enums: Object.keys(found).length ? found : undefined });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, sessionId, columns, tables]);
  return state.key === key ? state.enums : undefined;
}
