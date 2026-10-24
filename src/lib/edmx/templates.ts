// Modèles T4 qui génèrent le code C# d'un EDMX (classes et contexte), écrits à côté de lui.

import contextTemplate from './templates/CSharpDbContext.Context.tt?raw';
import typesTemplate from './templates/CSharpDbContext.Types.tt?raw';

/**
 * `Modele.tt` (entités, types complexes) et `Modele.Context.tt` (DbContext, fonctions
 * importées) pour `Modele.edmx` : modèles de Visual Studio, nom de l'EDMX renseigné.
 */
export function t4Templates(edmxFileName: string): { name: string; text: string }[] {
  const base = edmxFileName.replace(/\.edmx$/i, '');
  // Le BOM est remis à l'écriture (UTF-8 avec BOM, comme Visual Studio).
  const fill = (template: string) =>
    template.replace(/^\uFEFF/, '').replaceAll('$edmxInputFile$', () => edmxFileName);
  return [
    { name: `${base}.tt`, text: fill(typesTemplate) },
    { name: `${base}.Context.tt`, text: fill(contextTemplate) },
  ];
}
