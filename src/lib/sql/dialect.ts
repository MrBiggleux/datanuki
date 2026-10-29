import type { Provider } from '../types';

/**
 * Dialecte SQL d'une feuille : coloration, auto-complétion des mots-clés et découpage en
 * instructions. Une feuille d'une connexion prend celui de la base ; un fichier ouvert sans
 * connexion a le sien, deviné à l'ouverture et modifiable.
 */
export type Dialect = 'sql' | 'plsql' | 'tsql' | 'postgres' | 'mysql' | 'sqlite' | 'soql';

export const DIALECTS: Dialect[] = ['sql', 'plsql', 'tsql', 'postgres', 'mysql', 'sqlite', 'soql'];

/** Dialecte de chaque base. */
export const PROVIDER_DIALECTS: Record<Provider, Dialect> = {
  sqlite: 'sqlite',
  postgres: 'postgres',
  'sql-server': 'tsql',
  oracle: 'plsql',
  mysql: 'mysql',
  mariadb: 'mysql',
  // DuckDB suit de près la syntaxe de PostgreSQL (`::`, `$$`…).
  duckdb: 'postgres',
  salesforce: 'soql',
};

/** Extensions des scripts PL/SQL (packages, corps, procédures, fonctions, déclencheurs, types). */
const PLSQL_EXTENSIONS = ['pks', 'pkb', 'pls', 'plb', 'prc', 'fnc', 'trg', 'typ', 'tps', 'tpb'];

/** Indices d'un dialecte dans le texte, avec leur poids (3 : quasi certain). */
const CLUES: Record<Exclude<Dialect, 'sql'>, [RegExp, number][]> = {
  plsql: [
    [/\bcreate\s+(or\s+replace\s+)?((non)?editionable\s+)?package\b/i, 3],
    [/^\s*\/\s*$/m, 3],
    [/\bdbms_\w+\./i, 3],
    [/\bvarchar2\b/i, 3],
    [/\bfrom\s+dual\b/i, 2],
    [/\bexception\s+when\b/i, 1],
    [/\bnvl\s*\(/i, 1],
    [/\bsysdate\b/i, 1],
    [/%(row)?type\b/i, 2],
  ],
  tsql: [
    [/^\s*go\s*$/im, 3],
    [/@@\w+/, 3],
    [/\bdeclare\s+@/i, 3],
    [/\[[^\]\n]+\]\.\[/, 2],
    [/\bnvarchar\b/i, 1],
    [/\bgetdate\s*\(\)/i, 2],
    [/\bselect\s+top\s*\(?\d/i, 2],
    [/\bidentity\s*\(/i, 1],
    [/\bexec(ute)?\s+(sp|xp)_\w+/i, 2],
  ],
  postgres: [
    [/\$\w*\$/, 3],
    [/\blanguage\s+plpgsql\b/i, 3],
    [/::\s*[a-z]\w*/i, 2],
    [/\bjsonb\b/i, 2],
    [/\bilike\b/i, 1],
    [/\b(big)?serial\b/i, 1],
    [/\breturning\b/i, 1],
  ],
  mysql: [
    [/^\s*delimiter\s+\S+/im, 3],
    [/`[^`\n]+`/, 2],
    [/\bauto_increment\b/i, 3],
    [/\bengine\s*=\s*\w+/i, 3],
    [/\bunsigned\b/i, 1],
    [/\blimit\s+\d+\s*,\s*\d+/i, 1],
    [/^\s*#/m, 1],
  ],
  sqlite: [
    [/\bpragma\s+\w+/i, 3],
    [/\bautoincrement\b/i, 3],
    [/\bwithout\s+rowid\b/i, 3],
    [/\bsqlite_\w+/i, 2],
  ],
  soql: [
    [/\bfields\s*\(\s*(all|standard|custom)\s*\)/i, 3],
    [/\b(last|next)_n_\w+\s*:\s*\d+/i, 3],
    [/\b\w+__[cr]\b/i, 2],
    [/\bwith\s+security_enforced\b/i, 3],
    [/\b(includes|excludes)\s*\(/i, 2],
    [/\bselect\s+count\(\)\s+from\b/i, 3],
    [/\btolabel\s*\(/i, 2],
  ],
};

/**
 * Devine le dialecte d'un fichier : par son extension (PL/SQL), sinon par des indices dans le
 * texte (GO, `$$`, DBMS_OUTPUT, accents graves…) ; SQL standard à défaut.
 */
export function detectDialect(name: string, text: string): Dialect {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  if (PLSQL_EXTENSIONS.includes(extension)) return 'plsql';
  // Les commentaires ne comptent pas (un « -- exécuter avec GO » ne fait pas du T-SQL).
  const sample = text
    .slice(0, 200_000)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
  let best: Dialect = 'sql';
  let bestScore = 0;
  for (const [dialect, clues] of Object.entries(CLUES) as [Dialect, [RegExp, number][]][]) {
    const score = clues.reduce((sum, [clue, weight]) => sum + (clue.test(sample) ? weight : 0), 0);
    if (score > bestScore) {
      best = dialect;
      bestScore = score;
    }
  }
  return best;
}
