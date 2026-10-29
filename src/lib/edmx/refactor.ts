// Modifications du modèle conceptuel d'un EDMX (proposées par l'IA, approuvées une à une) :
// renommer une entité, un ensemble, une propriété, une navigation ou un import de fonction,
// marquer une propriété comme jeton de concurrence. Les tables, les colonnes et les
// correspondances avec la base ne changent pas : une mise à jour depuis la base garde ces noms,
// comme ceux choisis dans le concepteur de Visual Studio.

import type { Document, Element } from '@xmldom/xmldom';
import { child, children, diagramsHost, parse, parseDiagramFile, serialize, strip } from './edmx';
import { NS } from './writer';

export type ModelChangeKind =
  | 'rename-entity'
  | 'rename-set'
  | 'rename-property'
  | 'rename-navigation'
  | 'rename-function'
  | 'concurrency';

export const MODEL_CHANGE_KINDS: ModelChangeKind[] = [
  'rename-entity',
  'rename-set',
  'rename-property',
  'rename-navigation',
  'rename-function',
  'concurrency',
];

/** Modification du modèle : `target` est le nom actuel ; `entity`, l'entité d'un membre. */
export interface ModelChange {
  kind: ModelChangeKind;
  entity?: string;
  target: string;
  /** Nouveau nom (renommages). */
  name?: string;
}

/** Pourquoi une modification ne peut pas s'appliquer. */
export type ModelChangeError =
  'not-found' | 'invalid-name' | 'keyword' | 'taken' | 'same-as-type' | 'unchanged';

export interface ModelChangeResult {
  change: ModelChange;
  error?: ModelChangeError;
}

/** Mots réservés de C# : interdits comme noms (classes et propriétés générées par T4). */
const KEYWORDS = new Set(
  (
    'abstract as base bool break byte case catch char checked class const continue decimal ' +
    'default delegate do double else enum event explicit extern false finally fixed float for ' +
    'foreach goto if implicit in int interface internal is lock long namespace new null object ' +
    'operator out override params private protected public readonly ref return sbyte sealed ' +
    'short sizeof stackalloc static string struct switch this throw true try typeof uint ulong ' +
    'unchecked unsafe ushort using virtual void volatile while'
  ).split(' '),
);

/** Nom refusé : identifiant C# invalide, ou mot réservé. */
function nameError(name: string): ModelChangeError | undefined {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return 'invalid-name';
  if (KEYWORDS.has(name)) return 'keyword';
  return undefined;
}

const same = (a: string | null | undefined, b: string) =>
  (a ?? '').toLowerCase() === b.toLowerCase();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Éléments de `root` et de ses descendants. */
function descendants(root: Element): Element[] {
  const out: Element[] = [root];
  for (const node of Array.from(root.childNodes))
    if (node.nodeType === 1) out.push(...descendants(node as Element));
  return out;
}

/** Ordre d'application : les membres avant leur entité (désignée par son nom d'origine). */
const ORDER: Record<ModelChangeKind, number> = {
  concurrency: 0,
  'rename-property': 1,
  'rename-navigation': 2,
  'rename-function': 3,
  'rename-set': 4,
  'rename-entity': 5,
};

/**
 * Applique les modifications au modèle conceptuel (et aux diagrammes du concepteur, y compris
 * le fichier `.edmx.diagram`) ; chacune est contrôlée : nom valide, libre, cible existante.
 * Celles en erreur sont ignorées, les autres appliquées ; `results` suit l'ordre donné.
 */
export function applyModelChanges(
  xml: string,
  changes: ModelChange[],
  diagramXml?: string,
): { xml: string; diagramXml?: string; results: ModelChangeResult[] } {
  const { doc, csdl, csdlContainer, mapping, designer } = parse(xml);
  const diagramDoc = diagramXml ? parseDiagramFile(diagramXml) : undefined;
  const host = diagramsHost(designer, diagramDoc);
  const ns = csdl.getAttribute('Namespace') ?? '';
  // Parties du document où un type d'entité est cité par son nom qualifié.
  const typeRoots = [csdl, mapping, ...(designer ? [designer] : [])];
  if (diagramDoc?.documentElement) typeRoots.push(diagramDoc.documentElement as Element);

  const entityTypes = () => children(csdl, NS.csdl, 'EntityType');
  const entityNamed = (name: string) => entityTypes().find((e) => e.getAttribute('Name') === name);
  // Entité désignée par son nouveau nom (renommée dans le même lot) : retrouvée par l'ancien.
  const aliases = new Map(
    changes
      .filter((c) => c.kind === 'rename-entity' && c.name)
      .map((c) => [c.name!, c.target] as const),
  );
  const findEntity = (name: string | undefined) =>
    name ? (entityNamed(name) ?? entityNamed(aliases.get(name) ?? '')) : undefined;

  /** L'entité et celles qui en héritent (leurs correspondances portent ses propriétés). */
  const family = (entity: Element): Set<string> => {
    const names = new Set([entity.getAttribute('Name') ?? '']);
    let grew = true;
    while (grew) {
      grew = false;
      for (const e of entityTypes()) {
        const base = e.getAttribute('BaseType');
        if (base && names.has(strip(base)) && !names.has(e.getAttribute('Name') ?? '')) {
          names.add(e.getAttribute('Name') ?? '');
          grew = true;
        }
      }
    }
    return names;
  };

  /** Membres (propriétés et navigations) des entités données. */
  const membersOf = (types: Set<string>) =>
    entityTypes()
      .filter((e) => types.has(e.getAttribute('Name') ?? ''))
      .flatMap((e) => [
        ...children(e, NS.csdl, 'Property'),
        ...children(e, NS.csdl, 'NavigationProperty'),
      ]);

  /** Extrémités des associations : rôle → type d'entité. */
  const roleTypes = (association: Element) =>
    new Map(
      children(association, NS.csdl, 'End').map((end) => [
        end.getAttribute('Role') ?? '',
        strip(end.getAttribute('Type')),
      ]),
    );

  const renameMember = (change: ModelChange, tag: 'Property' | 'NavigationProperty') => {
    const entity = findEntity(change.entity);
    const node =
      entity &&
      children(entity, NS.csdl, tag).find((p) => p.getAttribute('Name') === change.target);
    if (!entity || !node) return 'not-found';
    const name = change.name ?? '';
    if (name === change.target) return 'unchanged';
    const invalid = nameError(name);
    if (invalid) return invalid;
    const types = family(entity);
    if ([...types].some((type) => same(type, name))) return 'same-as-type';
    if (membersOf(types).some((m) => m !== node && same(m.getAttribute('Name'), name)))
      return 'taken';
    node.setAttribute('Name', name);
    if (tag === 'NavigationProperty') return undefined;
    const old = change.target;
    const renameRefs = (parent: Element | undefined, tagName: string, namespace: string) => {
      if (!parent) return;
      for (const ref of children(parent, namespace, tagName))
        if (ref.getAttribute('Name') === old) ref.setAttribute('Name', name);
    };
    renameRefs(child(entity, NS.csdl, 'Key'), 'PropertyRef', NS.csdl);
    // Contraintes référentielles : côté dont le rôle est cette entité (ou une entité dérivée).
    for (const association of children(csdl, NS.csdl, 'Association')) {
      const roles = roleTypes(association);
      const constraint = child(association, NS.csdl, 'ReferentialConstraint');
      for (const side of constraint
        ? [child(constraint, NS.csdl, 'Principal'), child(constraint, NS.csdl, 'Dependent')]
        : [])
        if (side && types.has(roles.get(side.getAttribute('Role') ?? '') ?? ''))
          renameRefs(side, 'PropertyRef', NS.csdl);
    }
    // Correspondances : propriétés et conditions des fragments de ces entités.
    for (const typeMapping of descendants(mapping).filter(
      (e) => e.localName === 'EntityTypeMapping',
    )) {
      const mapped = (typeMapping.getAttribute('TypeName') ?? '').split(';').map(strip);
      if (!mapped.some((t) => types.has(t))) continue;
      for (const e of descendants(typeMapping))
        if (
          (e.localName === 'ScalarProperty' || e.localName === 'Condition') &&
          e.parentNode &&
          (e.parentNode as Element).localName !== 'ComplexProperty' &&
          e.getAttribute('Name') === old
        )
          e.setAttribute('Name', name);
    }
    // Associations indépendantes : extrémité dont le rôle est cette entité.
    for (const setMapping of descendants(mapping).filter(
      (e) => e.localName === 'AssociationSetMapping',
    )) {
      const association = children(csdl, NS.csdl, 'Association').find(
        (a) => a.getAttribute('Name') === strip(setMapping.getAttribute('TypeName')),
      );
      const roles = association ? roleTypes(association) : new Map<string, string>();
      for (const end of children(setMapping, NS.msl, 'EndProperty'))
        if (types.has(roles.get(end.getAttribute('Name') ?? '') ?? ''))
          renameRefs(end, 'ScalarProperty', NS.msl);
    }
    return undefined;
  };

  /** Noms du conteneur : ensembles, ensembles d'associations, imports de fonctions. */
  const containerMembers = () =>
    ['EntitySet', 'AssociationSet', 'FunctionImport'].flatMap((tag) =>
      children(csdlContainer, NS.csdl, tag),
    );

  const renameContainerMember = (change: ModelChange, tag: 'EntitySet' | 'FunctionImport') => {
    const node = children(csdlContainer, NS.csdl, tag).find(
      (s) => s.getAttribute('Name') === change.target,
    );
    if (!node) return 'not-found';
    const name = change.name ?? '';
    if (name === change.target) return 'unchanged';
    const invalid = nameError(name);
    if (invalid) return invalid;
    if (containerMembers().some((m) => m !== node && same(m.getAttribute('Name'), name)))
      return 'taken';
    node.setAttribute('Name', name);
    const old = change.target;
    if (tag === 'EntitySet') {
      for (const set of children(csdlContainer, NS.csdl, 'AssociationSet'))
        for (const end of children(set, NS.csdl, 'End'))
          if (end.getAttribute('EntitySet') === old) end.setAttribute('EntitySet', name);
      for (const f of children(csdlContainer, NS.csdl, 'FunctionImport'))
        if (f.getAttribute('EntitySet') === old) f.setAttribute('EntitySet', name);
      for (const m of descendants(mapping))
        if (m.localName === 'EntitySetMapping' && m.getAttribute('Name') === old)
          m.setAttribute('Name', name);
    } else {
      for (const m of descendants(mapping))
        if (m.localName === 'FunctionImportMapping' && m.getAttribute('FunctionImportName') === old)
          m.setAttribute('FunctionImportName', name);
    }
    return undefined;
  };

  const renameEntity = (change: ModelChange) => {
    const entity = entityNamed(change.target);
    if (!entity) return 'not-found';
    const name = change.name ?? '';
    if (name === change.target) return 'unchanged';
    const invalid = nameError(name);
    if (invalid) return invalid;
    const types = ['EntityType', 'ComplexType', 'Association', 'EnumType'].flatMap((tag) =>
      children(csdl, NS.csdl, tag),
    );
    if (types.some((t) => t !== entity && same(t.getAttribute('Name'), name))) return 'taken';
    if (membersOf(new Set([change.target])).some((m) => same(m.getAttribute('Name'), name)))
      return 'same-as-type';
    entity.setAttribute('Name', name);
    // Références qualifiées : Self.X, Modele.X, IsTypeOf(Modele.X), Collection(Modele.X).
    const pattern = new RegExp(
      `^(IsTypeOf\\(|Collection\\()?(Self|${escape(ns)})\\.${escape(change.target)}(\\))?$`,
    );
    for (const root of typeRoots)
      for (const e of descendants(root))
        for (const attr of ['Type', 'EntityType', 'TypeName', 'ReturnType', 'BaseType']) {
          const value = e.getAttribute(attr);
          const m = value ? pattern.exec(value) : null;
          if (m) e.setAttribute(attr, `${m[1] ?? ''}${m[2]}.${name}${m[3] ?? ''}`);
        }
    return undefined;
  };

  const concurrency = (change: ModelChange) => {
    const entity = findEntity(change.entity);
    const node =
      entity &&
      children(entity, NS.csdl, 'Property').find((p) => p.getAttribute('Name') === change.target);
    if (!node) return 'not-found';
    if (node.getAttribute('ConcurrencyMode') === 'Fixed') return 'unchanged';
    node.setAttribute('ConcurrencyMode', 'Fixed');
    return undefined;
  };

  const apply = (change: ModelChange): ModelChangeError | undefined => {
    switch (change.kind) {
      case 'rename-entity':
        return renameEntity(change);
      case 'rename-set':
        return renameContainerMember(change, 'EntitySet');
      case 'rename-function':
        return renameContainerMember(change, 'FunctionImport');
      case 'rename-property':
        return renameMember(change, 'Property');
      case 'rename-navigation':
        return renameMember(change, 'NavigationProperty');
      case 'concurrency':
        return concurrency(change);
    }
  };

  const errors = new Map<ModelChange, ModelChangeError | undefined>();
  for (const change of [...changes].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]))
    errors.set(change, apply(change));
  const renamedTypes = changes.some((c) => c.kind === 'rename-entity' && !errors.get(c));
  return {
    xml: serialize(doc),
    // Fichier `.edmx.diagram` réécrit s'il porte les diagrammes et qu'une entité a changé de nom.
    diagramXml:
      diagramDoc && renamedTypes && host?.ownerDocument === diagramDoc
        ? serialize(diagramDoc as Document)
        : undefined,
    results: changes.map((change) => ({ change, error: errors.get(change) })),
  };
}

/** Contrôle d'une modification seule (sur une copie) : son erreur, ou rien si elle s'applique. */
export function checkModelChange(
  xml: string,
  change: ModelChange,
  diagramXml?: string,
): ModelChangeError | undefined {
  return applyModelChanges(xml, [change], diagramXml).results[0].error;
}

/** Modification proposée par l'IA, avec sa raison. */
export interface ProposedChange extends ModelChange {
  reason?: string;
}

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/**
 * Modifications proposées par l'IA (`{"changes": [{kind, entity, target, name, reason}],
 * "note": "…"}`) ; les entrées incomplètes ou d'une autre sorte sont écartées. `null` si la
 * réponse n'est pas lisible.
 */
export function parseModelChanges(
  text: string,
): { changes: ProposedChange[]; note?: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object' || !Array.isArray((json as { changes?: unknown }).changes))
    return null;
  const { changes, note } = json as { changes: unknown[]; note?: unknown };
  const out: ProposedChange[] = [];
  for (const raw of changes) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const kind = r.kind as ModelChangeKind;
    const target = textOf(r.target);
    if (!MODEL_CHANGE_KINDS.includes(kind) || !target) continue;
    const member =
      kind === 'rename-property' || kind === 'rename-navigation' || kind === 'concurrency';
    const entity = textOf(r.entity);
    const name = textOf(r.name);
    if (member && !entity) continue;
    if (kind !== 'concurrency' && !name) continue;
    out.push({
      kind,
      target,
      ...(member ? { entity } : {}),
      ...(kind !== 'concurrency' ? { name } : {}),
      reason: textOf(r.reason),
    });
  }
  return { changes: out, note: textOf(note) };
}
