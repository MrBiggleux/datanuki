// Vérifie des EDMX avec Entity Framework 6 : modèles conceptuel, de stockage, correspondances,
// puis génération des vues (validation complète des correspondances, comme à la compilation).
// Code de sortie 1 s'il y a des erreurs. `--types <Npgsql|SqlServer> <jeton>` : types du
// manifeste d'un fournisseur.
using System.Data.Common;
using System.Data.Entity;
using System.Data.Entity.Core.Common;
using System.Data.Entity.Core.Mapping;
using System.Data.Entity.Core.Metadata.Edm;
using System.Data.Entity.Infrastructure.DependencyResolution;
using System.Data.Entity.SqlServer;
using System.Xml.Linq;
using Npgsql;

// Fournisseurs ADO.NET et services Entity Framework, déclarés sans fichier de configuration.
#pragma warning disable CS0618 // System.Data.SqlClient : le nom invariant des EDMX d'EF 6.
DbProviderFactories.RegisterFactory("System.Data.SqlClient", System.Data.SqlClient.SqlClientFactory.Instance);
#pragma warning restore CS0618
DbProviderFactories.RegisterFactory("Npgsql", NpgsqlFactory.Instance);
DbConfiguration.Loaded += (_, e) =>
{
    e.AddDependencyResolver(new SingletonDependencyResolver<DbProviderServices>(SqlProviderServices.Instance, "System.Data.SqlClient"), true);
    e.AddDependencyResolver(new SingletonDependencyResolver<DbProviderServices>(NpgsqlServices.Instance, "Npgsql"), true);
};

if (args is ["--types", var provider, var token])
{
    DbProviderServices services = provider == "Npgsql" ? NpgsqlServices.Instance : SqlProviderServices.Instance;
    Console.WriteLine(string.Join(" ", services.GetProviderManifest(token).GetStoreTypes().Select(t => t.Name)));
    return 0;
}

XNamespace edmx = "http://schemas.microsoft.com/ado/2009/11/edmx";
var failed = false;
foreach (var path in args)
{
    var doc = XDocument.Load(path);
    XElement Part(string name) => doc.Descendants(edmx + name).Elements().First();

    var edm = EdmItemCollection.Create(new[] { Part("ConceptualModels").CreateReader() }, null, out var conceptualErrors);
    var store = StoreItemCollection.Create(new[] { Part("StorageModels").CreateReader() }, null, null, out var storeErrors);
    var errors = conceptualErrors.Concat(storeErrors).ToList();
    if (edm != null && store != null)
    {
        var mapping = StorageMappingItemCollection.Create(edm, store, new[] { Part("Mappings").CreateReader() }, null, out var mappingErrors);
        errors.AddRange(mappingErrors);
        if (mapping != null)
        {
            var viewErrors = new List<EdmSchemaError>();
            mapping.GenerateViews(viewErrors);
            errors.AddRange(viewErrors);
        }
    }

    var serious = errors.Count(e => e.Severity == EdmSchemaErrorSeverity.Error);
    Console.WriteLine($"{Path.GetFileName(path)} : {serious} erreur(s), {errors.Count - serious} avertissement(s)");
    foreach (var e in errors) Console.WriteLine($"  {e.Severity} {e.ErrorCode} : {e.Message}");
    failed |= serious > 0;
}
return failed ? 1 : 0;
