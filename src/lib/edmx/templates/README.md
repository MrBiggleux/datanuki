# Modèles T4 d'Entity Framework 6

Modèles « EF 6.x DbContext Generator » de Visual Studio, repris tels quels du dépôt
[dotnet/ef6tools](https://github.com/dotnet/ef6tools) (commit `bc631b9`,
`src/EFTools/EntityDesign/VisualStudio/InTheBoxItemTemplates/DBContext/EF6/`), sous licence MIT
(`LICENSE.txt`, © .NET Foundation and Contributors).

Datanuki les écrit à côté d'un EDMX généré (`lib/edmx/templates.ts`), en remplaçant
`$edmxInputFile$` par le nom du fichier EDMX, comme Visual Studio quand il les ajoute au projet :
`Modele.tt` génère les classes des entités et des types complexes, `Modele.Context.tt` le
contexte (`DbContext`, ensembles, méthodes des fonctions et procédures importées). Ils
s'appuient sur `EF6.Utility.CS.ttinclude`, installé avec les outils Entity Framework de Visual
Studio.
