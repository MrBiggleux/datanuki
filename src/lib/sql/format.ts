// Mise en forme du SQL (raccourci `format`) : sql-formatter, chargé à la première demande
// (import dynamique : rien au démarrage), dans la syntaxe de la base. Instruction par
// instruction : un bloc que le formateur ne comprend pas (PL/SQL complexe, commande SQL*Plus)
// reste tel quel au lieu de faire échouer le reste.

import type { Dialect } from './dialect';
import { splitStatements } from './split';
import { parseSqlPlus } from './sqlplus';

/** Langage de sql-formatter pour chaque dialecte. */
const LANGUAGES = {
  sql: 'sql',
  plsql: 'plsql',
  tsql: 'transactsql',
  postgres: 'postgresql',
  mysql: 'mysql',
  sqlite: 'sqlite',
  // Pas de SOQL dans sql-formatter : le SQL standard en a la forme (SELECT … FROM … WHERE).
  soql: 'sql',
} as const satisfies Record<Dialect, string>;

export interface FormatOptions {
  /** Mots-clés en majuscules (réglage « Mots-clés en majuscules »), sinon tels quels. */
  uppercase: boolean;
}

/** Instruction mise en forme, sinon `null` (non comprise par le formateur). */
export async function formatStatement(
  sql: string,
  dialect: Dialect,
  options: FormatOptions,
): Promise<string | null> {
  if (dialect === 'plsql' && parseSqlPlus(sql)) return null;
  const { format } = await import('sql-formatter');
  try {
    return format(sql, {
      language: LANGUAGES[dialect],
      keywordCase: options.uppercase ? 'upper' : 'preserve',
      dataTypeCase: options.uppercase ? 'upper' : 'preserve',
      tabWidth: 2,
      // Variables de substitution de SQL*Plus (&nom, &&nom, &1) gardées telles quelles.
      paramTypes:
        dialect === 'plsql'
          ? { named: [':'], custom: [{ regex: String.raw`&&?[A-Za-z0-9_$#]+\.?` }] }
          : undefined,
    });
  } catch {
    return null;
  }
}

export interface Formatted {
  text: string;
  /** Instructions laissées telles quelles (non comprises). */
  skipped: number;
}

/**
 * Texte mis en forme instruction par instruction, séparateurs et commentaires entre elles
 * gardés ; renvoie aussi le nombre d'instructions laissées telles quelles.
 */
export async function formatScript(
  text: string,
  dialect: Dialect,
  options: FormatOptions,
): Promise<Formatted> {
  const statements = splitStatements(text, dialect);
  let out = '';
  let at = 0;
  let skipped = 0;
  for (const statement of statements) {
    const formatted = await formatStatement(statement.text, dialect, options);
    if (formatted === null) skipped++;
    out += text.slice(at, statement.from) + (formatted ?? statement.text);
    at = statement.to;
  }
  return { text: out + text.slice(at), skipped };
}
