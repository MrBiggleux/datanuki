import type { Messages } from '../../index';

export const efcore: Messages['efcore'] = {
  title: 'Entity Framework',
  targets: { ef6: 'EF 6 (EDMX)', efcore: 'EF Core (C#)' },
  intro:
    'EF Core kod, kao „dotnet ef dbcontext scaffold”: jedna klasa po tabeli ili pogledu, kontekst sa Fluent API-jem, funkcije i procedure kao metode konteksta.',
  namespace: 'Imenski prostor',
  context: 'Klasa konteksta',
  pluralize: 'Klase u jednini, DbSet u množini',
  databaseNames: 'Zadrži nazive iz baze (inače PascalCase)',
  nullable: 'Nullable referentni tipovi („string?”, C# 8)',
  package: 'NuGet paket dobavljača: {name} (EF Core 8 ili noviji).',
  unsupported: 'Za ovu bazu ne postoji EF Core dobavljač.',
  generate: 'Generiši kod…',
  pickFolder: 'Folder za EF Core kod',
  existsTitle: 'Zameniti datoteke?',
  exists: '{count} datoteka već postoji u {dir}: biće zamenjene.',
  replace: 'Zameni',
  saved: 'EF Core kod je upisan: {count} datoteka',
  written: 'Datoteke upisane u {dir}',
  notes: {
    'routine-skipped':
      'Preskočeno: {name} (izlazni parametri, koje EF Core upiti ne umeju da pročitaju)',
    'relation-skipped': 'Preskočena veza: {name} (entitet bez ključa)',
    keyless: 'Entitet bez ključa: {name} (pogled ili tabela bez primarnog ključa, samo za čitanje)',
  },
};
