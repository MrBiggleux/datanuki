// Débogueur PL/SQL (Oracle, #35) côté interface, sans état et testé (`plsqlDebug.test.ts`) :
// unité à déboguer d'un objet de l'arborescence, bloc d'appel proposé, variables déclarées
// autour d'une ligne (paramètres et déclarations de la routine qui la contient, ou du bloc
// anonyme), points d'arrêt, compilation en mode débogage. Moteur : `drivers/oracle_debug.rs`.

import { quoteIdent } from './sql/ident';
import type { DbObject, DebugBreakpoint, DebugUnit, RoutineParameter } from './types';

/** Objets que le débogueur sait ouvrir. */
export const DEBUGGABLE: readonly DbObject['kind'][] = [
  'procedure',
  'function',
  'package',
  'trigger',
];

/** Unité dont on lit le code : le corps d'un package. */
export function debugUnitOf(object: DbObject): DebugUnit {
  const kind =
    object.kind === 'package'
      ? 'PACKAGE BODY'
      : object.kind === 'trigger'
        ? 'TRIGGER'
        : object.kind.toUpperCase();
  return { owner: object.schema, name: object.name, kind };
}

export const sameUnit = (a: DebugUnit | null | undefined, b: DebugUnit | null | undefined) =>
  !!a &&
  !!b &&
  a.owner.toUpperCase() === b.owner.toUpperCase() &&
  a.name.toUpperCase() === b.name.toUpperCase() &&
  a.kind.toUpperCase() === b.kind.toUpperCase();

/** Ajoute ou retire le point d'arrêt d'une ligne. */
export function toggleBreakpoint(list: DebugBreakpoint[], unit: DebugUnit, line: number) {
  const exists = list.some((b) => sameUnit(b.unit, unit) && b.line === line);
  return exists
    ? list.filter((b) => !(sameUnit(b.unit, unit) && b.line === line))
    : [...list, { unit, line }];
}

const name = (unit: DebugUnit) =>
  `${quoteIdent('oracle', unit.owner)}.${quoteIdent('oracle', unit.name)}`;

/** Recompilation avec les informations de débogage (variables visibles, pas à pas). */
export function compileDebugStatement(unit: DebugUnit): string {
  switch (unit.kind.toUpperCase()) {
    case 'PACKAGE BODY':
    case 'PACKAGE':
      return `ALTER PACKAGE ${name(unit)} COMPILE DEBUG BODY`;
    case 'TYPE BODY':
      return `ALTER TYPE ${name(unit)} COMPILE DEBUG BODY`;
    default:
      return `ALTER ${unit.kind.toUpperCase()} ${name(unit)} COMPILE DEBUG`;
  }
}

/**
 * Bloc d'appel proposé (à compléter : les valeurs des paramètres) : la procédure appelée par
 * ses paramètres nommés, une fonction dont le résultat est affiché par DBMS_OUTPUT ; un
 * package : un bloc où appeler le membre voulu.
 */
export function debugBlock(object: DbObject, parameters: RoutineParameter[]): string {
  const target = `${quoteIdent('oracle', object.schema)}.${quoteIdent('oracle', object.name)}`;
  if (object.kind === 'package' || object.kind === 'trigger')
    return object.kind === 'package'
      ? `BEGIN\n  NULL; -- ${target}.<membre>(…);\nEND;`
      : `BEGIN\n  NULL; -- instruction qui déclenche ${target}\nEND;`;
  const inputs = parameters.filter((p) => p.mode !== 'return');
  const args = inputs.length
    ? `(\n${inputs.map((p) => `    ${p.name.toLowerCase()} => NULL /* ${p.dataType} */`).join(',\n')}\n  )`
    : '';
  if (object.kind === 'function')
    return `DECLARE\n  v_result VARCHAR2(4000);\nBEGIN\n  v_result := ${target}${args};\n  DBMS_OUTPUT.PUT_LINE(v_result);\nEND;`;
  return `BEGIN\n  ${target}${args};\nEND;`;
}

const KEYWORDS = /^(cursor|type|subtype|procedure|function|pragma|begin|end|is|as|declare)$/i;

/** Noms déclarés d'un passage (`nom [CONSTANT] type …;`), sans types, curseurs, exceptions. */
function declarations(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(';')) {
    const m = part.trim().match(/^([\p{L}_][\p{L}\p{N}_$#]*)\s+([\p{L}_][\p{L}\p{N}_$#.%]*)/u);
    if (!m || KEYWORDS.test(m[1]) || /^exception$/i.test(m[2])) continue;
    out.push(m[1]);
  }
  return out;
}

/** Paramètres d'une en-tête `PROCEDURE p (a IN NUMBER, b OUT VARCHAR2) …`. */
function parameters(header: string): string[] {
  const open = header.indexOf('(');
  if (open < 0) return [];
  let depth = 0;
  let end = open;
  for (let i = open; i < header.length; i++) {
    if (header[i] === '(') depth++;
    else if (header[i] === ')' && --depth === 0) {
      end = i;
      break;
    }
  }
  return header
    .slice(open + 1, end)
    .split(',')
    .map((p) => p.trim().match(/^([\p{L}_][\p{L}\p{N}_$#]*)/u)?.[1])
    .filter((n): n is string => !!n && !KEYWORDS.test(n));
}

/** Retire commentaires et chaînes (leurs `;` et mots ne comptent pas). */
const code = (text: string) =>
  text
    .replace(/--[^\n]*/g, ' ')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/'(?:[^']|'')*'/g, "''");

/**
 * Variables visibles à une ligne (1 = première) : paramètres et déclarations de la routine qui
 * la contient (dans un package, la dernière en-tête PROCEDURE / FUNCTION avant elle), ou de
 * la section DECLARE d'un bloc anonyme.
 */
export function declaredNames(lines: string[], line: number): string[] {
  const upto = lines.slice(0, Math.max(1, line));
  let start = 0;
  for (let i = upto.length - 1; i >= 0; i--) {
    if (
      /^\s*(PROCEDURE|FUNCTION)\s+[\p{L}_"]/iu.test(lines[i]) ||
      /^\s*DECLARE\b/i.test(lines[i])
    ) {
      start = i;
      break;
    }
  }
  const rest = code(lines.slice(start).join('\n'));
  const begin = rest.search(/\bBEGIN\b/i);
  const head = begin >= 0 ? rest.slice(0, begin) : rest;
  if (/^\s*DECLARE\b/i.test(head)) return dedupe(declarations(head.replace(/^\s*DECLARE\b/i, '')));
  // En-tête jusqu'à IS / AS, puis les déclarations.
  const isAs = head.search(
    /\)\s*(?:RETURN\s+[\w.%]+\s*)?(?:IS|AS)\b|^\s*(?:PROCEDURE|FUNCTION)\s+[\w$#"]+\s*(?:RETURN\s+[\w.%]+\s*)?(?:IS|AS)\b/im,
  );
  const split = isAs >= 0 ? head.slice(isAs).search(/\b(IS|AS)\b/i) + isAs + 2 : head.length;
  return dedupe([...parameters(head.slice(0, split)), ...declarations(head.slice(split))]);
}

const dedupe = (names: string[]) => {
  const seen = new Set<string>();
  return names.filter((n) => {
    const key = n.toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Bloc envoyé au moteur : sans la barre oblique finale de SQL*Plus. */
export const blockToRun = (block: string) => block.replace(/\n\s*\/\s*$/, '').trim();
