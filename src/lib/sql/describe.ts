// DESCRIBE de SQL*Plus (Oracle) : la commande n'existe pas côté serveur (ORA-00900), elle est
// traduite ici en requêtes sur le dictionnaire, comme le fait SQL*Plus. L'objet est d'abord
// trouvé (`resolveSql` : objet du schéma, synonyme privé puis public), puis décrit
// (`describeSql`) : colonnes d'une table, d'une vue ou d'une vue matérialisée ; arguments
// d'une procédure, d'une fonction ou des membres d'un package ; attributs d'un type objet.
// Le résultat s'affiche dans la grille, avec les colonnes de SQL*Plus (Name, Null?, Type).

/** Objet nommé par DESCRIBE : noms en majuscules, sauf entre guillemets. */
export interface DescribeTarget {
  owner?: string;
  name: string;
  /** `@lien` : base distante, non prise en charge. */
  dbLink?: string;
}

/** Sorte d'objet décrit, d'après ALL_OBJECTS. */
export type DescribeKind = 'columns' | 'routine' | 'package' | 'type';

/** Objet trouvé par `resolveSql`. */
export interface DescribedObject {
  owner: string;
  name: string;
  kind: DescribeKind;
}

/** Repère des requêtes de DESCRIBE (démonstration). */
export const DESCRIBE_TAG = 'datanuki:describe';

const NAME = String.raw`(?:"[^"]+"|[^\s."@;]+)`;
const TARGET = new RegExp(String.raw`^(${NAME})(?:\.(${NAME}))?(?:@(\S+?))?\s*;?$`);

/** `[schéma.]objet[@lien]` d'une commande DESCRIBE, sinon `null` (aucun nom). */
export function describeTarget(text: string): DescribeTarget | null {
  const match = TARGET.exec(text.trim());
  if (!match) return null;
  const name = (part: string) => (part.startsWith('"') ? part.slice(1, -1) : part.toUpperCase());
  const [, first, second, link] = match;
  const target: DescribeTarget = second
    ? { owner: name(first), name: name(second) }
    : { name: name(first) };
  return link ? { ...target, dbLink: link } : target;
}

/** Littéral SQL d'un texte. */
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Sortes d'objets que DESCRIBE sait décrire, et leur ordre quand plusieurs portent le nom. */
const KINDS: Record<string, DescribeKind> = {
  TABLE: 'columns',
  VIEW: 'columns',
  'MATERIALIZED VIEW': 'columns',
  PROCEDURE: 'routine',
  FUNCTION: 'routine',
  PACKAGE: 'package',
  TYPE: 'type',
};

/**
 * Requête qui trouve l'objet (propriétaire, nom, type) comme SQL*Plus : l'objet du schéma
 * nommé ou courant, sinon le synonyme privé de ce schéma, sinon (schéma non précisé) le
 * synonyme public ; une ligne au plus.
 */
export function resolveSql(target: DescribeTarget): string {
  const owner = target.owner ? literal(target.owner) : "SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')";
  const name = literal(target.name);
  const candidates = [
    `SELECT ${owner} AS owner, ${name} AS name, 1 AS pick FROM dual`,
    `SELECT table_owner, table_name, 2 FROM all_synonyms WHERE owner = ${owner} AND synonym_name = ${name} AND db_link IS NULL`,
    ...(target.owner
      ? []
      : [
          `SELECT table_owner, table_name, 3 FROM all_synonyms WHERE owner = 'PUBLIC' AND synonym_name = ${name} AND db_link IS NULL`,
        ]),
  ];
  const types = Object.keys(KINDS);
  const order = types.map((type, i) => `WHEN ${literal(type)} THEN ${i}`).join(' ');
  return [
    `SELECT /* ${DESCRIBE_TAG} resolve */ owner, object_name, object_type FROM (`,
    '  SELECT o.owner, o.object_name, o.object_type',
    `  FROM (${candidates.join(' UNION ALL ')}) c`,
    '  JOIN all_objects o ON o.owner = c.owner AND o.object_name = c.name',
    `  WHERE o.object_type IN (${types.map(literal).join(', ')})`,
    `  ORDER BY c.pick, CASE o.object_type ${order} END`,
    ') WHERE ROWNUM = 1',
  ].join('\n');
}

/** Objet décrit d'après la ligne de `resolveSql`, sinon `null` (aucune ligne). */
export function describedObject(row: readonly unknown[] | undefined): DescribedObject | null {
  if (!row) return null;
  const [owner, name, type] = row.map((value) => String(value ?? ''));
  const kind = KINDS[type];
  return kind && owner && name ? { owner, name, kind } : null;
}

/** Type d'une colonne écrit comme SQL*Plus : VARCHAR2(20 CHAR), NUMBER(10,2), NUMBER(38)… */
const COLUMN_TYPE = `CASE
    WHEN data_type IN ('VARCHAR2', 'CHAR') THEN data_type || '(' || CASE char_used WHEN 'C' THEN char_length || ' CHAR' ELSE TO_CHAR(data_length) END || ')'
    WHEN data_type IN ('NVARCHAR2', 'NCHAR') THEN data_type || '(' || char_length || ')'
    WHEN data_type = 'NUMBER' AND data_precision IS NULL AND data_scale IS NULL THEN 'NUMBER'
    WHEN data_type = 'NUMBER' AND data_precision IS NULL THEN 'NUMBER(38' || CASE WHEN data_scale <> 0 THEN ',' || data_scale END || ')'
    WHEN data_type = 'NUMBER' THEN 'NUMBER(' || data_precision || CASE WHEN data_scale <> 0 THEN ',' || data_scale END || ')'
    WHEN data_type = 'FLOAT' THEN 'FLOAT(' || data_precision || ')'
    WHEN data_type IN ('RAW', 'UROWID') THEN data_type || '(' || data_length || ')'
    WHEN data_type_owner IS NOT NULL AND data_type_owner NOT IN ('SYS', 'PUBLIC') THEN data_type_owner || '.' || data_type
    ELSE data_type
  END`;

/** Type d'un argument : celui de la déclaration (%TYPE, type d'un package) s'il est connu. */
const ARGUMENT_TYPE = `CASE
    WHEN type_name IS NOT NULL THEN type_owner || '.' || type_name || CASE WHEN type_subname IS NOT NULL THEN '.' || type_subname END
    ELSE data_type
  END`;

/** Requête de description de l'objet, colonnes nommées comme dans SQL*Plus. */
export function describeSql(object: DescribedObject): string {
  const owner = literal(object.owner);
  const name = literal(object.name);
  const tag = `/* ${DESCRIBE_TAG} ${object.kind} */`;
  switch (object.kind) {
    case 'columns':
      return [
        `SELECT ${tag} column_name AS "Name",`,
        `  CASE nullable WHEN 'N' THEN 'NOT NULL' END AS "Null?",`,
        `  ${COLUMN_TYPE} AS "Type"`,
        `FROM all_tab_columns WHERE owner = ${owner} AND table_name = ${name}`,
        'ORDER BY column_id',
      ].join('\n');
    case 'type':
      return [
        `SELECT ${tag} attr_name AS "Name",`,
        `  CASE`,
        `    WHEN attr_type_name IN ('VARCHAR2', 'CHAR', 'NVARCHAR2', 'NCHAR', 'RAW') THEN attr_type_name || '(' || length || ')'`,
        `    WHEN attr_type_name = 'NUMBER' AND precision IS NOT NULL THEN 'NUMBER(' || precision || CASE WHEN scale <> 0 THEN ',' || scale END || ')'`,
        `    WHEN attr_type_owner IS NOT NULL AND attr_type_owner NOT IN ('SYS', 'PUBLIC') THEN attr_type_owner || '.' || attr_type_name`,
        `    ELSE attr_type_name`,
        `  END AS "Type"`,
        `FROM all_type_attrs WHERE owner = ${owner} AND type_name = ${name}`,
        'ORDER BY attr_no',
      ].join('\n');
    case 'routine':
    case 'package': {
      // Valeur de retour d'une fonction : argument sans nom en position 0.
      const columns = [
        `CASE WHEN position = 0 THEN NULL ELSE argument_name END AS "Argument"`,
        `${ARGUMENT_TYPE} AS "Type"`,
        `CASE WHEN position = 0 THEN 'RETURN' ELSE in_out END AS "In/Out"`,
        `CASE defaulted WHEN 'Y' THEN 'DEFAULT' END AS "Default?"`,
      ];
      const inPackage = object.kind === 'package';
      return [
        `SELECT ${tag} ${inPackage ? 'object_name AS "Member",\n  ' : ''}${columns.join(',\n  ')}`,
        `FROM all_arguments WHERE owner = ${owner} AND ${
          inPackage ? `package_name = ${name}` : `object_name = ${name} AND package_name IS NULL`
        } AND data_level = 0`,
        `ORDER BY ${inPackage ? 'object_name, overload, ' : ''}position`,
      ].join('\n');
    }
  }
}

/** Nom de l'objet tel qu'écrit dans les messages (schéma précisé compris). */
export const targetText = (target: DescribeTarget) =>
  `${target.owner ? `${target.owner}.` : ''}${target.name}${target.dbLink ? `@${target.dbLink}` : ''}`;
