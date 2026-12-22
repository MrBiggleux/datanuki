// Extraction d'un sous-ensemble cohérent de données (issue #13) : tables atteintes par les
// clés étrangères depuis une table de départ, ordre d'insertion (boucles comprises), et valeurs
// inventées proposées pour les colonnes sensibles. Module sans état, testé (subset.test.ts) ;
// la recherche des lignes et l'écriture sont dans le moteur (`subset.rs`, `anonymize.rs`),
// l'enchaînement dans `lib/subsetActions.ts`.

import { selectTop, qualifiedName, quoteIdent } from './sql/ident';
import { copyKind, neutralType, type CopyPlan } from './tableCopy';
import type {
  ColumnInfo,
  DetectedShape,
  FakeColumn,
  FakeMethod,
  IndexInfo,
  Provider,
  Relation,
  SubsetFound,
  SubsetRequest,
  SubsetWriteTable,
} from './types';

/* ── Tables atteintes ────────────────────────────────────────────────────── */

/** Table du schéma, telle que lue dans le catalogue. */
export interface SourceTable {
  schema: string;
  name: string;
  columns: ColumnInfo[];
  /** Index, seulement là où ils servent (table sans clé primaire, unicité). */
  indexes?: IndexInfo[];
}

/**
 * Place d'une table dans l'extraction : table de départ, tables dont les lignes désignent
 * celles déjà retenues, tables seulement désignées.
 */
export type SubsetRole = 'start' | 'linked' | 'referenced';

export interface ScopeTable extends SourceTable {
  id: string;
  role: SubsetRole;
  /** Colonnes qui désignent une ligne. */
  key: string[];
}

export interface ScopeRelation {
  relation: Relation;
  table: string;
  refTable: string;
  down: boolean;
}

export interface Scope {
  tables: ScopeTable[];
  relations: ScopeRelation[];
  /** Tables liées laissées de côté : rien n'y désigne une ligne à coup sûr. */
  keyless: string[];
  /** Tables désignées mais illisibles d'ici (autre schéma, droits) : à avoir dans la cible. */
  outside: string[];
}

export const tableId = (o: { schema: string; name: string }) => `${o.schema}.${o.name}`;

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Colonnes assez simples pour comparer deux lignes sans clé. */
const comparable = (provider: Provider, c: ColumnInfo) => {
  const type = neutralType(provider, c.dataType);
  return (
    !c.nullable &&
    (type?.kind === 'int' ||
      type?.kind === 'uuid' ||
      (type?.kind === 'decimal' && type.precision !== undefined) ||
      (type?.kind === 'text' && type.length !== undefined))
  );
};

/** Clé d'une table : primaire, sinon index unique obligatoire, sinon toutes ses colonnes. */
export function tableKey(provider: Provider, table: SourceTable, designated?: string[]): string[] {
  const primary = table.columns.filter((c) => c.primaryKey).map((c) => c.name);
  if (primary.length) return primary;
  const required = new Set(table.columns.filter((c) => !c.nullable).map((c) => c.name));
  const unique = (table.indexes ?? []).find(
    (i) => i.unique && i.columns.length > 0 && i.columns.every((c) => required.has(c)),
  );
  if (unique) return unique.columns;
  if (designated) return designated;
  // Table de liaison sans clé déclarée : quelques colonnes simples, toutes obligatoires.
  return table.columns.length <= 8 && table.columns.every((c) => comparable(provider, c))
    ? table.columns.map((c) => c.name)
    : [];
}

/**
 * Tables atteintes depuis `start`. Les tables désignées le sont toujours, de proche en
 * proche ; les tables liées (`linked`) seulement depuis la table de départ et d'autres tables
 * liées : partir d'une commande ne ramène pas toutes les commandes du même client.
 */
export function buildScope(
  provider: Provider,
  tables: SourceTable[],
  relations: Relation[],
  start: string,
  options: { linked: boolean; excluded?: ReadonlySet<string> },
): Scope {
  const byId = new Map(tables.map((t) => [tableId(t), t]));
  const list = relations.map((relation) => ({
    relation,
    table: tableId({ schema: relation.schema, name: relation.table }),
    refTable: tableId({ schema: relation.refSchema, name: relation.refTable }),
  }));
  const roles = new Map<string, SubsetRole>();
  const keys = new Map<string, string[]>();
  const keyless = new Set<string>();
  const outside = new Set<string>();
  if (!byId.has(start)) return { tables: [], relations: [], keyless: [], outside: [] };
  roles.set(start, 'start');
  keys.set(start, tableKey(provider, byId.get(start)!));
  const pending = [start];
  while (pending.length) {
    const id = pending.shift()!;
    const role = roles.get(id)!;
    for (const r of list) {
      if (r.table === id && r.refTable !== id) {
        const target = byId.get(r.refTable);
        if (!target) outside.add(r.refTable);
        else if (!roles.has(r.refTable)) {
          roles.set(r.refTable, 'referenced');
          keys.set(r.refTable, tableKey(provider, target, r.relation.refColumns));
          pending.push(r.refTable);
        }
      }
      if (r.refTable !== id || r.table === id || role === 'referenced' || !options.linked) continue;
      const child = byId.get(r.table);
      if (!child || roles.get(r.table) === 'linked' || r.table === start) continue;
      if (options.excluded?.has(r.table)) continue;
      const key = keys.get(r.table) ?? tableKey(provider, child);
      if (!key.length) {
        keyless.add(r.table);
        continue;
      }
      // Déjà désignée par une autre : ses propres lignes liées comptent maintenant aussi.
      roles.set(r.table, 'linked');
      keys.set(r.table, key);
      pending.push(r.table);
    }
  }
  const kept = [...roles].map(([id, role]): ScopeTable => ({
    ...byId.get(id)!,
    id,
    role,
    key: keys.get(id)!,
  }));
  return {
    tables: kept,
    relations: list
      .filter((r) => roles.has(r.table) && roles.has(r.refTable))
      .map((r) => ({
        ...r,
        down:
          options.linked &&
          roles.get(r.refTable) !== 'referenced' &&
          roles.get(r.table) !== 'referenced',
      })),
    keyless: [...keyless],
    outside: [...outside],
  };
}

/** Tables sans clé primaire dont il faut lire les index pour les suivre. */
export const withoutPrimaryKey = (tables: SourceTable[]) =>
  tables.filter((t) => !t.columns.some((c) => c.primaryKey) && !t.indexes);

const position = (table: SourceTable, name: string) =>
  table.columns.findIndex((c) => c.name === name);

/** Demande de recherche : tables et colonnes par leur rang, noms écrits pour la base. */
export function collectRequest(
  provider: Provider,
  sessionId: string,
  scope: Scope,
  query: string,
  maxRows: number | null,
): SubsetRequest {
  const at = new Map(scope.tables.map((t, i) => [t.id, i]));
  const columns = (id: string, names: string[]) =>
    names.map((n) => position(scope.tables[at.get(id)!], n));
  return {
    sessionId,
    tables: scope.tables.map((t) => ({
      name: qualifiedName(provider, t),
      columns: t.columns.map((c) => ({
        name: quoteIdent(provider, c.name),
        label: c.name,
        kind: copyKind(provider, c.dataType),
        sample: neutralType(provider, c.dataType)?.kind === 'text',
      })),
      key: columns(t.id, t.key),
    })),
    relations: scope.relations
      .map((r) => ({
        table: at.get(r.table)!,
        columns: columns(r.table, r.relation.columns),
        refTable: at.get(r.refTable)!,
        refColumns: columns(r.refTable, r.relation.refColumns),
        down: r.down,
      }))
      .filter((r) => ![...r.columns, ...r.refColumns].includes(-1)),
    start: scope.tables.findIndex((t) => t.role === 'start'),
    query,
    maxRows,
  };
}

/** Requête des clés de départ : une condition libre et un nombre de lignes. */
export function startQuery(
  provider: Provider,
  table: ScopeTable,
  where: string,
  rows: number,
): string {
  const key = table.key.map((c) => quoteIdent(provider, c)).join(', ');
  const condition = where
    .trim()
    .replace(/^where\s+/i, '')
    .replace(/;\s*$/, '')
    .trim();
  const name = qualifiedName(provider, table);
  // Condition sur ses propres lignes : un commentaire `--` à la fin n'avale pas la suite.
  return selectTop(provider, condition ? `${name}\nWHERE (${condition}\n)` : name, rows, key);
}

/* ── Ordre d'insertion ───────────────────────────────────────────────────── */

export interface SubsetOrder {
  /** Tables, désignées d'abord. */
  order: ScopeTable[];
  /** Clés étrangères laissées vides puis remplies : elles ferment une boucle. */
  deferred: ScopeRelation[];
  /** Clés étrangères obligatoires d'une boucle : la cible peut refuser les lignes. */
  unresolved: ScopeRelation[];
}

/** Colonnes d'une clé étrangère qui peuvent rester vides (hors clé de la table). */
export const clearable = (table: ScopeTable, relation: Relation) =>
  relation.columns.filter(
    (c) => !table.key.includes(c) && table.columns.some((x) => x.name === c && x.nullable),
  );

/** Ordre où chaque ligne désignée précède celle qui la désigne. */
export function insertOrder(scope: Pick<Scope, 'tables' | 'relations'>): SubsetOrder {
  const pending = [...scope.tables];
  const waiting = scope.relations.filter((r) => r.table !== r.refTable);
  const order: ScopeTable[] = [];
  const deferred: ScopeRelation[] = [];
  const unresolved: ScopeRelation[] = [];
  const blocked = (t: ScopeTable) =>
    waiting.filter((r) => r.table === t.id && pending.some((p) => p.id === r.refTable));
  /** Tables encore à placer que `t` attend, directement ou non. */
  const awaited = (t: ScopeTable) => {
    const seen = new Set<string>();
    const next = [t];
    for (let one = next.pop(); one; one = next.pop())
      for (const r of blocked(one))
        if (!seen.has(r.refTable)) {
          seen.add(r.refTable);
          next.push(pending.find((p) => p.id === r.refTable)!);
        }
    return seen;
  };
  while (pending.length) {
    let at = pending.findIndex((t) => !blocked(t).length);
    if (at < 0) {
      // Boucle : reporter les clés d'une table qui en fait partie (elle s'attend elle-même) et
      // n'attend rien d'autre ; le moins de clés possible, toutes facultatives.
      const costs = pending.map((t) => {
        const missing = blocked(t);
        const inside = missing.every((r) =>
          awaited(pending.find((p) => p.id === r.refTable)!).has(t.id),
        );
        const forced = missing.filter((r) => !clearable(t, r.relation).length).length;
        return inside ? forced * 1000 + missing.length : Infinity;
      });
      at = costs.indexOf(Math.min(...costs));
      for (const r of blocked(pending[at]))
        (clearable(pending[at], r.relation).length ? deferred : unresolved).push(r);
    }
    order.push(...pending.splice(at, 1));
  }
  return { order, deferred, unresolved };
}

/* ── Valeurs inventées ───────────────────────────────────────────────────── */

const TEXT_METHODS: FakeMethod[] = [
  'first-name',
  'last-name',
  'full-name',
  'company',
  'email',
  'phone',
  'address',
  'city',
  'iban',
  'card',
  'birth-date',
  'shape',
  'random',
  'text',
  'empty',
];

/** Ce que donne chaque méthode, pour la choisir. */
export const METHOD_EXAMPLES: Record<FakeMethod, string> = {
  'first-name': 'Camille',
  'last-name': 'Belmont',
  'full-name': 'Camille Belmont',
  company: 'Helios Studio',
  email: '…@example.org',
  phone: '+33 6 20 51 97 34',
  address: '12 rue des Lilas',
  city: 'Annecy',
  iban: 'FR46 7203…',
  card: '4539 1488…',
  shape: 'AB-12 → QF-87',
  random: 'x7k2m9…',
  text: 'Lorem ipsum…',
  'birth-date': '1984-06-12',
  date: '2024-03-08 → 2024-09-21',
  empty: 'NULL',
};

/** Méthodes qui conviennent au type d'une colonne. `key` : clé, jamais vide. */
export function methodsFor(provider: Provider, column: ColumnInfo, key: boolean): FakeMethod[] {
  const kind = neutralType(provider, column.dataType)?.kind;
  const list: FakeMethod[] =
    kind === 'text'
      ? TEXT_METHODS
      : kind === 'int' || kind === 'decimal' || kind === 'float'
        ? ['shape', 'empty']
        : kind === 'date' || kind === 'timestamp'
          ? ['birth-date', 'date', 'empty']
          : // UUID : ne dit rien de personne, et ne s'invente pas lettre à lettre.
            kind === 'uuid'
            ? []
            : ['empty'];
  return key ? list.filter((m) => m !== 'empty' && m !== 'text') : list;
}

/** `DateNaissance`, `date_naissance` → `date_naissance`, sans accent. */
const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z\d]+/g, '_')
    .replace(/^_|_$/g, '');

/** Tables de personnes : leur colonne `name` est un nom. */
const PEOPLE =
  /(^|_)(customer|client|user|utilisateur|employee|employe|contact|person|personne|patient|member|membre|student|etudiant|author|auteur|kupac|korisnik|osoba|zaposleni|pacijent)(e?s|i)?(_|$)/;

/** Noms de colonnes, du plus précis au plus général (français, anglais, serbe). */
const NAMES: [RegExp, FakeMethod][] = [
  [
    /(^|_)(password|passwd|pwd|mdp|mot_de_passe|motdepasse|lozinka|secret|token|api_?key|salt|hash|otp|pin)(_|$)/,
    'random',
  ],
  [/(^|_)(e_?mail|mail|courriel)(_|$)/, 'email'],
  [/(^|_)(phone|telephone|tel\d*|mobile|portable|gsm|fax|telefon|mobilni)(_|\d|$)/, 'phone'],
  [/(^|_)(iban|rib)(_|$)/, 'iban'],
  [/(^|_)(credit_?card|card_?(number|num|no)|(num|numero)_carte|pan)(_|$)/, 'card'],
  [
    /(^|_)(ssn|nir|social_security|securite_sociale|passport|passeport|pasos|national_id|tax_id|siren|siret|vat|jmbg|pib|cvv|cvc|bic|swift|ip|ip_address|adresse_ip|username|user_name|login)(_|$)/,
    'shape',
  ],
  [/(^|_)(birth_?(place|city)|(lieu|ville)_(de_)?naissance|mesto_rodjenja)(_|$)/, 'city'],
  [/(^|_)(birth|birthday|birth_?date|dob|naissance|rodjenja|datum_rodj\w*)(_|$)/, 'birth-date'],
  [
    /(^|_)(zip|zip_?code|postal|postal_?code|post_?code|code_?postal|cp|postanski_broj)(_|$)/,
    'shape',
  ],
  [/(^|_)(address|adresse|adresa|street|rue|voie|ulica)(_|\d|$)/, 'address'],
  [/(^|_)(city|ville|commune|town|grad)(_|$)/, 'city'],
  [/(^|_)(first_?name|given_?name|prenom|firstname|ime)(_|$)/, 'first-name'],
  [
    /(^|_)(last_?name|family_?name|surname|maiden_?name|nom_(de_)?famille|nom_naissance|prezime)(_|$)/,
    'last-name',
  ],
  [/^nom$/, 'last-name'],
  [
    /(^|_)(full_?name|nom_complet|display_?name|(contact|customer|client|employee|manager|user|person)_name|nom_(client|contact|employe))(_|$)/,
    'full-name',
  ],
  [/(^|_)(company|company_name|societe|raison_sociale|entreprise|firma)(_|$)/, 'company'],
  [
    /(^|_)(comments?|commentaires?|notes?|remarks?|remarques?|observations?|napomen[ae])(_|$)/,
    'text',
  ],
];

/** Ce qui suit un nom sensible sans l'être : `email_id`, `phone_type`, `email_verified_at`. */
const ABOUT = /_(id|type|kind|status|statut|count|verified|valid|at|on|flag|format|code)$/;

/** Remplacement proposé d'après le nom et le type d'une colonne. */
export function suggestMethod(
  provider: Provider,
  table: string,
  column: ColumnInfo,
): FakeMethod | null {
  const name = words(column.name);
  const methods = methodsFor(provider, column, false);
  const found =
    NAMES.find(([test]) => test.test(name))?.[1] ??
    (/^(name|naziv)$/.test(name) && PEOPLE.test(words(table)) ? 'full-name' : null);
  if (!found || (ABOUT.test(name) && !/(postal|zip|post)_?code$|code_?postal$/.test(name)))
    return null;
  if (methods.includes(found)) return found === 'text' && !methods.includes('text') ? null : found;
  // Numéro rangé dans un nombre (téléphone, sécurité sociale) ; date de naissance d'un type à
  // heure : même famille, méthode du type.
  return ['phone', 'card', 'shape'].includes(found) && methods.includes('shape') ? 'shape' : null;
}

const SHAPES: Record<DetectedShape, FakeMethod> = {
  email: 'email',
  iban: 'iban',
  card: 'card',
  phone: 'phone',
};

/** Choix de l'utilisateur par colonne (`table.colonne`) : une méthode, ou `null` (en clair). */
export type FakeChoices = Record<string, FakeMethod | null>;

export const columnId = (table: string, column: string) => `${table}\n${column}`;

/** Une colonne de l'extraction et ce qu'elle devient. */
export interface FakePlan {
  column: ColumnInfo;
  method: FakeMethod | null;
  /** D'où vient ce choix. */
  origin: 'chosen' | 'detected' | 'suggested' | 'none';
  methods: FakeMethod[];
  /** Masquée par la connexion : jamais en clair. */
  protected: boolean;
  /** Suit la colonne qu'elle désigne (clé étrangère). */
  follows?: { table: string; column: string };
  unique: boolean;
  domain?: number;
  max?: number;
}

/** Remplacement par défaut d'une colonne protégée (comme le moteur). */
const protective = (methods: FakeMethod[]): FakeMethod | null =>
  (['shape', 'date', 'empty'] as const).find((m) => methods.includes(m)) ?? null;

/**
 * Ce que devient chaque colonne, par table. Les colonnes d'une clé étrangère suivent celles
 * qu'elles désignent : même méthode, même domaine, donc mêmes valeurs inventées.
 */
export function fakePlans(
  provider: Provider,
  scope: Pick<Scope, 'tables' | 'relations'>,
  choices: FakeChoices,
  detected: SubsetFound['detected'] = [],
): Map<string, FakePlan[]> {
  const byId = new Map(scope.tables.map((t) => [t.id, t]));
  // Colonnes reliées par des clés étrangères : la dernière désignée décide pour toutes.
  const refs = new Map<string, { table: string; column: string }>();
  for (const r of scope.relations)
    r.relation.columns.forEach((c, i) => {
      const from = columnId(r.table, c);
      const to = { table: r.refTable, column: r.relation.refColumns[i] };
      if (columnId(to.table, to.column) !== from && !refs.has(from)) refs.set(from, to);
    });
  const rootOf = (table: string, column: string) => {
    let at = { table, column };
    const seen = new Set<string>();
    for (;;) {
      const id = columnId(at.table, at.column);
      // Boucle de clés étrangères : la plus petite, la même d'où qu'on parte.
      if (seen.has(id)) {
        const [first] = [...seen].sort();
        const [t, c] = first.split('\n');
        return { table: t, column: c };
      }
      seen.add(id);
      const next = refs.get(id);
      if (!next) return at;
      at = next;
    }
  };
  const shapes = new Map(
    detected.map((d) => [
      columnId(scope.tables[d.table].id, scope.tables[d.table].columns[d.column].name),
      d.shape,
    ]),
  );
  const domains = new Map<string, number>();
  const members = new Map<string, { table: ScopeTable; column: ColumnInfo }[]>();
  for (const table of scope.tables)
    for (const column of table.columns) {
      const root = rootOf(table.id, column.name);
      const id = columnId(root.table, root.column);
      members.set(id, [...(members.get(id) ?? []), { table, column }]);
    }

  const decide = (id: string): Omit<FakePlan, 'column' | 'follows'> => {
    const [tableName, columnName] = id.split('\n');
    const table = byId.get(tableName)!;
    const column = table.columns.find((c) => c.name === columnName)!;
    const all = members.get(id)!;
    const linked = all.length > 1 || refs.has(id);
    const isKey = linked || table.key.includes(columnName);
    const isUnique =
      isKey || (table.indexes ?? []).some((i) => i.unique && i.columns.includes(columnName));
    const methods = methodsFor(provider, column, isKey);
    const guarded = all.some((m) => shapes.get(columnId(m.table.id, m.column.name)) === null);
    const lengths = all.flatMap((m) => {
      const type = neutralType(provider, m.column.dataType);
      return type?.kind === 'text' && type.length ? [type.length] : [];
    });
    const shape = all.flatMap((m) => shapes.get(columnId(m.table.id, m.column.name)) ?? [])[0];
    const seen = shape && methods.includes(SHAPES[shape]) ? SHAPES[shape] : null;
    const named = suggestMethod(provider, table.name, column);
    // Numéro interne : garder les liens suffit, inutile de l'inventer.
    const suggested = named && methods.includes(named) ? named : null;
    const chosen = choices[id];
    const fallback = seen ?? suggested ?? (guarded ? protective(methods) : null);
    const valid = chosen !== undefined && (chosen === null ? !guarded : methods.includes(chosen));
    if (isUnique && !domains.has(id)) domains.set(id, domains.size);
    return {
      method: valid ? chosen : fallback,
      origin: valid ? 'chosen' : seen ? 'detected' : fallback ? 'suggested' : 'none',
      methods,
      protected: guarded,
      unique: isUnique,
      domain: domains.get(id),
      max: lengths.length ? Math.min(...lengths) : undefined,
    };
  };

  const decided = new Map([...members.keys()].map((id) => [id, decide(id)]));
  return new Map(
    scope.tables.map((table) => [
      table.id,
      table.columns.map((column): FakePlan => {
        const root = rootOf(table.id, column.name);
        const own = columnId(table.id, column.name) === columnId(root.table, root.column);
        return {
          column,
          ...decided.get(columnId(root.table, root.column))!,
          ...(own ? {} : { follows: root }),
        };
      }),
    ]),
  );
}

/** Valeur neutre d'une colonne obligatoire. */
function neutralValue(provider: Provider, column: ColumnInfo): string | null {
  if (column.nullable) return null;
  switch (neutralType(provider, column.dataType)?.kind) {
    case 'int':
    case 'decimal':
    case 'float':
    case 'bool':
      return '0';
    case 'date':
    case 'timestamp':
      return '1970-01-01';
    case 'time':
      return '00:00:00';
    case 'json':
      return '{}';
    default:
      // Jamais le texte vide : c'est NULL pour Oracle.
      return '-';
  }
}

/** Remplacements d'une table, dans l'ordre de ses colonnes. */
export const engineFakes = (provider: Provider, plans: FakePlan[]): FakeColumn[] =>
  plans.map((p) => ({
    method: p.method,
    kind: copyKind(provider, p.column.dataType),
    max: p.max ?? null,
    unique: p.unique,
    domain: p.domain ?? null,
    neutral: neutralValue(provider, p.column),
  }));

/* ── Écriture ────────────────────────────────────────────────────────────── */

/** Tables à écrire, dans leur ordre d'insertion ; celles sans ligne trouvée sont laissées. */
export function writeTables(
  provider: Provider,
  scope: Scope,
  order: SubsetOrder,
  fakes: Map<string, FakePlan[]>,
  plans: Map<string, CopyPlan>,
): SubsetWriteTable[] {
  const at = (table: ScopeTable, names: string[]) => names.map((n) => position(table, n));
  return order.order
    .filter((t) => plans.has(t.id))
    .map((table) => {
      const plan = plans.get(table.id)!;
      const clear = (list: ScopeRelation[]) =>
        list
          .filter((r) => r.table === table.id)
          .map((r) => at(table, clearable(table, r.relation)))
          .filter((columns) => columns.length > 0);
      const self = scope.relations.filter((r) => r.table === r.refTable && r.table === table.id);
      const byKey = self.filter((r) => same(r.relation.refColumns, table.key));
      const others = self.filter((r) => !byKey.includes(r));
      const resume = new Set(plan.resume);
      return {
        index: scope.tables.indexOf(table),
        table: plan.table,
        columns: plan.columns,
        fakes: engineFakes(provider, fakes.get(table.id)!),
        identity: plan.identity,
        deferred: clear([...order.deferred, ...others]),
        own: clear(byKey),
        // Index et clés étrangères avant les lignes : rien ne peut plus échouer après elles là
        // où un CREATE valide la transaction.
        prepare: [...plan.prepare, ...plan.finish.filter((sql) => !resume.has(sql))],
        finish: plan.resume,
        undo: plan.undo,
      };
    });
}
