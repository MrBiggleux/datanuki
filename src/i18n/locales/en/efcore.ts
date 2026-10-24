import type { Messages } from '../../index';

export const efcore: Messages['efcore'] = {
  title: 'Entity Framework',
  targets: { ef6: 'EF 6 (EDMX)', efcore: 'EF Core (C#)' },
  intro:
    'EF Core code, like “dotnet ef dbcontext scaffold”: one class per table or view, the context with the Fluent API, functions and procedures as context methods.',
  namespace: 'Namespace',
  context: 'Context class',
  pluralize: 'Singular classes, plural DbSets',
  databaseNames: 'Keep database names (otherwise PascalCase)',
  nullable: 'Nullable reference types (“string?”, C# 8)',
  package: 'Provider NuGet package: {name} (EF Core 8 or later).',
  unsupported: 'No EF Core provider for this database.',
  generate: 'Generate code…',
  pickFolder: 'Folder for the EF Core code',
  existsTitle: 'Replace files?',
  exists: '{count} files already exist in {dir}: they will be replaced.',
  replace: 'Replace',
  saved: 'EF Core code written: {count} files',
  written: 'Files written to {dir}',
  notes: {
    'routine-skipped': 'Skipped: {name} (output parameters, which EF Core queries cannot read)',
    'relation-skipped': 'Relationship skipped: {name} (keyless entity)',
    keyless: 'Keyless entity: {name} (view or table without a primary key, read-only)',
  },
};
