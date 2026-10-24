export const efcore = {
  title: 'Entity Framework',
  targets: { ef6: 'EF 6 (EDMX)', efcore: 'EF Core (C#)' },
  intro:
    'Code EF Core, comme « dotnet ef dbcontext scaffold » : une classe par table ou vue, le contexte en Fluent API, les fonctions et procédures en méthodes du contexte.',
  namespace: 'Espace de noms',
  context: 'Classe du contexte',
  pluralize: 'Classes au singulier, DbSet au pluriel',
  databaseNames: 'Garder les noms de la base (sinon PascalCase)',
  nullable: 'Types référence nullables (« string? », C# 8)',
  package: 'Paquet NuGet du fournisseur : {name} (EF Core 8 ou plus récent).',
  unsupported: 'Pas de fournisseur EF Core pour cette base.',
  generate: 'Générer le code…',
  pickFolder: 'Dossier du code EF Core',
  existsTitle: 'Remplacer les fichiers ?',
  exists: '{count} fichiers existent déjà dans {dir} : ils seront remplacés.',
  replace: 'Remplacer',
  saved: 'Code EF Core écrit : {count} fichiers',
  written: 'Fichiers écrits dans {dir}',
  notes: {
    'routine-skipped':
      'Ignorée : {name} (paramètres de sortie, que les requêtes d’EF Core ne savent pas lire)',
    'relation-skipped': 'Relation ignorée : {name} (entité sans clé)',
    keyless: 'Entité sans clé : {name} (vue ou table sans clé primaire, en lecture seule)',
  },
};
