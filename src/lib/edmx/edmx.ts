// Entity Framework 6 : génération d'un EDMX depuis des tables de la base, et mise à jour d'un
// EDMX existant (comme « Mettre à jour le modèle à partir de la base de données » de Visual
// Studio) : le modèle de stockage est régénéré, le modèle conceptuel garde les noms choisis
// par le développeur ; colonnes, tables et clés étrangères ajoutées ou disparues y sont
// reportées, et chaque changement est décrit.

import { DOMParser, XMLSerializer, type Document, type Element, type Node } from '@xmldom/xmldom';
import type { ColumnInfo, Relation } from '../types';
import {
  associations,
  identifier,
  keyColumns,
  newEntity,
  newRoutine,
  routineKey,
  tableKey,
  unique,
  withKeys,
  type EdmRoutine,
  type EdmTable,
  type EdmxOptions,
  type Entity,
  type Routine,
} from './model';
import {
  csdlAssociation,
  csdlAssociationSet,
  csdlEntitySet,
  csdlEntityType,
  csdlPropertyAttrs,
  edmxDocument,
  element,
  entitySetMapping,
  entityShape,
  navigationsOf,
  NS,
  complexPropertyAttrs,
  csdlComplexType,
  csdlFunctionImport,
  csdlParameter,
  DESIGNER_SCALE,
  functionImportMapping,
  scalarProperty,
  ssdlSchema,
} from './writer';

export type { EdmRoutine, EdmTable, EdmxOptions } from './model';
export { EF_PROVIDERS } from './model';

export type EdmxChangeKind =
  | 'entity-added'
  | 'entity-removed'
  | 'property-added'
  | 'property-removed'
  | 'property-changed'
  | 'key-changed'
  | 'association-added'
  | 'association-removed'
  | 'relation-skipped'
  | 'entity-dropped'
  | 'layout-changed'
  | 'diagram-created'
  | 'shape-added'
  | 'shape-removed'
  | 'function-added'
  | 'function-removed'
  | 'function-changed'
  | 'function-store-only';

export interface EdmxChange {
  kind: EdmxChangeKind;
  /** Entité (ou association) concernée. */
  name: string;
  /** Propriété concernée. */
  detail?: string;
}

/** Entités de stockage, et ensemble des noms en minuscules de chaque entité. */
function memberSets(entities: Entity[]) {
  const sets = new Map<Entity, Set<string>>();
  for (const e of entities)
    sets.set(
      e,
      new Set([e.type.toLowerCase(), ...[...e.properties.values()].map((p) => p.toLowerCase())]),
    );
  return sets;
}

/** EDMX complet pour les tables données (positions du diagramme en pixels). */
export function generateEdmx(
  tables: EdmTable[],
  relations: Relation[],
  options: EdmxOptions,
  positions: Map<string, { x: number; y: number }> = new Map(),
  routines: EdmRoutine[] = [],
  /** Nom du diagramme du concepteur écrit (« Diagram1 » par défaut). */
  diagramName?: string,
): { xml: string; changes: EdmxChange[] } {
  tables = tables.map(withKeys);
  const taken = {
    storeTypes: new Set<string>(),
    types: new Set<string>(),
    sets: new Set<string>(),
  };
  const counts = new Map<string, number>();
  for (const t of tables) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  const entities = tables.map((t) => newEntity(t, options, taken, (counts.get(t.name) ?? 0) > 1));
  const members = memberSets(entities);
  const { list, skipped } = associations(
    new Map(entities.map((e) => [e.key, e])),
    relations,
    new Set(),
    (e) => members.get(e)!,
  );
  // Fonctions et procédures : noms distincts de ceux des entités et des ensembles.
  const lower = (names: string[]) => new Set(names.map((n) => n.toLowerCase()));
  const routineNames = {
    store: lower(entities.map((e) => e.storeType)),
    imports: lower([...entities.map((e) => e.set), ...list.map((a) => a.name)]),
    types: lower([...entities.map((e) => e.type), ...list.map((a) => a.name)]),
  };
  const functions = routines.map((r) => newRoutine(r, options, routineNames));
  return {
    xml: edmxDocument(options, entities, list, positions, functions, diagramName),
    changes: [
      ...entities.map((e): EdmxChange => ({ kind: 'entity-added', name: e.type })),
      ...list.map((a): EdmxChange => ({ kind: 'association-added', name: a.name })),
      ...skipped.map((name): EdmxChange => ({ kind: 'relation-skipped', name })),
      ...functions.map(routineAdded),
    ],
  };
}

const routineAdded = (r: Routine): EdmxChange =>
  r.importName
    ? { kind: 'function-added', name: r.importName }
    : { kind: 'function-store-only', name: r.storeName };

/* ── Lecture d'un EDMX existant ──────────────────────────────────────────── */

// Lecture du document, partagée avec les modifications du modèle conceptuel (refactor.ts).
export const children = (parent: Element, ns: string, name: string): Element[] =>
  Array.from(parent.childNodes).filter(
    (n): n is Element =>
      n.nodeType === 1 && (n as Element).localName === name && (n as Element).namespaceURI === ns,
  );
export const child = (parent: Element, ns: string, name: string) => children(parent, ns, name)[0];
export const strip = (name: string | null) =>
  (name ?? '')
    .replace(/^(Self|[\w.]+)\./, '')
    .replace(/^IsTypeOf\((.*)\)$/, '$1')
    .replace(/^.*\./, '');

export interface Parsed {
  doc: Document;
  ssdl: Element;
  csdl: Element;
  csdlContainer: Element;
  mapping: Element;
  designer?: Element;
}

export function parse(xml: string): Parsed {
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(xml, 'text/xml');
  } catch (error) {
    throw new Error(`EDMX illisible : ${(error as Error).message}`, { cause: error });
  }
  const root = doc.documentElement;
  if (!root || root.localName !== 'Edmx' || root.namespaceURI !== NS.edmx)
    throw new Error('Ce fichier n’est pas un EDMX d’Entity Framework 6 (EDMX v3).');
  const runtime = child(root, NS.edmx, 'Runtime');
  const storage = runtime && child(runtime, NS.edmx, 'StorageModels');
  const conceptual = runtime && child(runtime, NS.edmx, 'ConceptualModels');
  const mappings = runtime && child(runtime, NS.edmx, 'Mappings');
  const ssdl = storage && child(storage, NS.ssdl, 'Schema');
  const csdl = conceptual && child(conceptual, NS.csdl, 'Schema');
  const mapping =
    mappings && child(child(mappings, NS.msl, 'Mapping'), NS.msl, 'EntityContainerMapping');
  const csdlContainer = csdl && child(csdl, NS.csdl, 'EntityContainer');
  if (!ssdl || !csdl || !mapping || !csdlContainer)
    throw new Error('EDMX incomplet : modèles de stockage, conceptuel ou correspondances absents.');
  return { doc, ssdl, csdl, csdlContainer, mapping, designer: child(root, NS.edmx, 'Designer') };
}

/** Tables (schéma, nom) du modèle de stockage d'un EDMX : celles à relire dans la base. */
export function edmxTables(
  xml: string,
): { schema: string; name: string; kind: 'table' | 'view' }[] {
  const { ssdl } = parse(xml);
  const container = child(ssdl, NS.ssdl, 'EntityContainer');
  return container
    ? children(container, NS.ssdl, 'EntitySet').map((set) => ({
        schema: set.getAttributeNS(NS.store, 'Schema') || set.getAttribute('Schema') || '',
        name:
          set.getAttributeNS(NS.store, 'Table') ||
          set.getAttribute('Table') ||
          set.getAttribute('Name') ||
          '',
        kind: (set.getAttributeNS(NS.store, 'Type') ?? '') === 'Views' ? 'view' : 'table',
      }))
    : [];
}

/* ── Diagrammes du concepteur ────────────────────────────────────────────── */

/** Fichier `.edmx.diagram` : diagrammes du concepteur rangés à part (Visual Studio 2012+). */
export function parseDiagramFile(xml: string): Document | undefined {
  try {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    return doc.documentElement?.localName === 'Edmx' ? doc : undefined;
  } catch {
    return undefined;
  }
}

const diagramsIn = (root: Element | null | undefined) =>
  root ? Array.from(root.getElementsByTagNameNS(NS.edmx, 'Diagrams'))[0] : undefined;

/**
 * Conteneur `Diagrams` du concepteur : celui qui contient des diagrammes, le fichier
 * `.edmx.diagram` d'abord (l'EDMX garde alors un `<Diagrams></Diagrams>` vide).
 */
export function diagramsHost(designer: Element | undefined, diagramDoc?: Document) {
  const hosts = [diagramsIn(diagramDoc?.documentElement), diagramsIn(designer)].filter(
    (h): h is Element => !!h,
  );
  return hosts.find((h) => children(h, NS.edmx, 'Diagram').length) ?? hosts[0];
}

/** Formes d'un diagramme du concepteur : type d'entité conceptuel → position (pixels). */
const shapesOf = (diagram: Element) =>
  new Map(
    children(diagram, NS.edmx, 'EntityTypeShape').flatMap((shape) => {
      const x = Number(shape.getAttribute('PointX'));
      const y = Number(shape.getAttribute('PointY'));
      if (!Number.isFinite(x) || !Number.isFinite(y)) return [];
      const position = { x: Math.round(x * DESIGNER_SCALE), y: Math.round(y * DESIGNER_SCALE) };
      return [[strip(shape.getAttribute('EntityType')), position] as const];
    }),
  );

/** Diagramme du concepteur de Visual Studio (un EDMX peut en avoir plusieurs). */
export interface DesignerDiagram {
  name: string;
  /** Entités montrées (types conceptuels) et leurs positions, en pixels. */
  shapes: Map<string, { x: number; y: number }>;
}

/** Diagrammes du concepteur d'un EDMX, ou de son fichier `.edmx.diagram` s'il est fourni. */
export function designerDiagrams(xml: string, diagramXml?: string): DesignerDiagram[] {
  const { designer } = parse(xml);
  const host = diagramsHost(designer, diagramXml ? parseDiagramFile(diagramXml) : undefined);
  return (host ? children(host, NS.edmx, 'Diagram') : []).map((d) => ({
    name: d.getAttribute('Name') ?? '',
    shapes: shapesOf(d),
  }));
}

/** Table du modèle telle qu'un diagramme la montre : position du concepteur (pixels). */
export interface EdmxDiagramTable {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  /** Colonnes du modèle de stockage : affichées avant d'être vérifiées dans la base. */
  columns: ColumnInfo[];
  position?: { x: number; y: number };
}

/** Type d'une propriété du modèle de stockage, avec ses facettes (« varchar2(40) »). */
function storePropertyType(property: Element): string {
  const type = property.getAttribute('Type') ?? '';
  const length = property.getAttribute('MaxLength');
  const precision = property.getAttribute('Precision');
  const scale = property.getAttribute('Scale');
  if (length) return `${type}(${length === 'Max' ? 'max' : length})`;
  if (precision) return `${type}(${precision}${scale ? `,${scale}` : ''})`;
  return type;
}

/**
 * Tables et vues d'un EDMX avec leurs colonnes et les positions du concepteur de Visual
 * Studio, et ses relations (table qui référence, table référencée ; clés étrangères avec
 * leurs colonnes), pour en faire un diagramme sans attendre la base.
 */
export function edmxDiagram(
  xml: string,
  /**
   * `diagramXml` : fichier `.edmx.diagram` ; `diagram` : sous-diagramme du concepteur dont les
   * entités et positions sont reprises (sinon toutes les tables, positions du premier).
   */
  { diagramXml, diagram: only }: { diagramXml?: string; diagram?: string } = {},
): {
  tables: EdmxDiagramTable[];
  links: [string, string][];
  relations: Relation[];
} {
  const { ssdl, mapping } = parse(xml);
  const storeContainer = child(ssdl, NS.ssdl, 'EntityContainer');
  const storeTypes = new Map(
    children(ssdl, NS.ssdl, 'EntityType').map((t) => {
      const key = child(t, NS.ssdl, 'Key');
      const keys = new Set(
        (key ? children(key, NS.ssdl, 'PropertyRef') : []).map((r) => r.getAttribute('Name')),
      );
      const columns: ColumnInfo[] = children(t, NS.ssdl, 'Property').map((p) => ({
        name: p.getAttribute('Name') ?? '',
        dataType: storePropertyType(p),
        nullable: p.getAttribute('Nullable') !== 'false',
        primaryKey: keys.has(p.getAttribute('Name')),
      }));
      return [t.getAttribute('Name') ?? '', columns];
    }),
  );
  // Ensemble de stockage → table ; type conceptuel → ensemble de stockage (correspondances).
  const sets = new Map(
    (storeContainer ? children(storeContainer, NS.ssdl, 'EntitySet') : []).map((set) => [
      set.getAttribute('Name') ?? '',
      {
        schema: set.getAttributeNS(NS.store, 'Schema') || set.getAttribute('Schema') || '',
        name:
          set.getAttributeNS(NS.store, 'Table') ||
          set.getAttribute('Table') ||
          set.getAttribute('Name') ||
          '',
        kind: (set.getAttributeNS(NS.store, 'Type') ?? '') === 'Views' ? 'view' : 'table',
        type: strip(set.getAttribute('EntityType')),
      } as const,
    ]),
  );
  const storeSetOf = new Map<string, string>();
  for (const setMapping of children(mapping, NS.msl, 'EntitySetMapping'))
    for (const typeMapping of children(setMapping, NS.msl, 'EntityTypeMapping')) {
      const fragmentNode = child(typeMapping, NS.msl, 'MappingFragment');
      if (fragmentNode)
        storeSetOf.set(
          strip(typeMapping.getAttribute('TypeName')),
          fragmentNode.getAttribute('StoreEntitySet') ?? '',
        );
    }
  const diagrams = designerDiagrams(xml, diagramXml);
  const shown = only === undefined ? diagrams[0] : diagrams.find((d) => d.name === only);
  const positions = new Map<string, { x: number; y: number }>();
  for (const [type, position] of shown?.shapes ?? []) {
    const set = storeSetOf.get(type);
    if (set) positions.set(set, position);
  }
  const tables = [...sets]
    .filter(([set]) => only === undefined || positions.has(set))
    .map(([set, t]) => ({
      schema: t.schema,
      name: t.name,
      kind: t.kind,
      columns: storeTypes.get(t.type) ?? [],
      position: positions.get(set),
    }));
  // Relations du stockage : rôle dépendant → rôle principal, par leurs types.
  const byType = new Map([...sets.values()].map((t) => [t.type, tableKey(t)]));
  const tableOfType = new Map([...sets.values()].map((t) => [t.type, t]));
  const links: [string, string][] = [];
  const relations: Relation[] = [];
  for (const association of children(ssdl, NS.ssdl, 'Association')) {
    const roles = new Map(
      children(association, NS.ssdl, 'End').map((end) => [
        end.getAttribute('Role') ?? '',
        strip(end.getAttribute('Type')),
      ]),
    );
    const constraint = child(association, NS.ssdl, 'ReferentialConstraint');
    const role = (side: string) =>
      constraint && child(constraint, NS.ssdl, side)?.getAttribute('Role');
    const dependentType = roles.get(role('Dependent') ?? '') ?? '';
    const principalType = roles.get(role('Principal') ?? '') ?? '';
    const dependent = byType.get(dependentType);
    const principal = byType.get(principalType);
    if (!dependent || !principal) continue;
    links.push([dependent, principal]);
    const refs = (side: string) => {
      const end = constraint && child(constraint, NS.ssdl, side);
      return (end ? children(end, NS.ssdl, 'PropertyRef') : []).map(
        (r) => r.getAttribute('Name') ?? '',
      );
    };
    const from = tableOfType.get(dependentType)!;
    const to = tableOfType.get(principalType)!;
    relations.push({
      name: association.getAttribute('Name') ?? '',
      schema: from.schema,
      table: from.name,
      columns: refs('Dependent'),
      refSchema: to.schema,
      refTable: to.name,
      refColumns: refs('Principal'),
    });
  }
  return { tables, links, relations };
}

/** Fonctions et procédures (schéma, nom) du modèle de stockage d'un EDMX. */
export function edmxRoutines(xml: string): { schema: string; name: string }[] {
  const { ssdl } = parse(xml);
  return children(ssdl, NS.ssdl, 'Function').map((f) => ({
    schema: f.getAttribute('Schema') ?? '',
    name: f.getAttribute('StoreFunctionName') || f.getAttribute('Name') || '',
  }));
}

/** Options d'un EDMX existant (espaces de noms, conteneur, fournisseur). */
export function edmxOptions(xml: string): Omit<EdmxOptions, 'provider'> {
  const { ssdl, csdl, csdlContainer, designer } = parse(xml);
  const pluralize = designer
    ? Array.from(designer.getElementsByTagNameNS(NS.edmx, 'DesignerProperty'))
        .find((p) => p.getAttribute('Name') === 'EnablePluralization')
        ?.getAttribute('Value') !== 'false'
    : true;
  return {
    namespace: csdl.getAttribute('Namespace') ?? 'Model',
    container: csdlContainer.getAttribute('Name') ?? 'Entities',
    providerName: ssdl.getAttribute('Provider') ?? '',
    providerManifestToken: ssdl.getAttribute('ProviderManifestToken') ?? '',
    pluralize,
  };
}

/* ── Résumé pour les aides IA ────────────────────────────────────────────── */

/** Type d'une propriété avec ses facettes (`String(100)`, `Decimal(18,2)`). */
function typeText(p: Element): string {
  const type = p.getAttribute('Type') ?? '?';
  const max = p.getAttribute('MaxLength');
  const precision = p.getAttribute('Precision');
  const scale = p.getAttribute('Scale');
  if (max) return `${type}(${max})`;
  if (precision) return `${type}(${precision}${scale ? `,${scale}` : ''})`;
  return type;
}

/**
 * Modèle conceptuel d'un EDMX en texte compact, pour les aides IA : entités et tables qu'elles
 * représentent, clés, propriétés (type, nullabilité, colonne si elle porte un autre nom),
 * navigations, associations et imports de fonctions. Un EDMX ne contient que la structure,
 * jamais de données.
 */
export function edmxSummary(xml: string): string {
  const { ssdl, csdl, csdlContainer, mapping } = parse(xml);
  const lines = [
    `Namespace ${csdl.getAttribute('Namespace') ?? ''}, container ${csdlContainer.getAttribute('Name') ?? ''}`,
  ];
  // Ensembles de stockage : la table (ou la vue) de chacun.
  const storeContainer = child(ssdl, NS.ssdl, 'EntityContainer');
  const tables = new Map(
    (storeContainer ? children(storeContainer, NS.ssdl, 'EntitySet') : []).map((set) => {
      const schema = set.getAttributeNS(NS.store, 'Schema') || set.getAttribute('Schema') || '';
      const name =
        set.getAttributeNS(NS.store, 'Table') ||
        set.getAttribute('Table') ||
        set.getAttribute('Name') ||
        '';
      const view = (set.getAttributeNS(NS.store, 'Type') ?? '') === 'Views';
      return [
        set.getAttribute('Name') ?? '',
        `${schema ? `${schema}.` : ''}${name}${view ? ' (view)' : ''}`,
      ];
    }),
  );
  // Correspondances : table et colonnes de chaque type d'entité.
  const mapped = new Map<string, { table: string; columns: Map<string, string> }>();
  for (const setMapping of children(mapping, NS.msl, 'EntitySetMapping'))
    for (const typeMapping of children(setMapping, NS.msl, 'EntityTypeMapping'))
      for (const fragmentNode of children(typeMapping, NS.msl, 'MappingFragment')) {
        const store = fragmentNode.getAttribute('StoreEntitySet') ?? '';
        mapped.set(strip(typeMapping.getAttribute('TypeName')), {
          table: tables.get(store) ?? store,
          columns: new Map(
            children(fragmentNode, NS.msl, 'ScalarProperty').map((p) => [
              p.getAttribute('Name') ?? '',
              p.getAttribute('ColumnName') ?? '',
            ]),
          ),
        });
      }
  const sets = new Map(
    children(csdlContainer, NS.csdl, 'EntitySet').map((set) => [
      strip(set.getAttribute('EntityType')),
      set.getAttribute('Name') ?? '',
    ]),
  );
  // Extrémités des associations : rôle → type et multiplicité.
  const ends = new Map(
    children(csdl, NS.csdl, 'Association').map((a) => [
      a.getAttribute('Name') ?? '',
      new Map(
        children(a, NS.csdl, 'End').map((end) => [
          end.getAttribute('Role') ?? '',
          { type: strip(end.getAttribute('Type')), multiplicity: end.getAttribute('Multiplicity') },
        ]),
      ),
    ]),
  );

  for (const entity of children(csdl, NS.csdl, 'EntityType')) {
    const name = entity.getAttribute('Name') ?? '';
    const map = mapped.get(name);
    lines.push(
      `Entity ${name} (set ${sets.get(name) ?? 'none'})${map ? ` maps ${map.table}` : ''}`,
    );
    const key = child(entity, NS.csdl, 'Key');
    const keys = key
      ? children(key, NS.csdl, 'PropertyRef').map((r) => r.getAttribute('Name'))
      : [];
    lines.push(`  key: ${keys.join(', ') || 'none'}`);
    for (const p of children(entity, NS.csdl, 'Property')) {
      const property = p.getAttribute('Name') ?? '';
      const generated = p.getAttributeNS(NS.annotation, 'StoreGeneratedPattern');
      const column = map?.columns.get(property);
      const flags = [
        p.getAttribute('Nullable') === 'false' ? 'not null' : 'null',
        generated && generated.toLowerCase(),
        p.getAttribute('ConcurrencyMode') === 'Fixed' && 'concurrency',
        column && column !== property && `column ${column}`,
        map && !column && 'not mapped',
      ].filter(Boolean);
      lines.push(`  ${property} ${typeText(p)} ${flags.join(', ')}`);
    }
    for (const n of children(entity, NS.csdl, 'NavigationProperty')) {
      const end = ends
        .get(strip(n.getAttribute('Relationship')))
        ?.get(n.getAttribute('ToRole') ?? '');
      lines.push(
        `  navigation ${n.getAttribute('Name') ?? ''} → ${end?.type ?? '?'} (${end?.multiplicity ?? '?'})`,
      );
    }
  }
  for (const a of children(csdl, NS.csdl, 'Association')) {
    const name = a.getAttribute('Name') ?? '';
    const roles = ends.get(name) ?? new Map();
    const constraint = child(a, NS.csdl, 'ReferentialConstraint');
    const side = (tag: 'Principal' | 'Dependent') => {
      const node = constraint && child(constraint, NS.csdl, tag);
      if (!node) return '?';
      const props = children(node, NS.csdl, 'PropertyRef').map((r) => r.getAttribute('Name'));
      return `${roles.get(node.getAttribute('Role') ?? '')?.type ?? '?'}.${props.join('+')}`;
    };
    const on = constraint ? `, ${side('Dependent')} → ${side('Principal')}` : '';
    const both = [...roles.values()].map((end) => `${end.type} (${end.multiplicity ?? '?'})`);
    lines.push(`Association ${name}: ${both.join(' — ')}${on}`);
  }
  for (const f of children(csdlContainer, NS.csdl, 'FunctionImport')) {
    const params = children(f, NS.csdl, 'Parameter').map(
      (p) =>
        `${p.getAttribute('Name') ?? ''} ${typeText(p)}${p.getAttribute('Mode') && p.getAttribute('Mode') !== 'In' ? ` ${p.getAttribute('Mode')!.toLowerCase()}` : ''}`,
    );
    const returns = f.getAttribute('ReturnType') ?? '';
    const collection = /^Collection\((?:.*\.)?([^.()]+)\)$/.exec(returns);
    const result = collection ? `collection of ${collection[1]}` : strip(returns) || 'no result';
    lines.push(`Function import ${f.getAttribute('Name') ?? ''}(${params.join(', ')}) → ${result}`);
  }
  return lines.join('\n');
}

/* ── Modifications du document, avec l'indentation de Visual Studio ──────── */

const depthOf = (node: Node) => {
  let depth = 0;
  for (let n = node.parentNode; n && n.nodeType === 1; n = n.parentNode) depth++;
  return depth;
};
const isBlank = (node: Node | null) =>
  !!node && node.nodeType === 3 && !(node.nodeValue ?? '').trim();

/** Fragment XML (une ou plusieurs balises) dans les espaces de noms de `parent`. */
function fragment(parent: Element, xml: string): Element[] {
  const wrapper = new DOMParser().parseFromString(
    `<w xmlns="${parent.namespaceURI}" xmlns:annotation="${NS.annotation}" xmlns:store="${NS.store}">${xml}</w>`,
    'text/xml',
  ).documentElement!;
  return Array.from(wrapper.childNodes)
    .filter((n): n is Element => n.nodeType === 1)
    .map((n) => parent.ownerDocument!.importNode(n, true) as Element);
}

/** Ajoute `xml` dans `parent` (à la fin, ou avant `before`), indenté comme ses frères. */
function insert(parent: Element, xml: string, before: Element | null = null) {
  const doc = parent.ownerDocument!;
  const pad = '\n' + '  '.repeat(depthOf(parent) + 1);
  for (const node of fragment(parent, xml)) {
    if (before) {
      parent.insertBefore(node, before);
      parent.insertBefore(doc.createTextNode(pad), before);
    } else if (isBlank(parent.lastChild)) {
      const closing = parent.lastChild!;
      parent.insertBefore(doc.createTextNode(pad), closing);
      parent.insertBefore(node, closing);
    } else {
      parent.appendChild(doc.createTextNode(pad));
      parent.appendChild(node);
      parent.appendChild(doc.createTextNode('\n' + '  '.repeat(depthOf(parent))));
    }
  }
}

/** Retire un élément et l'indentation qui le précède. */
function remove(node: Element) {
  const parent = node.parentNode;
  if (!parent) return;
  if (isBlank(node.previousSibling)) parent.removeChild(node.previousSibling!);
  parent.removeChild(node);
}

/* ── Mise à jour ─────────────────────────────────────────────────────────── */

/**
 * Met à jour un EDMX depuis la base : `tables`, les tables du modèle encore présentes dans la
 * base et celles à ajouter ; `relations`, leurs clés étrangères.
 */
export function updateEdmx(
  xml: string,
  tables: EdmTable[],
  relations: Relation[],
  options: EdmxOptions,
  positions: Map<string, { x: number; y: number }> = new Map(),
  routines: EdmRoutine[] | null = [],
  /** Tables retirées volontairement (absentes du diagramme), et non disparues de la base. */
  dropped: Set<string> = new Set(),
  /**
   * Diagrammes du concepteur : `diagramXml`, le fichier `.edmx.diagram` s'il existe ; `target`,
   * le diagramme mis à jour (créé s'il n'existe pas, sinon le premier) ; `mirror`, ce diagramme
   * montre exactement les tables de `positions` (sous-diagramme), sinon seules les nouvelles
   * entités y sont ajoutées.
   */
  designerOptions: { diagramXml?: string; target?: string; mirror?: boolean } = {},
): { xml: string; diagramXml?: string; changes: EdmxChange[] } {
  tables = tables.map(withKeys);
  const { doc, ssdl, csdl, csdlContainer, mapping, designer } = parse(xml);
  const changes: EdmxChange[] = [];
  const ns = csdl.getAttribute('Namespace') ?? options.namespace;
  const byKey = new Map(tables.map((t) => [tableKey(t), t]));
  const csdlTypes = new Map(
    children(csdl, NS.csdl, 'EntityType').map((e) => [e.getAttribute('Name') ?? '', e]),
  );

  // Ensembles de stockage existants et leurs correspondances conceptuelles.
  const storeContainer = child(ssdl, NS.ssdl, 'EntityContainer');
  const storeSets = new Map(
    (storeContainer ? children(storeContainer, NS.ssdl, 'EntitySet') : []).map((set) => [
      set.getAttribute('Name') ?? '',
      {
        key: tableKey({
          schema: set.getAttributeNS(NS.store, 'Schema') || set.getAttribute('Schema') || '',
          name:
            set.getAttributeNS(NS.store, 'Table') ||
            set.getAttribute('Table') ||
            set.getAttribute('Name') ||
            '',
        }),
        type: strip(set.getAttribute('EntityType')),
      },
    ]),
  );
  const oldStoreAssociations = new Set(
    children(ssdl, NS.ssdl, 'Association').map((a) => a.getAttribute('Name') ?? ''),
  );

  const taken = {
    storeTypes: new Set([...storeSets.values()].map((s) => s.type.toLowerCase())),
    types: new Set([...csdlTypes.keys()].map((n) => n.toLowerCase())),
    sets: new Set(
      children(csdlContainer, NS.csdl, 'EntitySet').map((s) =>
        (s.getAttribute('Name') ?? '').toLowerCase(),
      ),
    ),
  };

  const entities: Entity[] = [];
  const kept = new Set<string>();
  const removedTypes = new Set<string>();
  const memberOf = new Map<Entity, Set<string>>();

  for (const setMapping of children(mapping, NS.msl, 'EntitySetMapping')) {
    const typeMapping = child(setMapping, NS.msl, 'EntityTypeMapping');
    const fragmentNode = typeMapping && child(typeMapping, NS.msl, 'MappingFragment');
    if (!fragmentNode) continue;
    const storeSet = fragmentNode.getAttribute('StoreEntitySet') ?? '';
    const store = storeSets.get(storeSet);
    const type = strip(typeMapping.getAttribute('TypeName'));
    const set = setMapping.getAttribute('Name') ?? '';
    const entityType = csdlTypes.get(type);
    if (!store || !entityType) continue;
    const table = byKey.get(store.key);
    if (!table) {
      // Table disparue de la base : entité, ensemble et correspondance retirés.
      removedTypes.add(type);
      remove(entityType);
      const entitySet = children(csdlContainer, NS.csdl, 'EntitySet').find(
        (s) => s.getAttribute('Name') === set,
      );
      if (entitySet) remove(entitySet);
      remove(setMapping);
      changes.push({
        kind: dropped.has(store.key) ? 'entity-dropped' : 'entity-removed',
        name: type,
      });
      continue;
    }
    kept.add(store.key);
    const scalars = children(fragmentNode, NS.msl, 'ScalarProperty');
    const properties = new Map(
      scalars.map((s) => [s.getAttribute('ColumnName') ?? '', s.getAttribute('Name') ?? '']),
    );
    const members = new Set(
      [
        ...children(entityType, NS.csdl, 'Property'),
        ...children(entityType, NS.csdl, 'NavigationProperty'),
      ].map((p) => (p.getAttribute('Name') ?? '').toLowerCase()),
    );
    members.add(type.toLowerCase());
    const columns = new Set(table.columns.map((c) => c.name));
    const propertyNodes = new Map(
      children(entityType, NS.csdl, 'Property').map((p) => [p.getAttribute('Name') ?? '', p]),
    );

    // Colonnes disparues.
    for (const [column, property] of properties) {
      if (columns.has(column)) continue;
      const node = propertyNodes.get(property);
      if (node) remove(node);
      const scalar = scalars.find((s) => s.getAttribute('ColumnName') === column);
      if (scalar) remove(scalar);
      properties.delete(column);
      changes.push({ kind: 'property-removed', name: type, detail: property });
    }
    // Colonnes nouvelles ou modifiées.
    const firstNavigation = children(entityType, NS.csdl, 'NavigationProperty')[0] ?? null;
    for (const column of table.columns) {
      const property = properties.get(column.name);
      const attrs = csdlPropertyAttrs(options, property ?? '', column);
      if (!property) {
        const name = unique(identifier(column.name), members);
        properties.set(column.name, name);
        insert(entityType, element(0, 'Property', { ...attrs, Name: name }), firstNavigation);
        insert(fragmentNode, scalarProperty(0, name, column.name));
        changes.push({ kind: 'property-added', name: type, detail: name });
        continue;
      }
      const node = propertyNodes.get(property);
      if (!node) continue;
      let changed = false;
      for (const attr of [
        'Type',
        'Nullable',
        'MaxLength',
        'Precision',
        'Scale',
        'FixedLength',
        'Unicode',
      ]) {
        const value = attrs[attr];
        const current = node.getAttribute(attr);
        const wanted = value === undefined ? null : String(value);
        // Nullable absent = vrai (valeur par défaut d'EF).
        if (
          (current ?? (attr === 'Nullable' ? 'true' : null)) ===
          (wanted ?? (attr === 'Nullable' ? 'true' : null))
        )
          continue;
        if (wanted === null) node.removeAttribute(attr);
        else node.setAttribute(attr, wanted);
        changed = true;
      }
      if (changed) changes.push({ kind: 'property-changed', name: type, detail: property });
    }
    // Clé.
    const keys = keyColumns(table);
    const keyNode = child(entityType, NS.csdl, 'Key');
    const currentKeys = keyNode
      ? children(keyNode, NS.csdl, 'PropertyRef').map((p) => p.getAttribute('Name'))
      : [];
    const wantedKeys = keys.map((k) => properties.get(k) ?? k);
    if (currentKeys.join('|') !== wantedKeys.join('|')) {
      if (keyNode) remove(keyNode);
      const first =
        Array.from(entityType.childNodes).find((n): n is Element => n.nodeType === 1) ?? null;
      insert(
        entityType,
        element(
          depthOf(entityType) + 1,
          'Key',
          {},
          wantedKeys.map((k) => element(depthOf(entityType) + 2, 'PropertyRef', { Name: k })),
        ),
        first,
      );
      changes.push({ kind: 'key-changed', name: type });
    }
    const entity: Entity = {
      key: store.key,
      table,
      storeType: store.type,
      storeSet,
      type,
      set,
      properties,
      keys,
    };
    entities.push(entity);
    memberOf.set(entity, members);
  }

  // Tables nouvelles.
  const counts = new Map<string, number>();
  for (const t of tables) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  const added: Entity[] = [];
  for (const table of tables) {
    if (kept.has(tableKey(table))) continue;
    const entity = newEntity(table, options, taken, (counts.get(table.name) ?? 0) > 1);
    added.push(entity);
    entities.push(entity);
    memberOf.set(
      entity,
      new Set([
        entity.type.toLowerCase(),
        ...[...entity.properties.values()].map((p) => p.toLowerCase()),
      ]),
    );
    changes.push({ kind: 'entity-added', name: entity.type });
  }
  const entityMap = new Map(entities.map((e) => [e.key, e]));

  // Associations conceptuelles : celles des clés étrangères disparues (ou d'entités
  // retirées) sont supprimées, celles des nouvelles clés ajoutées.
  const csdlAssociations = new Map(
    children(csdl, NS.csdl, 'Association').map((a) => [a.getAttribute('Name') ?? '', a]),
  );
  const wanted = new Set(relations.map((r) => identifier(r.name)));
  const removedAssociations = new Set<string>();
  for (const [name, node] of csdlAssociations) {
    const ends = children(node, NS.csdl, 'End').map((e) => strip(e.getAttribute('Type')));
    const orphan = ends.some((t) => removedTypes.has(t));
    if (orphan || (oldStoreAssociations.has(name) && !wanted.has(name))) {
      removedAssociations.add(name);
      remove(node);
      changes.push({ kind: 'association-removed', name });
    }
  }
  for (const set of children(csdlContainer, NS.csdl, 'AssociationSet'))
    if (removedAssociations.has(strip(set.getAttribute('Association')))) remove(set);
  for (const type of children(csdl, NS.csdl, 'EntityType'))
    for (const nav of children(type, NS.csdl, 'NavigationProperty'))
      if (removedAssociations.has(strip(nav.getAttribute('Relationship')))) remove(nav);

  const fresh = relations.filter(
    (r) => !csdlAssociations.has(identifier(r.name)) || removedAssociations.has(identifier(r.name)),
  );
  const associationNames = new Set(
    [...csdlAssociations.keys()]
      .filter((n) => !removedAssociations.has(n))
      .map((n) => n.toLowerCase()),
  );
  const { list: newAssociations, skipped } = associations(entityMap, fresh, associationNames, (e) =>
    memberOf.get(e)!,
  );
  for (const name of skipped) changes.push({ kind: 'relation-skipped', name });

  // Entités nouvelles : type, ensemble, correspondance.
  const firstAssociation = children(csdl, NS.csdl, 'Association')[0] ?? csdlContainer;
  const typeDepth = depthOf(csdlContainer);
  for (const e of added) {
    insert(
      csdl,
      csdlEntityType(typeDepth, options, e, navigationsOf(typeDepth + 1, e, newAssociations)),
      firstAssociation,
    );
    const firstAssociationSet = children(csdlContainer, NS.csdl, 'AssociationSet')[0] ?? null;
    insert(csdlContainer, csdlEntitySet(0, e), firstAssociationSet);
    insert(mapping, entitySetMapping(depthOf(mapping) + 1, { ...options, namespace: ns }, e));
  }
  // Associations nouvelles : navigation sur les entités existantes, association, ensemble.
  for (const a of newAssociations) {
    for (const e of [a.principal, a.dependent]) {
      if (added.includes(e)) continue;
      const typeNode = children(csdl, NS.csdl, 'EntityType').find(
        (t) => t.getAttribute('Name') === e.type,
      );
      if (!typeNode) continue;
      for (const nav of navigationsOf(0, e, [a])) insert(typeNode, nav);
    }
    insert(csdl, csdlAssociation(typeDepth, a), csdlContainer);
    insert(csdlContainer, csdlAssociationSet(depthOf(csdlContainer) + 1, a));
    changes.push({ kind: 'association-added', name: a.name });
  }

  // `null` : fonctions et procédures illisibles dans cette base, gardées telles quelles.
  const functions = routines
    ? updateRoutines(
        { ssdl, csdl, csdlContainer, mapping },
        { ...options, namespace: ns },
        routines,
        changes,
      )
    : [];
  const keptFunctions = routines
    ? []
    : children(ssdl, NS.ssdl, 'Function').map((f) => new XMLSerializer().serializeToString(f));

  // Modèle de stockage : régénéré entièrement, reflet de la base.
  const { list: storeAssociations } = associations(
    entityMap,
    relations,
    new Set(),
    () => new Set(),
  );
  const storage = ssdl.parentNode as Element;
  const replacement = fragment(
    storage,
    ssdlSchema(
      depthOf(ssdl),
      options,
      entities,
      storeAssociations,
      {
        namespace: ssdl.getAttribute('Namespace') ?? `${ns}.Store`,
        container: storeContainer?.getAttribute('Name') ?? `${ns}StoreContainer`,
      },
      functions,
    ),
  )[0];
  for (const attr of ['Provider', 'ProviderManifestToken']) {
    const value = ssdl.getAttribute(attr);
    if (value) replacement.setAttribute(attr, value);
  }
  storage.replaceChild(replacement, ssdl);
  const newContainer = child(replacement, NS.ssdl, 'EntityContainer') ?? null;
  for (const f of keptFunctions) insert(replacement, f, newContainer);

  // Concepteur : formes et liaisons des entités retirées supprimées de tous les diagrammes ;
  // le diagramme visé (créé au besoin) suit les positions du diagramme de Datanuki.
  const diagramDoc = designerOptions.diagramXml
    ? parseDiagramFile(designerOptions.diagramXml)
    : undefined;
  let host: Element | undefined = diagramsHost(designer, diagramDoc);
  const { target, mirror } = designerOptions;
  if (!host && target && designer) {
    insert(designer, element(0, 'Diagrams', {}));
    host = diagramsIn(designer);
  }
  const allDiagrams = host ? children(host, NS.edmx, 'Diagram') : [];
  for (const d of allDiagrams) {
    for (const shape of children(d, NS.edmx, 'EntityTypeShape'))
      if (removedTypes.has(strip(shape.getAttribute('EntityType')))) remove(shape);
    for (const connector of children(d, NS.edmx, 'AssociationConnector'))
      if (removedAssociations.has(strip(connector.getAttribute('Association')))) remove(connector);
  }
  let diagram = target
    ? allDiagrams.find((d) => d.getAttribute('Name') === target)
    : allDiagrams[0];
  if (!diagram && target && host) {
    const id = globalThis.crypto.randomUUID().replace(/-/g, '');
    insert(host, element(0, 'Diagram', { DiagramId: id, Name: target }));
    diagram = children(host, NS.edmx, 'Diagram').find((d) => d.getAttribute('Name') === target);
    changes.push({ kind: 'diagram-created', name: target });
  }
  if (diagram) {
    // Tables déplacées sur le diagramme de Datanuki : formes du concepteur au même endroit.
    const keyOfType = new Map(entities.map((e) => [e.type, e.key]));
    let moved = 0;
    for (const shape of children(diagram, NS.edmx, 'EntityTypeShape')) {
      const position = positions.get(keyOfType.get(strip(shape.getAttribute('EntityType'))) ?? '');
      if (!position) continue;
      const x = (position.x / DESIGNER_SCALE).toFixed(3);
      const y = (position.y / DESIGNER_SCALE).toFixed(3);
      const near = (attr: string, value: string) =>
        Math.abs(Number(shape.getAttribute(attr)) - Number(value)) < 0.01;
      if (near('PointX', x) && near('PointY', y)) continue;
      shape.setAttribute('PointX', x);
      shape.setAttribute('PointY', y);
      moved++;
    }
    if (moved) changes.push({ kind: 'layout-changed', name: String(moved) });
    if (mirror) {
      // Sous-diagramme : exactement les tables du diagramme de Datanuki, et les liaisons
      // dont les deux entités y sont.
      const shown = new Set(entities.filter((e) => positions.has(e.key)).map((e) => e.type));
      const present = new Set<string>();
      const diagramName = diagram.getAttribute('Name') ?? '';
      for (const shape of children(diagram, NS.edmx, 'EntityTypeShape')) {
        const type = strip(shape.getAttribute('EntityType'));
        if (shown.has(type)) present.add(type);
        else {
          remove(shape);
          if (!removedTypes.has(type))
            changes.push({ kind: 'shape-removed', name: type, detail: diagramName });
        }
      }
      const shapes = present.size;
      entities
        .filter((e) => shown.has(e.type) && !present.has(e.type))
        .forEach((e, i) => {
          insert(diagram!, entityShape(0, ns, e, shapes + i, positions.get(e.key)));
          changes.push({ kind: 'shape-added', name: e.type, detail: diagramName });
        });
      const ends = new Map(
        children(csdl, NS.csdl, 'Association').map((a) => [
          a.getAttribute('Name') ?? '',
          children(a, NS.csdl, 'End').map((end) => strip(end.getAttribute('Type'))),
        ]),
      );
      const linked = (name: string) => ends.get(name)?.every((type) => shown.has(type)) ?? false;
      const connected = new Set<string>();
      for (const connector of children(diagram, NS.edmx, 'AssociationConnector')) {
        const name = strip(connector.getAttribute('Association'));
        if (linked(name)) connected.add(name);
        else remove(connector);
      }
      for (const name of ends.keys())
        if (linked(name) && !connected.has(name))
          insert(diagram, element(0, 'AssociationConnector', { Association: `${ns}.${name}` }));
    } else {
      const shapes = children(diagram, NS.edmx, 'EntityTypeShape').length;
      added.forEach((e, i) =>
        insert(diagram!, entityShape(0, ns, e, shapes + i, positions.get(e.key))),
      );
      for (const a of newAssociations)
        insert(diagram, element(0, 'AssociationConnector', { Association: `${ns}.${a.name}` }));
    }
  }

  return {
    xml: serialize(doc),
    // Diagrammes rangés dans le fichier `.edmx.diagram` : réécrit lui aussi.
    diagramXml:
      diagramDoc && host?.ownerDocument === diagramDoc ? serialize(diagramDoc) : undefined,
    changes,
  };
}

/** Document écrit comme Visual Studio : balises vides « <X /> », déclaration XML, fin de ligne. */
export function serialize(d: Document): string {
  let out = new XMLSerializer().serializeToString(d).replace(/([^\s/])\/>/g, '$1 />');
  if (!out.startsWith('<?xml')) out = `<?xml version="1.0" encoding="utf-8"?>\n${out}`;
  return out.endsWith('\n') ? out : `${out}\n`;
}

/* ── Mise à jour des fonctions et procédures ─────────────────────────────── */

/** Résultat « Collection(Modele.Clients_Result) » d'un import → « Clients_Result ». */
const resultTypeOf = (node: Element | undefined) =>
  /^Collection\((.*)\)$/.exec(node?.getAttribute('ReturnType') ?? '')?.[1]?.replace(/^.*\./, '');

/**
 * Fonctions du modèle : celles qui ont disparu de la base sont retirées (import, type du
 * résultat, correspondance) ; celles qui restent gardent leurs noms, leurs paramètres et les
 * propriétés de leur résultat sont mis à jour ; les nouvelles sont ajoutées. Renvoie les
 * fonctions du modèle de stockage à régénérer.
 */
function updateRoutines(
  model: { ssdl: Element; csdl: Element; csdlContainer: Element; mapping: Element },
  options: EdmxOptions,
  routines: EdmRoutine[],
  changes: EdmxChange[],
): Routine[] {
  const { ssdl, csdl, csdlContainer, mapping } = model;
  const storeNs = ssdl.getAttribute('Namespace') ?? `${options.namespace}.Store`;
  const byKey = new Map(routines.map((r) => [routineKey(r), r]));
  const storeFunctions = children(ssdl, NS.ssdl, 'Function').map((f) => ({
    name: f.getAttribute('Name') ?? '',
    key: routineKey({
      schema: f.getAttribute('Schema') ?? '',
      name: f.getAttribute('StoreFunctionName') || f.getAttribute('Name') || '',
    }),
  }));
  const mappings = children(mapping, NS.msl, 'FunctionImportMapping');
  const imports = children(csdlContainer, NS.csdl, 'FunctionImport');
  const complexTypes = () => children(csdl, NS.csdl, 'ComplexType');
  const lower = (nodes: Element[]) =>
    new Set(nodes.map((n) => (n.getAttribute('Name') ?? '').toLowerCase()));
  const taken = {
    store: lower([
      ...children(ssdl, NS.ssdl, 'EntityType'),
      ...children(ssdl, NS.ssdl, 'Function'),
    ]),
    imports: lower([
      ...children(csdlContainer, NS.csdl, 'EntitySet'),
      ...children(csdlContainer, NS.csdl, 'AssociationSet'),
      ...imports,
    ]),
    types: lower([
      ...children(csdl, NS.csdl, 'EntityType'),
      ...children(csdl, NS.csdl, 'Association'),
      ...complexTypes(),
    ]),
  };
  const depth = depthOf(csdlContainer);
  const out: Routine[] = [];

  for (const store of storeFunctions) {
    const routine = byKey.get(store.key);
    const map = mappings.find((m) => strip(m.getAttribute('FunctionName')) === store.name);
    const importName = map?.getAttribute('FunctionImportName') ?? undefined;
    const importNode = imports.find((i) => i.getAttribute('Name') === importName);
    const resultType = resultTypeOf(importNode);
    const typeNode = complexTypes().find((t) => t.getAttribute('Name') === resultType);
    if (!routine) {
      // Disparue de la base : import, correspondance et type du résultat retirés.
      if (importNode) remove(importNode);
      if (map) remove(map);
      const shared = imports.some((i) => i !== importNode && resultTypeOf(i) === resultType);
      if (typeNode && !shared) remove(typeNode);
      changes.push({ kind: 'function-removed', name: importName ?? store.name });
      continue;
    }
    const fresh = newRoutine(routine, options, {
      store: new Set(),
      imports: new Set(),
      types: new Set(),
    });
    const kept: Routine = {
      ...fresh,
      storeName: store.name,
      // Un import retiré dans Visual Studio n'est pas recréé.
      importName: importNode ? importName : undefined,
      importComposable: !!importNode && fresh.importComposable,
      resultType,
    };
    out.push(kept);
    if (!importNode || !map) continue;
    let changed = false;

    // Paramètres : réécrits s'ils ont changé (noms, sens, types).
    const wanted = routine.parameters.map((p, i) =>
      csdlParameter(0, options, kept.parameterNames[i], p),
    );
    const current = children(importNode, NS.csdl, 'Parameter');
    const same =
      current.length === wanted.length &&
      current.every((node, i) => {
        const [expected] = fragment(importNode, wanted[i]);
        return ['Name', 'Mode', 'Type', 'MaxLength', 'Precision', 'Scale'].every(
          (a) => node.getAttribute(a) === expected.getAttribute(a),
        );
      });
    if (!same) {
      for (const node of current) remove(node);
      for (const parameter of wanted) insert(importNode, parameter);
      changed = true;
    }

    // Lignes renvoyées : propriétés du type complexe (colonnes inconnues : rien ne change).
    const typeMapping = Array.from(map.getElementsByTagNameNS(NS.msl, 'ComplexTypeMapping'))[0];
    if (routine.columns.length && (!typeNode || !typeMapping)) {
      // Résultat nouveau : type complexe, type renvoyé de l'import, correspondance.
      kept.resultType = unique(`${importName}_Result`, taken.types);
      insert(csdl, csdlComplexType(depth, options, kept), csdlContainer);
      importNode.setAttribute('ReturnType', `Collection(${options.namespace}.${kept.resultType})`);
      insert(map.parentNode as Element, functionImportMapping(0, options, storeNs, kept), map);
      remove(map);
      changed = true;
    } else if (routine.columns.length && typeNode && typeMapping) {
      kept.resultProperties = syncComplexType(typeNode, typeMapping, routine, options, changes);
    }
    if (changed) changes.push({ kind: 'function-changed', name: importName! });
  }

  // Fonctions et procédures nouvelles.
  const known = new Set(storeFunctions.map((f) => f.key));
  for (const routine of routines) {
    if (known.has(routineKey(routine))) continue;
    const r = newRoutine(routine, options, taken);
    out.push(r);
    changes.push(routineAdded(r));
    if (!r.importName) continue;
    if (r.resultType) insert(csdl, csdlComplexType(depth, options, r), csdlContainer);
    insert(csdlContainer, csdlFunctionImport(depth + 1, options, r));
    insert(mapping, functionImportMapping(depthOf(mapping) + 1, options, storeNs, r));
  }
  return out;
}

/**
 * Propriétés du type complexe d'un résultat : colonnes disparues retirées, nouvelles
 * ajoutées, types mis à jour ; les noms donnés dans Visual Studio sont gardés.
 */
function syncComplexType(
  typeNode: Element,
  typeMapping: Element,
  routine: EdmRoutine,
  options: EdmxOptions,
  changes: EdmxChange[],
): Map<string, string> {
  const type = typeNode.getAttribute('Name') ?? '';
  const scalars = children(typeMapping, NS.msl, 'ScalarProperty');
  const properties = new Map(
    scalars.map((p) => [p.getAttribute('ColumnName') ?? '', p.getAttribute('Name') ?? '']),
  );
  const nodes = new Map(
    children(typeNode, NS.csdl, 'Property').map((p) => [p.getAttribute('Name') ?? '', p]),
  );
  const members = new Set([...properties.values()].map((n) => n.toLowerCase()));
  const columns = new Set(routine.columns.map((c) => c.name));
  for (const [column, property] of properties) {
    if (columns.has(column)) continue;
    const node = nodes.get(property);
    if (node) remove(node);
    const scalar = scalars.find((x) => x.getAttribute('ColumnName') === column);
    if (scalar) remove(scalar);
    properties.delete(column);
    changes.push({ kind: 'property-removed', name: type, detail: property });
  }
  for (const column of routine.columns) {
    const property = properties.get(column.name);
    if (!property) {
      const name = unique(identifier(column.name), members);
      properties.set(column.name, name);
      insert(typeNode, element(0, 'Property', complexPropertyAttrs(options, name, column)));
      insert(typeMapping, scalarProperty(0, name, column.name));
      changes.push({ kind: 'property-added', name: type, detail: name });
      continue;
    }
    const node = nodes.get(property);
    if (!node) continue;
    const attrs = complexPropertyAttrs(options, property, column);
    let differs = false;
    for (const attr of ['Type', 'Nullable', 'MaxLength', 'Precision', 'Scale']) {
      const value = attrs[attr];
      const target = value === undefined ? null : String(value);
      if (node.getAttribute(attr) === target) continue;
      if (target === null) node.removeAttribute(attr);
      else node.setAttribute(attr, target);
      differs = true;
    }
    if (differs) changes.push({ kind: 'property-changed', name: type, detail: property });
  }
  return properties;
}
