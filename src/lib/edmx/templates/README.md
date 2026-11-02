# Entity Framework 6 T4 templates

Visual Studio "EF 6.x DbContext Generator" templates, taken as is from the
[dotnet/ef6tools](https://github.com/dotnet/ef6tools) repository (commit `bc631b9`,
`src/EFTools/EntityDesign/VisualStudio/InTheBoxItemTemplates/DBContext/EF6/`), under the MIT
license (`LICENSE.txt`, © .NET Foundation and Contributors).

Datanuki writes them next to a generated EDMX (`lib/edmx/templates.ts`), replacing
`$edmxInputFile$` with the name of the EDMX file, as Visual Studio does when it adds them to
the project: `Modele.tt` generates the classes for entities and complex types,
`Modele.Context.tt` the context (`DbContext`, sets, methods for imported functions and
procedures). They rely on `EF6.Utility.CS.ttinclude`, installed with the Visual Studio Entity
Framework tools.
