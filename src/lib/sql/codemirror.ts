// Dialectes SQL de CodeMirror, partagés par l'éditeur et la coloration des blocs SQL de
// l'assistant IA (`components/AiAnswerView.tsx`).

import {
  MSSQL,
  MySQL,
  PLSQL,
  PostgreSQL,
  SQLite,
  SQLDialect,
  StandardSQL,
} from '@codemirror/lang-sql';
import { foldNodeProp, type LRLanguage } from '@codemirror/language';
import type { Dialect } from './dialect';

/**
 * SOQL de Salesforce : mots-clés des requêtes (SELECT … FROM … WHERE, sans jointure ni DML),
 * fonctions (agrégats, `FIELDS(…)`, `toLabel`, dates), littéraux de date (`TODAY`,
 * `LAST_N_DAYS:30`…), chaînes entre apostrophes avec échappements par barre oblique inverse,
 * pas d'identifiant entre guillemets, noms sans distinction de casse.
 */
const SOQL = SQLDialect.define({
  keywords:
    'select from where and or not like in includes excludes group by rollup cube having order ' +
    'asc desc nulls first last limit offset with data category above below above_or_below at ' +
    'typeof when then else end using scope for view reference update tracking viewstat ' +
    'security_enforced user_mode system_mode all rows null true false',
  types: '',
  builtin:
    'count count_distinct sum avg min max fields standard custom tolabel format ' +
    'convertcurrency converttimezone grouping distance geolocation calendar_month ' +
    'calendar_quarter calendar_year day_in_month day_in_week day_in_year day_only ' +
    'fiscal_month fiscal_quarter fiscal_year hour_in_day week_in_month week_in_year ' +
    'yesterday today tomorrow last_week this_week next_week last_month this_month next_month ' +
    'last_90_days next_90_days this_quarter last_quarter next_quarter this_year last_year ' +
    'next_year this_fiscal_quarter last_fiscal_quarter next_fiscal_quarter this_fiscal_year ' +
    'last_fiscal_year next_fiscal_year last_n_days next_n_days n_days_ago next_n_weeks ' +
    'last_n_weeks n_weeks_ago next_n_months last_n_months n_months_ago next_n_quarters ' +
    'last_n_quarters n_quarters_ago next_n_years last_n_years n_years_ago ' +
    'next_n_fiscal_quarters last_n_fiscal_quarters n_fiscal_quarters_ago ' +
    'next_n_fiscal_years last_n_fiscal_years n_fiscal_years_ago',
  backslashEscapes: true,
  // Pas de `:` en marque de variable : `LAST_N_DAYS:30` garde son nombre (les paramètres
  // `:nom` d'une feuille restent reconnus par `findParams`).
  specialVar: '',
  identifierQuotes: '',
  caseInsensitiveIdentifiers: true,
});

/** Dialectes de CodeMirror : mots-clés, types, fonctions et syntaxe des chaînes de chacun. */
export const DIALECTS: Record<Dialect, SQLDialect> = {
  sql: StandardSQL,
  plsql: PLSQL,
  tsql: MSSQL,
  postgres: PostgreSQL,
  mysql: MySQL,
  sqlite: SQLite,
  soql: SOQL,
};

/** Langages déjà préparés pour l'éditeur, par dialecte. */
const editorLanguages = new Map<Dialect, LRLanguage>();

/**
 * Langage d'un dialecte pour l'éditeur des feuilles, sans le repli de lang-sql (une instruction
 * finit au premier `;`, faux dans un bloc PL/SQL) : les sections viennent de `folds.ts`.
 */
export function editorLanguage(dialect: Dialect): LRLanguage {
  let language = editorLanguages.get(dialect);
  if (!language) {
    language = DIALECTS[dialect].language.configure({
      props: [foldNodeProp.add({ Statement: () => null, BlockComment: () => null })],
    });
    editorLanguages.set(dialect, language);
  }
  return language;
}
