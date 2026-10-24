// Vérifie le code EF Core généré par Datanuki : le modèle se construit (EF Core le valide),
// le script de création s'écrit ; avec une chaîne de connexion, schema.sql est exécuté, chaque
// entité est lue avec ses navigations et chaque méthode des fonctions et procédures appelée.
//   dotnet run --project tools/efcore-check -p:Generated=/tmp/efcore/postgres -- postgres [connexion]
using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;

public static class Check
{
    public static async Task<int> Main(string[] args)
    {
        var provider = args.ElementAtOrDefault(0) ?? "sql-server";
        var connection = args.ElementAtOrDefault(1);
        var generated = args.ElementAtOrDefault(2);
        var contextType = typeof(Check).Assembly.GetTypes().Single(t => t.IsSubclassOf(typeof(DbContext)));
        var builder = (DbContextOptionsBuilder)Activator.CreateInstance(typeof(DbContextOptionsBuilder<>).MakeGenericType(contextType))!;
        if (provider == "postgres") builder.UseNpgsql(connection ?? "Host=localhost;Database=efcore_check");
        else if (provider == "mysql")
            builder.UseMySql(connection ?? "Server=localhost;Database=efcore_check", new MySqlServerVersion(new Version(8, 0, 36)));
        else builder.UseSqlServer(connection ?? "Server=localhost;Database=efcore_check;TrustServerCertificate=True");
        using var context = (DbContext)Activator.CreateInstance(contextType, builder.Options)!;

        // Modèle : construit et validé par EF Core au premier accès.
        foreach (var entity in context.Model.GetEntityTypes())
        {
            var key = entity.FindPrimaryKey();
            var target = entity.GetTableName() is { } table ? $"table {entity.GetSchema()}.{table}" : $"vue {entity.GetViewSchema()}.{entity.GetViewName()}";
            Console.WriteLine($"{entity.ClrType.Name} : {target}, clé {(key is null ? "aucune" : string.Join(", ", key.Properties.Select(p => p.Name)))}, navigations {string.Join(", ", entity.GetNavigations().Select(n => n.Name))}");
        }
        var script = context.Database.GenerateCreateScript();
        Console.WriteLine($"Script de création : {script.Split('\n').Length} lignes");
        if (connection is null) return 0;

        // Base réelle : schéma d'exemple, lecture de chaque entité avec ses navigations.
        if (generated is not null && File.Exists(Path.Combine(generated, "schema.sql")))
        {
            // Par ADO.NET : ExecuteSqlRaw lirait les accolades du JSON comme des paramètres.
            var db = context.Database.GetDbConnection();
            await db.OpenAsync();
            await using var command = db.CreateCommand();
            command.CommandText = File.ReadAllText(Path.Combine(generated, "schema.sql"));
            await command.ExecuteNonQueryAsync();
            await db.CloseAsync();
        }
        var set = typeof(DbContext).GetMethod(nameof(DbContext.Set), Type.EmptyTypes)!;
        var include = typeof(EntityFrameworkQueryableExtensions).GetMethods()
            .Single(m => m.Name == "Include" && m.GetParameters()[1].ParameterType == typeof(string));
        foreach (var entity in context.Model.GetEntityTypes())
        {
            var query = (IQueryable)set.MakeGenericMethod(entity.ClrType).Invoke(context, null)!;
            foreach (var navigation in entity.GetNavigations())
                query = (IQueryable)include.MakeGenericMethod(entity.ClrType).Invoke(null, new object[] { query, navigation.Name })!;
            var rows = query.Cast<object>().ToList();
            Console.WriteLine($"{entity.ClrType.Name} : {rows.Count} ligne(s)");
        }

        // Fonctions et procédures : chaque méthode publique déclarée par le contexte généré.
        foreach (var method in contextType.GetMethods(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
        {
            if (method.IsSpecialName) continue;
            var values = method.GetParameters().Select(p => Sample(p.ParameterType)).ToArray();
            var result = method.Invoke(context, values);
            if (result is Task task)
            {
                await task;
                result = task.GetType().GetProperty("Result")?.GetValue(task);
            }
            var shown = result switch
            {
                IQueryable q => $"{q.Cast<object>().ToList().Count} ligne(s)",
                IList list => $"{list.Count} ligne(s)",
                _ => $"{result ?? "NULL"}",
            };
            Console.WriteLine($"{method.Name} : {shown}");
        }
        return 0;
    }

    /// Valeur d'exemple d'un paramètre.
    static object? Sample(Type type)
    {
        var t = Nullable.GetUnderlyingType(type) ?? type;
        if (t == typeof(CancellationToken)) return CancellationToken.None;
        if (t == typeof(string)) return "%";
        if (t == typeof(int)) return 21;
        if (t == typeof(long)) return 21L;
        if (t == typeof(decimal)) return 500m;
        if (t == typeof(DateOnly)) return DateOnly.FromDateTime(DateTime.Today);
        return null;
    }
}
