// Déclencheurs d'une table dans le concepteur : bases qui en ont, activation et suppression
// (ajoutées au script ALTER du concepteur), modèle d'un nouveau déclencheur par base. Le
// moteur les lit (`Driver::table_triggers`) ; `triggerHeader` en est le pendant pour la démo
// (même lecture que `parse_trigger_header` de `drivers/mod.rs`).

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { Provider, TriggerEvent, TriggerInfo, TriggerTiming } from '../types';
import { dropObject } from './drop';

/** Bases dont le concepteur montre les déclencheurs (ni DuckDB ni Salesforce). */
export const hasTriggers = (provider: Provider) =>
  provider === 'sqlite' ||
  provider === 'postgres' ||
  provider === 'sql-server' ||
  provider === 'oracle' ||
  provider === 'mysql' ||
  provider === 'mariadb';

/** Bases qui désactivent un déclencheur sans le supprimer. */
export const canDisableTrigger = (provider: Provider) =>
  provider === 'postgres' || provider === 'sql-server' || provider === 'oracle';

/** Changement demandé sur un déclencheur existant. */
export interface TriggerChange {
  name: string;
  /** Supprimé (l'emporte sur `enabled`). */
  drop?: boolean;
  /** Nouvel état, quand il diffère de l'état lu. */
  enabled?: boolean;
}

/** Instructions des changements, dans l'ordre des déclencheurs. */
export function triggerStatements(
  provider: Provider,
  schema: string,
  table: string,
  changes: TriggerChange[],
): string[] {
  const target = qualifiedName(provider, { schema, name: table });
  return changes.flatMap((change) => {
    if (change.drop)
      return (
        dropObject(provider, schema, { name: change.name, kind: 'trigger', parent: table }) ?? []
      );
    if (change.enabled === undefined || !canDisableTrigger(provider)) return [];
    const action = change.enabled ? 'ENABLE' : 'DISABLE';
    switch (provider) {
      case 'postgres':
        return `ALTER TABLE ${target} ${action} TRIGGER ${quoteIdent(provider, change.name)}`;
      case 'sql-server':
        return `${action} TRIGGER ${qualifiedName(provider, { schema, name: change.name })} ON ${target}`;
      default:
        return `ALTER TRIGGER ${qualifiedName(provider, { schema, name: change.name })} ${action}`;
    }
  });
}

/** État après les changements (cases du concepteur) : `drop`, sinon l'activation voulue. */
export function changedTriggers(
  triggers: TriggerInfo[],
  changes: ReadonlyMap<string, TriggerChange>,
): TriggerChange[] {
  return triggers.flatMap((trigger): TriggerChange[] => {
    const change = changes.get(trigger.name);
    if (!change) return [];
    if (change.drop) return [{ name: trigger.name, drop: true }];
    if (change.enabled !== undefined && change.enabled !== trigger.enabled)
      return [{ name: trigger.name, enabled: change.enabled }];
    return [];
  });
}

/**
 * Script d'un nouveau déclencheur sur la table, à compléter dans une feuille : avant
 * insertion ou modification, une fois par ligne (après, une fois par instruction, sous
 * SQL Server qui n'a que ce niveau).
 */
export function triggerTemplate(provider: Provider, schema: string, table: string): string {
  const base = `trg_${table.replace(/[^\w$]/g, '_')}`.slice(0, 30);
  const name = provider === 'oracle' ? base.toUpperCase() : base.toLowerCase();
  const target = qualifiedName(provider, { schema, name: table });
  const qualified = qualifiedName(provider, { schema, name });
  switch (provider) {
    case 'postgres': {
      const fn = qualifiedName(provider, { schema, name: `${name}_fn` });
      return [
        `CREATE OR REPLACE FUNCTION ${fn}() RETURNS trigger`,
        'LANGUAGE plpgsql AS $$',
        'BEGIN',
        '  RETURN NEW;',
        'END;',
        '$$;',
        '',
        `CREATE TRIGGER ${quoteIdent(provider, name)}`,
        `BEFORE INSERT OR UPDATE ON ${target}`,
        `FOR EACH ROW EXECUTE FUNCTION ${fn}();`,
        '',
      ].join('\n');
    }
    case 'sql-server':
      return [
        `CREATE TRIGGER ${qualified}`,
        `ON ${target}`,
        'AFTER INSERT, UPDATE',
        'AS',
        'BEGIN',
        '  SET NOCOUNT ON;',
        'END',
        'GO',
        '',
      ].join('\n');
    case 'oracle':
      return [
        `CREATE OR REPLACE TRIGGER ${qualified}`,
        `BEFORE INSERT OR UPDATE ON ${target}`,
        'FOR EACH ROW',
        'BEGIN',
        '  NULL;',
        'END;',
        '/',
        '',
      ].join('\n');
    case 'mysql':
    case 'mariadb':
      return [
        `CREATE TRIGGER ${qualified}`,
        `BEFORE INSERT ON ${target}`,
        'FOR EACH ROW',
        'BEGIN',
        'END;',
        '',
      ].join('\n');
    default:
      return [
        `CREATE TRIGGER ${qualified}`,
        `AFTER INSERT ON ${target}`,
        'FOR EACH ROW',
        'BEGIN',
        '  SELECT 1;',
        'END;',
        '',
      ].join('\n');
  }
}

/** Texte sans chaînes, identifiants entre guillemets ni commentaires. */
const stripLiterals = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'[^']*'|"[^"]*"|`[^`]*`|\[[^\]]*\]/g, ' x ');

const EVENTS: Record<string, TriggerEvent> = {
  INSERT: 'insert',
  UPDATE: 'update',
  DELETE: 'delete',
  TRUNCATE: 'truncate',
};

/**
 * En-tête d'un `CREATE TRIGGER` SQLite (démo) : moment (BEFORE par défaut), opérations, lus
 * entre le nom et ON.
 */
export function triggerHeader(sql: string): {
  timing: TriggerTiming | null;
  events: TriggerEvent[];
} {
  const words = stripLiterals(sql)
    .split(/[^\w$]+/)
    .filter(Boolean)
    .map((w) => w.toUpperCase());
  const end = words.indexOf('BEGIN');
  const head = end < 0 ? words : words.slice(0, end);
  let start = head.indexOf('TRIGGER');
  if (start < 0) return { timing: null, events: [] };
  start++;
  if (head[start] === 'IF' && head[start + 1] === 'NOT' && head[start + 2] === 'EXISTS') start += 3;
  const rest = head.slice(start + 1);
  const on = rest.indexOf('ON');
  const before = on < 0 ? rest : rest.slice(0, on);
  let timing: TriggerTiming | null = null;
  const events: TriggerEvent[] = [];
  before.forEach((word, i) => {
    if (word === 'BEFORE') timing = 'before';
    else if (word === 'AFTER') timing = 'after';
    else if (word === 'INSTEAD' && before[i + 1] === 'OF') timing = 'instead-of';
    else if (EVENTS[word] && !events.includes(EVENTS[word])) events.push(EVENTS[word]);
  });
  return { timing, events };
}
