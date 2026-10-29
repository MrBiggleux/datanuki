// Dépendances d'un objet : relevé par le texte (moteur de démo, miroir de `by_text` de
// crates/datanuki-core/src/dependencies.rs), disposition du mini-diagramme centré sur
// l'objet, script de suppression et avertissements. Module sans état, testé
// (dependencies.test.ts).

import { dropForeignKey, dropObject } from './ddl/drop';
import { qualifiedName } from './sql/ident';
import type {
  DbObject,
  Dependencies,
  ObjectDependency,
  ObjectKind,
  Provider,
  Relation,
} from './types';

const WORD = /[\p{L}\p{N}_$#]/u;

/** Code sans ses commentaires ni ses chaînes entre apostrophes. */
function strip(code: string): string {
  return code.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, ' ');
}

/**
 * Le nom apparaît-il dans le code comme identifiant (hors commentaires et chaînes), sans
 * tenir compte de la casse ? `"nom"`, `[nom]`, `` `nom` `` et `schéma.nom` comptent.
 */
export function mentions(code: string, name: string): boolean {
  if (!name) return false;
  const text = strip(code).toLowerCase();
  const target = name.toLowerCase();
  let from = 0;
  for (;;) {
    const at = text.indexOf(target, from);
    if (at < 0) return false;
    const before = text[at - 1] ?? '';
    const after = text[at + target.length] ?? '';
    if (!WORD.test(before) && !WORD.test(after)) return true;
    from = at + 1;
  }
}

/** Catégories dont le code peut employer un autre objet. */
const CODE: ObjectKind[] = [
  'view',
  'materialized-view',
  'function',
  'procedure',
  'package',
  'trigger',
];

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function link(object: DbObject, via: ObjectDependency['via']): ObjectDependency {
  return {
    schema: object.schema,
    name: object.name,
    kind: object.kind,
    ...(object.parent ? { parent: object.parent } : {}),
    via,
    ...(object.detail ? { detail: object.detail } : {}),
  };
}

/** Lectures nécessaires au relevé par le texte (méthodes du moteur de démo). */
export interface TextSources {
  relations(schema: string): Promise<Relation[]>;
  objects(schema: string, kind: ObjectKind): Promise<DbObject[]>;
  source(object: DbObject): Promise<string>;
}

/**
 * Dépendances relevées sans catalogue : clés étrangères, puis noms employés dans le code des
 * vues, routines et déclencheurs du schéma.
 */
export async function textDependencies(object: DbObject, io: TextSources): Promise<Dependencies> {
  const { schema } = object;
  const is = (s: string, n: string) => same(s, schema) && same(n, object.name);
  const out: Dependencies = { uses: [], usedBy: [] };
  if (object.kind === 'table') {
    for (const r of await io.relations(schema).catch(() => [])) {
      const from = is(r.schema, r.table);
      const to = is(r.refSchema, r.refTable);
      const fk = (s: string, name: string): ObjectDependency => ({
        schema: s,
        name,
        kind: 'table',
        via: 'foreign-key',
        detail: r.name,
      });
      if (from && !to) out.uses.push(fk(r.refSchema, r.refTable));
      else if (to && !from) out.usedBy.push(fk(r.schema, r.table));
    }
  }
  const code = (
    await Promise.all(CODE.map((kind) => io.objects(schema, kind).catch(() => [])))
  ).flat();
  const sources = await Promise.all(code.map((o) => io.source(o).catch(() => null)));
  let source: string | null = null;
  for (const [i, other] of code.entries()) {
    const text = sources[i];
    if (other.kind === object.kind && is(other.schema, other.name)) source = text;
    else if (other.kind === 'trigger' && other.parent && same(other.parent, object.name))
      out.usedBy.push(link(other, 'trigger'));
    else if (text && mentions(text, object.name)) out.usedBy.push(link(other, 'code'));
  }
  if (object.kind === 'trigger' && object.parent)
    out.uses.push({ schema, name: object.parent, kind: 'table', via: 'trigger' });
  if (source !== null) {
    const tables = (
      await Promise.all(
        (['table', 'sequence'] as const).map((k) => io.objects(schema, k).catch(() => [])),
      )
    ).flat();
    for (const candidate of [...tables, ...code.filter((o) => o.kind !== 'trigger')]) {
      if (is(candidate.schema, candidate.name)) continue;
      if (object.parent && same(object.parent, candidate.name)) continue;
      if (mentions(source, candidate.name)) out.uses.push(link(candidate, 'code'));
    }
  }
  return tidy(out);
}

const KIND_ORDER: ObjectKind[] = [
  'table',
  'view',
  'materialized-view',
  'function',
  'procedure',
  'package',
  'trigger',
  'sequence',
  'type',
  'synonym',
  'event',
];

/** Doublons retirés (le premier lien gardé), tri par nature puis par nom. */
function tidy(deps: Dependencies): Dependencies {
  const clean = (list: ObjectDependency[]) => {
    const seen = new Set<string>();
    return list
      .filter((d) => {
        const key = [
          d.schema.toLowerCase(),
          d.name.toLowerCase(),
          d.kind,
          d.parent ?? '',
          d.via === 'foreign-key' ? (d.detail ?? '') : '',
        ].join('\u0001');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort(
        (a, b) =>
          KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
          a.schema.localeCompare(b.schema) ||
          a.name.localeCompare(b.name),
      );
  };
  return { uses: clean(deps.uses), usedBy: clean(deps.usedBy) };
}

/** Objet de l'arborescence correspondant à une dépendance (pour s'y recentrer). */
export function dependencyObject(dep: ObjectDependency): DbObject {
  return {
    schema: dep.schema,
    name: dep.name,
    kind: dep.kind,
    ...(dep.parent ? { parent: dep.parent } : {}),
    // Signature d'une routine (PostgreSQL) ; le nom d'une clé n'identifie pas l'objet.
    ...(dep.detail && dep.via !== 'foreign-key' && dep.detail.startsWith('(')
      ? { detail: dep.detail }
      : {}),
  };
}

/* ── Mini-diagramme ─────────────────────────────────────────────────────── */

export const NODE_WIDTH = 168;
export const NODE_HEIGHT = 30;
const GAP = 10;
const COLUMN_GAP = 96;

export interface LayoutNode {
  /** `uses` à gauche (ce que l'objet emploie), `used-by` à droite, `center` l'objet. */
  side: 'uses' | 'used-by' | 'center';
  x: number;
  y: number;
  dep?: ObjectDependency;
}

export interface DependencyLayout {
  width: number;
  height: number;
  nodes: LayoutNode[];
  /** Objets non dessinés de chaque côté (au-delà de `max`), listés en dessous. */
  hidden: { uses: number; usedBy: number };
}

/**
 * Disposition en trois colonnes : ce que l'objet emploie à gauche, l'objet au centre, ce qui
 * l'emploie à droite ; les flèches vont de ce qui dépend vers ce dont il dépend (de droite à
 * gauche). Au plus `max` objets par côté.
 */
export function dependencyLayout(deps: Dependencies, max = 8): DependencyLayout {
  const left = deps.uses.slice(0, max);
  const right = deps.usedBy.slice(0, max);
  const rows = Math.max(left.length, right.length, 1);
  const height = rows * NODE_HEIGHT + (rows - 1) * GAP;
  const width = NODE_WIDTH * 3 + COLUMN_GAP * 2;
  const column = (list: ObjectDependency[], side: 'uses' | 'used-by', x: number) => {
    const top = (height - (list.length * NODE_HEIGHT + Math.max(0, list.length - 1) * GAP)) / 2;
    return list.map((dep, i) => ({ side, x, y: top + i * (NODE_HEIGHT + GAP), dep }));
  };
  return {
    width,
    height,
    nodes: [
      { side: 'center', x: NODE_WIDTH + COLUMN_GAP, y: (height - NODE_HEIGHT) / 2 },
      ...column(left, 'uses', 0),
      ...column(right, 'used-by', (NODE_WIDTH + COLUMN_GAP) * 2),
    ],
    hidden: {
      uses: deps.uses.length - left.length,
      usedBy: deps.usedBy.length - right.length,
    },
  };
}

/** Courbe d'un nœud vers le centre (côté gauche ou droit du centre). */
export function edgePath(layout: DependencyLayout, node: LayoutNode): string {
  const center = layout.nodes[0];
  const cy = center.y + NODE_HEIGHT / 2;
  const ny = node.y + NODE_HEIGHT / 2;
  // Du dépendant vers ce dont il dépend : centre → gauche, droite → centre.
  const [x1, y1, x2, y2] =
    node.side === 'uses'
      ? [center.x, cy, node.x + NODE_WIDTH, ny]
      : [node.x, ny, center.x + NODE_WIDTH, cy];
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

/* ── Suppression ─────────────────────────────────────────────────────────── */

/** Objets que l'on peut supprimer depuis l'arborescence. */
export const DROPPABLE: ObjectKind[] = [
  'table',
  'view',
  'materialized-view',
  'function',
  'procedure',
  'package',
  'trigger',
  'sequence',
  'type',
  'synonym',
  'event',
];

/**
 * Script de suppression d'un objet : pour une table, les clés étrangères des autres tables
 * qui la référencent d'abord ; `cascade` (PostgreSQL) emporte aussi vues et routines
 * dépendantes.
 */
export function dropScript(
  provider: Provider,
  object: DbObject,
  deps: Dependencies,
  cascade = false,
): string[] {
  const statements: string[] = [];
  if (object.kind === 'table') {
    for (const d of deps.usedBy) {
      if (d.via !== 'foreign-key' || !d.detail) continue;
      const relation: Relation = {
        name: d.detail,
        schema: d.schema,
        table: d.name,
        columns: [],
        refSchema: object.schema,
        refTable: object.name,
        refColumns: [],
      };
      const sql = !cascade && dropForeignKey(provider, relation);
      if (sql) statements.push(sql);
    }
    statements.push(`DROP TABLE ${qualifiedName(provider, object)}`);
  } else {
    const sql = dropObject(provider, object.schema, object);
    if (sql) statements.push(sql);
  }
  if (cascade && provider === 'postgres' && statements.length)
    statements[statements.length - 1] += ' CASCADE';
  return statements;
}

/** Ce qui dépend de l'objet et n'est pas emporté avec lui : clés et déclencheurs à part. */
export const brokenBy = (deps: Dependencies) =>
  deps.usedBy.filter((d) => d.via !== 'foreign-key' && d.via !== 'trigger');
