// Types de Datanuki ↔ modèle neutre du schéma de `@bestiaire/ef` (kit du Bestiaire) : les
// bibliothèques Entity Framework et les diagrammes lisent `DbTable`, `DbColumn`, `DbRelation`,
// `DbRoutine`, `DbProvider`. Les types du moteur (`types.ts`, miroir du Rust) ont les mêmes
// formes : ils passent tels quels, et cette vérification le garantit à la compilation (un champ
// ajouté d'un seul côté fait échouer `npm run typecheck`).

import type { DiagramNode as KitDiagramNode } from '@bestiaire/diagram';
import type { DbColumn, DbProvider, DbRelation, DbRoutineParameter } from '@bestiaire/ef';
import type { ColumnInfo, DiagramNode, Provider, Relation, RoutineParameter } from './types';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Expect<T extends true> = T;

export type SchemaModelChecks = [
  Expect<Same<ColumnInfo, DbColumn>>,
  Expect<Same<Relation, DbRelation>>,
  Expect<Same<RoutineParameter, DbRoutineParameter>>,
  Expect<Same<Provider, DbProvider>>,
  Expect<Same<DiagramNode, KitDiagramNode>>,
];
