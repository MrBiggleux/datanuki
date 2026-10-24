// Code EF Core d'une base, comme `dotnet ef dbcontext scaffold` : une classe par table ou vue,
// le contexte (DbSet, configuration en Fluent API : clés, colonnes, relations) et, en plus,
// les fonctions et procédures en méthodes du contexte (Database.SqlQuery, EF Core 8).

import type { EdmRoutine, EdmTable } from '../edmx/model';
import { isIdentity, plural, singular, storeType, unique } from '../edmx/model';
import { qualifiedName } from '../sql/ident';
import type { ColumnInfo, Provider, Relation } from '../types';
import { clrType, csIdentifier, csString, pascal, propertyType, type ClrType } from './csharp';

export interface EfCoreOptions {
  /** Espace de noms des classes (« Ventes.Data »). */
  namespace: string;
  /** Classe du contexte (« VentesContext »). */
  context: string;
  provider: Provider;
  /** Classes au singulier, DbSet au pluriel. */
  pluralize: boolean;
  /** Noms de la base gardés tels quels (sinon en PascalCase). */
  databaseNames: boolean;
  /** Types référence nullables de C# 8 (« string? », « = null! »). */
  nullableReferences: boolean;
}

/** Fournisseurs EF Core : paquet NuGet et méthode de configuration. */
export const EFCORE_PROVIDERS: Partial<Record<Provider, { package: string; use: string }>> = {
  'sql-server': { package: 'Microsoft.EntityFrameworkCore.SqlServer', use: 'UseSqlServer' },
  postgres: { package: 'Npgsql.EntityFrameworkCore.PostgreSQL', use: 'UseNpgsql' },
  mysql: { package: 'Pomelo.EntityFrameworkCore.MySql', use: 'UseMySql' },
  mariadb: { package: 'Pomelo.EntityFrameworkCore.MySql', use: 'UseMySql' },
  oracle: { package: 'Oracle.EntityFrameworkCore', use: 'UseOracle' },
  sqlite: { package: 'Microsoft.EntityFrameworkCore.Sqlite', use: 'UseSqlite' },
};

export interface EfCoreFile {
  name: string;
  text: string;
}

export type EfCoreNoteKind =
  'entity' | 'keyless' | 'relation' | 'relation-skipped' | 'routine' | 'routine-skipped';

export interface EfCoreNote {
  kind: EfCoreNoteKind;
  name: string;
  detail?: string;
}

interface Property {
  column: ColumnInfo;
  name: string;
  type: ClrType;
}

interface Navigation {
  name: string;
  target: Entity;
  collection: boolean;
  required: boolean;
}

interface Entity {
  table: EdmTable;
  className: string;
  setName: string;
  properties: Property[];
  /** Colonnes de la clé primaire ; vide : entité sans clé (vue, table sans clé). */
  keys: string[];
  navigations: Navigation[];
  /** Noms des membres de la classe (en minuscules), pour éviter les doublons. */
  members: Set<string>;
}

interface Link {
  relation: Relation;
  dependent: Entity;
  principal: Entity;
  dependentNavigation: string;
  principalNavigation: string;
  oneToOne: boolean;
  /** Clé référencée autre que la clé primaire (HasPrincipalKey). */
  alternateKey: boolean;
}

const tableKey = (t: { schema: string; name: string }) => `${t.schema}.${t.name}`;
const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));
const indent = (lines: string[], pad: string) => lines.map((l) => (l ? pad + l : l));

/** Types de colonnes que le fournisseur choisit seul pour le type CLR (pas de HasColumnType). */
const DEFAULT_TYPES: Partial<Record<Provider, string[]>> = {
  'sql-server': [
    'int',
    'bigint',
    'smallint',
    'tinyint',
    'bit',
    'uniqueidentifier',
    'datetime2',
    'float',
    'real',
    'date',
    'time',
    'datetimeoffset',
    'varbinary',
  ],
  postgres: [
    'integer',
    'int',
    'int4',
    'serial',
    'bigint',
    'int8',
    'bigserial',
    'smallint',
    'int2',
    'boolean',
    'bool',
    'uuid',
    'double precision',
    'float8',
    'real',
    'float4',
    'bytea',
    'timestamp with time zone',
    'timestamptz',
    'date',
    'interval',
    'time',
    'time without time zone',
    'inet',
  ],
  sqlite: ['integer', 'real', 'blob', 'text'],
  mysql: ['int', 'bigint', 'smallint', 'double', 'float'],
  mariadb: ['int', 'bigint', 'smallint', 'double', 'float'],
};

/** Types de chaînes à longueur (HasMaxLength) ; à longueur fixe ; non Unicode (SQL Server). */
const LENGTH_TYPES = /^(n?varchar2?|n?char|character varying|character|bpchar|varchar)$/;
const FIXED_TYPES = /^(n?char|character|bpchar)$/;
/** Chaînes sans longueur choisies par défaut par le fournisseur. */
const DEFAULT_TEXT: Partial<Record<Provider, RegExp>> = {
  'sql-server': /^n?varchar$/,
  postgres: /^(text|character varying)$/,
  sqlite: /^text$/,
  mysql: /^longtext$/,
  mariadb: /^longtext$/,
};

/** Code EF Core des tables, relations et fonctions données. */
export function scaffoldEfCore(
  tables: EdmTable[],
  relations: Relation[],
  routines: EdmRoutine[],
  options: EfCoreOptions,
): { files: EfCoreFile[]; notes: EfCoreNote[] } {
  const { provider, pluralize, databaseNames } = options;
  const notes: EfCoreNote[] = [];
  const classNames = new Set([options.context.toLowerCase()]);
  const setNames = new Set<string>();
  const counts = new Map<string, number>();
  for (const t of tables) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
  const nameOf = (raw: string) => (databaseNames ? csIdentifier(raw) : pascal(raw));

  // Entités : noms, propriétés, clé.
  const entities = tables.map((table): Entity => {
    const raw = (counts.get(table.name) ?? 0) > 1 ? `${table.schema}_${table.name}` : table.name;
    const base = nameOf(raw);
    const className = unique(pluralize && !databaseNames ? singular(base) : base, classNames);
    const setName = unique(pluralize && !databaseNames ? plural(className) : base, setNames);
    const members = new Set([className.toLowerCase()]);
    const properties = table.columns.map((column) => {
      let name = nameOf(column.name);
      // Un membre ne peut pas porter le nom de sa classe.
      if (name === className) name = `${name}1`;
      return { column, name: unique(name, members), type: clrType(provider, column.dataType) };
    });
    const keys =
      table.kind === 'table' ? table.columns.filter((c) => c.primaryKey).map((c) => c.name) : [];
    notes.push({ kind: keys.length ? 'entity' : 'keyless', name: className });
    return { table, className, setName, properties, keys, navigations: [], members };
  });
  const byKey = new Map(entities.map((e) => [tableKey(e.table), e]));

  // Relations : navigations de part et d'autre, configurées côté dépendant.
  const links: Link[] = [];
  const pairs = new Map<string, number>();
  for (const r of relations) {
    const k = `${r.schema}.${r.table}>${r.refSchema}.${r.refTable}`;
    pairs.set(k, (pairs.get(k) ?? 0) + 1);
  }
  for (const relation of relations) {
    const dependent = byKey.get(tableKey({ schema: relation.schema, name: relation.table }));
    const principal = byKey.get(tableKey({ schema: relation.refSchema, name: relation.refTable }));
    if (!dependent || !principal) continue;
    const props = relation.columns.map((c) =>
      dependent.properties.find((p) => p.column.name === c),
    );
    if (!dependent.keys.length || !principal.keys.length || props.some((p) => !p)) {
      notes.push({ kind: 'relation-skipped', name: relation.name });
      continue;
    }
    const required = props.every((p) => !p!.column.nullable);
    const oneToOne = sameSet(relation.columns, dependent.keys);
    // Navigation vers la table référencée : la colonne sans son « Id », sinon la classe.
    const stripped =
      props.length === 1 ? props[0]!.name.replace(/_?(Id|ID|Key)$/, '') : principal.className;
    const dependentNavigation = unique(
      stripped && stripped !== props[0]!.name ? stripped : principal.className,
      dependent.members,
    );
    const many =
      (pairs.get(
        `${relation.schema}.${relation.table}>${relation.refSchema}.${relation.refTable}`,
      ) ?? 0) > 1;
    const collection = pluralize ? plural(dependent.className) : dependent.className;
    const principalNavigation = unique(
      dependent === principal
        ? `Inverse${dependentNavigation}`
        : many
          ? `${dependent.className}${pluralize && !oneToOne ? plural(dependentNavigation) : dependentNavigation}`
          : oneToOne
            ? dependent.className
            : collection,
      principal.members,
    );
    dependent.navigations.push({
      name: dependentNavigation,
      target: principal,
      collection: false,
      required,
    });
    principal.navigations.push({
      name: principalNavigation,
      target: dependent,
      collection: !oneToOne,
      required: false,
    });
    links.push({
      relation,
      dependent,
      principal,
      dependentNavigation,
      principalNavigation,
      oneToOne,
      alternateKey: !sameSet(relation.refColumns, principal.keys),
    });
    notes.push({ kind: 'relation', name: relation.name });
  }

  const files: EfCoreFile[] = entities.map((e) => ({
    name: `${e.className}.cs`,
    text: entityClass(e, options),
  }));
  const functions = routineMethods(routines, options, entities, classNames, notes);
  files.push({ name: `${options.context}.cs`, text: contextClass(entities, links, options) });
  if (functions) files.push(...functions);
  return { files, notes };
}

/* ── Classes des entités ─────────────────────────────────────────────────── */

function usings(types: ClrType[], extra: string[] = []) {
  const set = new Set(['System', 'System.Collections.Generic', ...extra]);
  for (const t of types) if (t.using) set.add(t.using);
  return [...set].map((u) => `using ${u};`);
}

function entityClass(e: Entity, options: EfCoreOptions): string {
  const nrt = options.nullableReferences;
  const lines: string[] = [];
  for (const p of e.properties) {
    const nullable = p.column.nullable && !e.keys.includes(p.column.name);
    const type = propertyType(p.type, nullable, nrt);
    const init = nrt && p.type.reference && !nullable ? ' = null!;' : '';
    lines.push(`public ${type} ${p.name} { get; set; }${init}`, '');
  }
  for (const n of [...e.navigations].sort((a, b) => a.name.localeCompare(b.name))) {
    if (n.collection)
      lines.push(
        `public virtual ICollection<${n.target.className}> ${n.name} { get; set; } = new List<${n.target.className}>();`,
        '',
      );
    else if (n.required && nrt)
      lines.push(`public virtual ${n.target.className} ${n.name} { get; set; } = null!;`, '');
    else
      lines.push(
        `public virtual ${n.target.className}${nrt ? '?' : ''} ${n.name} { get; set; }`,
        '',
      );
  }
  if (lines.at(-1) === '') lines.pop();
  return [
    ...usings(e.properties.map((p) => p.type)),
    '',
    `namespace ${options.namespace};`,
    '',
    `public partial class ${e.className}`,
    '{',
    ...indent(lines, '    '),
    '}',
    '',
  ].join('\n');
}

/* ── Contexte ────────────────────────────────────────────────────────────── */

/** Configuration d'une colonne (lignes « .HasMaxLength(50) »…), vide si rien à dire. */
function propertyConfig(p: Property, provider: Provider, nrt: boolean, nullable: boolean) {
  const out: string[] = [];
  const raw = p.column.dataType.trim();
  const store = storeType(raw);
  const base = store.base;
  if (p.name !== p.column.name) out.push(`.HasColumnName(${csString(p.column.name)})`);
  if (provider === 'sql-server' && (base === 'timestamp' || base === 'rowversion')) {
    out.push('.IsRowVersion()', '.IsConcurrencyToken()');
    return out;
  }
  if (p.type.name === 'string') {
    const length = Number(store.maxLength);
    if (LENGTH_TYPES.test(base) && Number.isFinite(length)) {
      out.push(`.HasMaxLength(${length})`);
      if (FIXED_TYPES.test(base)) out.push('.IsFixedLength()');
    } else if (!DEFAULT_TEXT[provider]?.test(base)) {
      out.push(`.HasColumnType(${csString(raw)})`);
    }
    if (provider === 'sql-server' && /^(var)?char$|^text$/.test(base))
      out.push('.IsUnicode(false)');
  } else if (p.type.name === 'decimal' && store.precision !== undefined && !/money/.test(base)) {
    out.push(
      store.scale !== undefined
        ? `.HasPrecision(${store.precision}, ${store.scale})`
        : `.HasPrecision(${store.precision})`,
    );
  } else if (
    !DEFAULT_TYPES[provider]?.includes(base) &&
    !(p.type.name === 'bool' && /^tinyint\(1\)$/.test(raw))
  ) {
    out.push(`.HasColumnType(${csString(raw)})`);
  }
  // Valeur par défaut de la base (expression SQL) ; MySQL rend des littéraux sans guillemets.
  const def = p.column.default?.trim();
  if (def && provider !== 'mysql' && provider !== 'mariadb' && !/^(generated|identity)/i.test(def))
    out.push(`.HasDefaultValueSql(${csString(def)})`);
  else if (isIdentity(p.column) && !def) out.push('.ValueGeneratedOnAdd()');
  if (!nullable && p.type.reference && !nrt) out.push('.IsRequired()');
  return out;
}

const lambda = (names: string[], v: string) =>
  names.length === 1
    ? `${v} => ${v}.${names[0]}`
    : `${v} => new { ${names.map((n) => `${v}.${n}`).join(', ')} }`;

function entityConfig(e: Entity, links: Link[], options: EfCoreOptions): string[] {
  const { provider } = options;
  const lines: string[] = [];
  const propsOf = (columns: string[], entity: Entity) =>
    columns.map((c) => entity.properties.find((p) => p.column.name === c)!.name);
  if (e.keys.length) lines.push(`entity.HasKey(${lambda(propsOf(e.keys, e), 'e')});`, '');
  else lines.push('entity.HasNoKey();', '');
  // Schéma : sans objet pour SQLite (main) ; MySQL n'a que des bases (Pomelo le refuse).
  const schema =
    !e.table.schema ||
    (provider === 'sqlite' && e.table.schema === 'main') ||
    provider === 'mysql' ||
    provider === 'mariadb'
      ? ''
      : `, ${csString(e.table.schema)}`;
  lines.push(
    `entity.${e.table.kind === 'view' ? 'ToView' : 'ToTable'}(${csString(e.table.name)}${schema});`,
    '',
  );
  for (const p of e.properties) {
    const nullable = p.column.nullable && !e.keys.includes(p.column.name);
    const config = propertyConfig(p, provider, options.nullableReferences, nullable);
    if (!config.length) continue;
    lines.push(`entity.Property(e => e.${p.name})`, ...indent(config, '    '));
    lines[lines.length - 1] += ';';
    lines.push('');
  }
  for (const link of links.filter((l) => l.dependent === e)) {
    const fk = propsOf(link.relation.columns, e);
    const relation = [
      link.oneToOne
        ? `entity.HasOne(d => d.${link.dependentNavigation}).WithOne(p => p.${link.principalNavigation})`
        : `entity.HasOne(d => d.${link.dependentNavigation}).WithMany(p => p.${link.principalNavigation})`,
    ];
    const generic = link.oneToOne ? `<${e.className}>` : '';
    if (link.alternateKey)
      relation.push(
        `    .HasPrincipalKey${generic}(${lambda(propsOf(link.relation.refColumns, link.principal), 'p')})`,
      );
    relation.push(`    .HasForeignKey${generic}(${lambda(fk, 'd')})`);
    // Pas d'action connue : NO ACTION, la base refuse ; EF détache les entités chargées.
    relation.push('    .OnDelete(DeleteBehavior.ClientSetNull)');
    relation.push(`    .HasConstraintName(${csString(link.relation.name)});`);
    lines.push(...relation, '');
  }
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

function contextClass(entities: Entity[], links: Link[], options: EfCoreOptions): string {
  const nrt = options.nullableReferences;
  const sets = entities.map(
    (e) =>
      `public virtual DbSet<${e.className}> ${e.setName} { get; set; }${nrt ? ' = null!;' : ''}`,
  );
  const configs = entities.flatMap((e) => [
    `modelBuilder.Entity<${e.className}>(entity =>`,
    '{',
    ...indent(entityConfig(e, links, options), '    '),
    '});',
    '',
  ]);
  const body = [
    `public ${options.context}(DbContextOptions<${options.context}> options)`,
    '    : base(options)',
    '{',
    '}',
    '',
    ...sets.flatMap((s) => [s, '']),
    'protected override void OnModelCreating(ModelBuilder modelBuilder)',
    '{',
    ...indent([...configs, 'OnModelCreatingPartial(modelBuilder);'], '    '),
    '}',
    '',
    'partial void OnModelCreatingPartial(ModelBuilder modelBuilder);',
  ];
  return [
    'using System;',
    'using System.Collections.Generic;',
    'using Microsoft.EntityFrameworkCore;',
    '',
    `namespace ${options.namespace};`,
    '',
    `public partial class ${options.context} : DbContext`,
    '{',
    ...indent(body, '    '),
    '}',
    '',
  ].join('\n');
}

/* ── Fonctions et procédures ─────────────────────────────────────────────── */

/** Paramètre dans le texte SQL, remplacé par « {nom} » une fois le texte échappé. */
const slot = (name: string) => `\uE000${name}\uE000`;

/** Chaîne interpolée C# (« $"…" ») du texte SQL : guillemets et accolades échappés. */
const interpolated = (sql: string) =>
  `$"${sql
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\{/g, '{{')
    .replace(/\}/g, '}}')
    .replace(/\uE000([^\uE000]+)\uE000/g, '{$1}')}"`;

/**
 * Méthodes du contexte (fichier `Contexte.Functions.cs`) et classes des résultats : lignes
 * d'une procédure (Task<List<…>>), d'une fonction table (IQueryable, composable), valeur d'une
 * fonction scalaire, exécution d'une procédure sans résultat. Paramètres de sortie : non pris
 * en charge par les requêtes interpolées d'EF Core (routine signalée, ignorée).
 */
function routineMethods(
  routines: EdmRoutine[],
  options: EfCoreOptions,
  entities: Entity[],
  classNames: Set<string>,
  notes: EfCoreNote[],
): EfCoreFile[] | null {
  const { provider, nullableReferences: nrt } = options;
  const contextMembers = new Set(entities.map((e) => e.setName.toLowerCase()));
  const methods: string[] = [];
  const files: EfCoreFile[] = [];
  const usingTypes: ClrType[] = [];
  for (const routine of routines) {
    if (routine.parameters.some((p) => p.mode !== 'in')) {
      notes.push({ kind: 'routine-skipped', name: routine.name, detail: 'out' });
      continue;
    }
    const target = qualifiedName(provider, routine);
    const paramNames = new Set<string>(['cancellationtoken']);
    const params = routine.parameters.map((p, i) => {
      const base = pascal(p.name.replace(/^[@:]/, '') || `param${i + 1}`);
      const name = csIdentifier(unique(base[0].toLowerCase() + base.slice(1), paramNames));
      const type = clrType(provider, p.dataType);
      usingTypes.push(type);
      return { name, type: propertyType(type, true, nrt) };
    });
    const args = params.map((p) => slot(p.name)).join(', ');
    const signature = params.map((p) => `${p.type} ${p.name}`);
    const method = unique(pascal(routine.name), contextMembers);
    const scalar =
      routine.kind === 'function' &&
      !routine.columns.length &&
      !!routine.returns &&
      !/^(void|setof\b|table\b|trigger$)/i.test(routine.returns.trim());
    const doc = `/// <summary>${routine.kind === 'procedure' ? 'Procédure' : 'Fonction'} ${escapeXml(`${routine.schema}.${routine.name}`)}.</summary>`;

    if (routine.columns.length) {
      // Classe du résultat : propriétés nommées comme les colonnes (attribut Column sinon).
      const resultClass = unique(`${pascal(routine.name)}Result`, classNames);
      const members = new Set([resultClass.toLowerCase()]);
      const props = routine.columns.map((c) => {
        let name = pascal(c.name);
        if (name === resultClass) name = `${name}1`;
        name = unique(name, members);
        const type = clrType(provider, c.dataType);
        return { name, column: c, type };
      });
      const needsColumn = props.some((p) => p.name !== p.column.name);
      files.push({
        name: `${resultClass}.cs`,
        text: [
          ...usings(
            props.map((p) => p.type),
            needsColumn ? ['System.ComponentModel.DataAnnotations.Schema'] : [],
          ),
          '',
          `namespace ${options.namespace};`,
          '',
          `/// <summary>Ligne renvoyée par ${escapeXml(`${routine.schema}.${routine.name}`)}.</summary>`,
          `public partial class ${resultClass}`,
          '{',
          ...indent(
            props
              .flatMap((p) => [
                ...(p.name !== p.column.name ? [`[Column(${csString(p.column.name)})]`] : []),
                `public ${propertyType(p.type, p.column.nullable, nrt)} ${p.name} { get; set; }${
                  nrt && p.type.reference && !p.column.nullable ? ' = null!;' : ''
                }`,
                '',
              ])
              .slice(0, -1),
            '    ',
          ),
          '}',
          '',
        ].join('\n'),
      });
      const composable = routine.kind === 'function';
      const sql = composable
        ? `SELECT * FROM ${target}(${args})`
        : provider === 'sql-server'
          ? `EXEC ${target} ${args}`.trim()
          : `CALL ${target}(${args})`;
      if (composable)
        methods.push(
          doc,
          `public IQueryable<${resultClass}> ${method}(${signature.join(', ')})`,
          `    => Database.SqlQuery<${resultClass}>(${interpolated(sql)});`,
          '',
        );
      else
        methods.push(
          doc,
          `public Task<List<${resultClass}>> ${method}Async(${[...signature, 'CancellationToken cancellationToken = default'].join(', ')})`,
          `    => Database.SqlQuery<${resultClass}>(${interpolated(sql)}).ToListAsync(cancellationToken);`,
          '',
        );
    } else if (scalar) {
      const type = clrType(provider, routine.returns!);
      usingTypes.push(type);
      const alias =
        provider === 'mysql' || provider === 'mariadb'
          ? '`Value`'
          : provider === 'sql-server'
            ? '[Value]'
            : '"Value"';
      const sql = `SELECT ${target}(${args}) AS ${alias}${provider === 'oracle' ? ' FROM DUAL' : ''}`;
      methods.push(
        doc,
        `public Task<${propertyType(type, true, nrt)}> ${method}Async(${[...signature, 'CancellationToken cancellationToken = default'].join(', ')})`,
        `    => Database.SqlQuery<${propertyType(type, true, true)}>(${interpolated(sql)}).SingleAsync(cancellationToken);`,
        '',
      );
    } else {
      const sql =
        provider === 'sql-server'
          ? `EXEC ${target} ${args}`.trim()
          : provider === 'oracle'
            ? `BEGIN ${target}(${args}); END;`
            : routine.kind === 'function'
              ? `SELECT ${target}(${args})`
              : `CALL ${target}(${args})`;
      methods.push(
        doc,
        `public Task<int> ${method}Async(${[...signature, 'CancellationToken cancellationToken = default'].join(', ')})`,
        `    => Database.ExecuteSqlAsync(${interpolated(sql)}, cancellationToken);`,
        '',
      );
    }
    notes.push({ kind: 'routine', name: routine.name });
  }
  if (!methods.length) return files.length ? files : null;
  methods.pop();
  files.push({
    name: `${options.context}.Functions.cs`,
    text: [
      ...usings(usingTypes, [
        'System.Linq',
        'System.Threading',
        'System.Threading.Tasks',
        'Microsoft.EntityFrameworkCore',
      ]),
      '',
      `namespace ${options.namespace};`,
      '',
      `public partial class ${options.context}`,
      '{',
      ...indent(methods, '    '),
      '}',
      '',
    ].join('\n'),
  });
  return files;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
