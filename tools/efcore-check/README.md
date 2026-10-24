# efcore-check

Compile et exécute le code EF Core généré par Datanuki (EF Core 8, .NET 8) : le code doit
compiler sans avertissement de nullabilité, le modèle se construire (EF Core le valide) et,
sur une vraie base, chaque entité se lire avec ses navigations et chaque méthode des fonctions
et procédures s'exécuter.

```sh
# Exemples écrits par les tests (SQL Server, PostgreSQL avec son schema.sql) :
DATANUKI_EFCORE_SAMPLES=/tmp/efcore npx vitest run src/lib/efcore

# Modèle seulement (sans base) :
dotnet run --project tools/efcore-check -p:Generated=/tmp/efcore/sqlserver -- sql-server

# Sur PostgreSQL : schema.sql exécuté, lectures et appels des fonctions :
dotnet run --project tools/efcore-check -p:Generated=/tmp/efcore/postgres -- \
  postgres "Host=localhost;Database=postgres;Username=postgres;Password=…" /tmp/efcore/postgres
```
