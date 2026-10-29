// Exécution d'une fonction ou d'une procédure : appel dans la syntaxe de chaque base, avec
// les valeurs saisies ; paramètres de sortie relevés (variables, DBMS_OUTPUT). Arguments
// passés par leur nom quand la base le permet (`nom => valeur` d'Oracle et de PostgreSQL,
// `@nom = valeur` des procédures SQL Server), sinon dans l'ordre (MySQL, DuckDB, fonctions
// SQL Server) ; les variables de sortie portent le nom de leur paramètre.

import { qualifiedName, quoteIdent } from '../sql/ident';
import type { DbObject, Provider, RoutineParameter } from '../types';

export interface Argument {
  parameter: RoutineParameter;
  /** Valeur saisie : nombre, texte (mis entre apostrophes), ou expression SQL (`raw`). */
  value: string;
  isNull: boolean;
  raw: boolean;
}

const NUMBER = /^[-+]?(\d+(\.\d*)?|\.\d+)([eE][-+]?\d+)?$/;

/** Littéral SQL d'une valeur saisie. */
export function literal(argument: Pick<Argument, 'value' | 'isNull' | 'raw'>): string {
  if (argument.isNull) return 'NULL';
  const value = argument.value.trim();
  if (argument.raw || NUMBER.test(value)) return value || 'NULL';
  return `'${argument.value.replace(/'/g, "''")}'`;
}

/** Nom de variable dérivé d'un paramètre (sans préfixe, lettres, chiffres et _). */
const variable = (parameter: RoutineParameter, index: number) =>
  parameter.name.replace(/^[@:]/, '').replace(/\W/g, '_') || `p${index + 1}`;

/**
 * Arguments `nom => valeur` (Oracle, PostgreSQL) quand tous les paramètres passés ont un nom
 * (PostgreSQL en permet sans nom), sinon dans l'ordre.
 */
function argumentList(provider: Provider, passed: Argument[], value: (a: Argument) => string) {
  const named = passed.every((a) => a.parameter.name.trim());
  return passed
    .map((a) =>
      named ? `${quoteIdent(provider, a.parameter.name.trim())} => ${value(a)}` : value(a),
    )
    .join(', ');
}

/** Curseur Oracle (SYS_REFCURSOR, type REF CURSOR d'un package), lu par ALL_ARGUMENTS. */
const isCursor = (type: string) => /^(sys_)?ref\s*cursor$/i.test(type.trim());

/** Type déclarable d'une variable PL/SQL (longueur requise pour les chaînes). */
const plsqlType = (type: string) =>
  /^(N?VARCHAR2|N?CHAR|RAW)$/i.test(type.trim())
    ? `${type.trim()}(4000)`
    : type.trim() || 'VARCHAR2(4000)';

/** Instructions qui exécutent la routine (plusieurs : variables de sortie relues ensuite). */
export function callStatements(provider: Provider, routine: DbObject, args: Argument[]): string[] {
  const name = qualifiedName(provider, routine);
  const inputs = args.filter((a) => a.parameter.mode !== 'return');
  const outputs = inputs.filter((a) => a.parameter.mode !== 'in');
  const values = inputs.map(literal).join(', ');
  const isFunction = routine.kind === 'function';
  const tableFunction = isFunction && /table/i.test(routine.detail ?? '');

  switch (provider) {
    case 'postgres': {
      // Fonction : paramètres d'entrée seulement ; procédure : NULL pour ceux de sortie.
      const passed = isFunction ? inputs.filter((a) => a.parameter.mode !== 'out') : inputs;
      const list = argumentList(provider, passed, (a) =>
        a.parameter.mode === 'out' ? 'NULL' : literal(a),
      );
      return [isFunction ? `SELECT * FROM ${name}(${list})` : `CALL ${name}(${list})`];
    }
    case 'duckdb':
      return [tableFunction ? `SELECT * FROM ${name}(${values})` : `SELECT ${name}(${values})`];
    case 'mysql':
    case 'mariadb': {
      if (isFunction) return [`SELECT ${name}(${values}) AS result`];
      // Paramètres de sortie : variables de session, relues après l'appel.
      const call = inputs
        .map((a, i) => (a.parameter.mode === 'in' ? literal(a) : `@${variable(a.parameter, i)}`))
        .join(', ');
      const statements: string[] = [];
      inputs.forEach((a, i) => {
        if (a.parameter.mode === 'in-out')
          statements.push(`SET @${variable(a.parameter, i)} = ${literal(a)}`);
      });
      statements.push(`CALL ${name}(${call})`);
      if (outputs.length)
        statements.push(
          `SELECT ${outputs.map((a) => `@${variable(a.parameter, inputs.indexOf(a))} AS ${variable(a.parameter, inputs.indexOf(a))}`).join(', ')}`,
        );
      return statements;
    }
    case 'sql-server': {
      if (isFunction)
        return [
          tableFunction
            ? `SELECT * FROM ${name}(${values})`
            : `SELECT ${name}(${values}) AS result`,
        ];
      const declarations = outputs.map(
        (a) =>
          `DECLARE @${variable(a.parameter, inputs.indexOf(a))} ${a.parameter.dataType}${
            a.parameter.mode === 'in-out' ? ` = ${literal(a)}` : ''
          };`,
      );
      const call = inputs
        .map((a, i) => {
          const named = a.parameter.name ? `${a.parameter.name} = ` : '';
          return a.parameter.mode === 'in'
            ? `${named}${literal(a)}`
            : `${named}@${variable(a.parameter, i)} OUTPUT`;
        })
        .join(', ');
      const select = outputs.length
        ? `\nSELECT ${outputs.map((a) => `@${variable(a.parameter, inputs.indexOf(a))} AS ${variable(a.parameter, inputs.indexOf(a))}`).join(', ')};`
        : '';
      return [
        `${declarations.join('\n')}${declarations.length ? '\n' : ''}EXEC ${name}${call ? ` ${call}` : ''};${select}`,
      ];
    }
    case 'oracle': {
      const result = args.find((a) => a.parameter.mode === 'return');
      const cursorResult = !!result && isCursor(result.parameter.dataType);
      if (isFunction && !outputs.length && !cursorResult)
        return [`SELECT ${name}(${argumentList(provider, inputs, literal)}) AS result FROM dual`];
      // Curseurs (SYS_REFCURSOR, REF CURSOR d'un package) : variables de liaison SQL*Plus,
      // lues ensuite par PRINT comme un résultat (grille) ; une variable locale de ce type
      // ne se déclare pas sans son package et ne s'affiche pas par DBMS_OUTPUT.
      const cursors = outputs.filter((a) => isCursor(a.parameter.dataType));
      const scalars = outputs.filter((a) => !cursors.includes(a));
      const v = (a: Argument) => variable(a.parameter, inputs.indexOf(a));
      // Autres sorties : variables du bloc, affichées par DBMS_OUTPUT (console).
      const declarations = scalars.map(
        (a) =>
          `  v_${v(a)} ${plsqlType(a.parameter.dataType)}${
            a.parameter.mode === 'in-out' ? ` := ${literal(a)}` : ''
          };`,
      );
      if (result && !cursorResult)
        declarations.push(`  v_result ${plsqlType(result.parameter.dataType)};`);
      const call = argumentList(provider, inputs, (a) =>
        a.parameter.mode === 'in' ? literal(a) : cursors.includes(a) ? `:${v(a)}` : `v_${v(a)}`,
      );
      const prints = [
        ...(result && !cursorResult ? [`  DBMS_OUTPUT.PUT_LINE('result = ' || v_result);`] : []),
        ...scalars.map((a) => `  DBMS_OUTPUT.PUT_LINE('${v(a)} = ' || v_${v(a)});`),
      ];
      const invoke = !result
        ? `  ${name}(${call});`
        : `  ${cursorResult ? ':result' : 'v_result'} := ${name}(${call});`;
      const binds = [...(cursorResult ? ['result'] : []), ...cursors.map(v)];
      return [
        ...binds.map((b) => `VARIABLE ${b} REFCURSOR`),
        [
          ...(declarations.length ? ['DECLARE', ...declarations] : []),
          'BEGIN',
          invoke,
          ...prints,
          'END;',
        ].join('\n'),
        ...(binds.length ? [`PRINT ${binds.join(' ')}`] : []),
      ];
    }
    default:
      return [`SELECT ${name}(${values})`];
  }
}
