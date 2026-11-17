// Démonstration : utPLSQL simulé sur la connexion Oracle (schéma HR), avec les suites et la
// sortie réelles d'utPLSQL 3.2.3 (`utplsqlSamples.ts`) : version, suites, puis exécution des
// chemins demandés (les autres évènements retirés, résumé recalculé). Ailleurs : utPLSQL absent.

import type { ColumnMeta, Row } from '../types';
import { REALTIME_SAMPLE, SUITES_COLUMNS, SUITES_ROWS } from '../utplsqlSamples';

const column = (name: string): ColumnMeta => ({ name, typeName: 'VARCHAR2', kind: 'text' });

/** Évènements du rapport, un document XML chacun. */
const EVENTS = REALTIME_SAMPLE.split(/(?=<\?xml)/).map((doc) => doc.trimEnd());

const idOf = (doc: string) => /<(?:test|suite) id="([^"]+)"/.exec(doc)?.[1];
const typeOf = (doc: string) => /<event type="([^"]+)"/.exec(doc)?.[1] ?? '';
const inside = (path: string, parent: string) => path === parent || path.startsWith(`${parent}.`);

/** Rapport d'une exécution limitée à `paths` (chemins de suites sans le schéma). */
function report(paths: string[]): string[] {
  const concerned = (id: string) => paths.some((p) => inside(id, p) || inside(p, id));
  const kept = EVENTS.filter((doc) => {
    const type = typeOf(doc);
    if (type === 'pre-run') return true;
    if (type === 'post-run') return false;
    const id = idOf(doc);
    return !!id && concerned(id);
  });
  // Résumé : somme des compteurs des tests exécutés.
  const counter = { disabled: 0, success: 0, failure: 0, error: 0, warning: 0 };
  let seconds = 0;
  for (const doc of kept.filter((d) => typeOf(d) === 'post-test')) {
    for (const key of Object.keys(counter) as (keyof typeof counter)[])
      counter[key] += Number(new RegExp(`<${key}>(\\d+)</${key}>`).exec(doc)?.[1] ?? 0);
    seconds += Number(/<executionTime>([\d.]+)</.exec(doc)?.[1] ?? 0);
  }
  const nodes = Object.entries(counter)
    .map(([k, v]) => `      <${k}>${v}</${k}>`)
    .join('\n');
  kept.push(`<?xml version="1.0"?>
<event type="post-run">
  <run>
    <executionTime>${seconds.toFixed(6)}</executionTime>
    <counter>
${nodes}
    </counter>
  </run>
</event>`);
  return kept;
}

/**
 * Réponse d'une instruction utPLSQL sur la connexion Oracle, `null` pour une autre
 * instruction (ailleurs, SQLite la refuse : utPLSQL n'est « pas installé »).
 */
export function demoUtplsql(sql: string): { columns: ColumnMeta[]; rows: Row[] } | null {
  // Installation cherchée dans ALL_OBJECTS : v3 dans le schéma UT3, synonymes publics.
  if (/\ball_objects\b/i.test(sql) && /'UT_RUNNER'/i.test(sql))
    return {
      columns: ['OWNER', 'OBJECT_NAME', 'OBJECT_TYPE'].map(column),
      rows: [
        ['UT3', 'UT', 'PACKAGE'],
        ['UT3', 'UT_RUNNER', 'PACKAGE'],
        ['UT3', 'UT_REALTIME_REPORTER', 'TYPE'],
        ['PUBLIC', 'UT', 'SYNONYM'],
      ],
    };
  if (!/\but(_runner)?\.(version|get_suites_info|run)\s*\(/i.test(sql)) return null;
  if (/\but\.version\s*\(/i.test(sql))
    return { columns: [column('VERSION')], rows: [['v.3.2.3.4508']] };
  if (/get_suites_info\s*\(\s*'HR'/i.test(sql))
    return { columns: SUITES_COLUMNS.map(column), rows: SUITES_ROWS };
  if (/get_suites_info/i.test(sql)) return { columns: SUITES_COLUMNS.map(column), rows: [] };
  // Chemins demandés ; le schéma seul (« 'HR' ») : tout.
  const named = [...sql.matchAll(/'HR:([^']+)'/gi)].map((m) => m[1]);
  const paths = named.length ? named : ['hr'];
  return { columns: [column('COLUMN_VALUE')], rows: report(paths).map((doc) => [doc]) };
}
