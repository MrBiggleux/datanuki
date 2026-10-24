// Écriture des parties d'un EDMX (Entity Framework 6, EDMX v3) : modèle de stockage (SSDL),
// modèle conceptuel (CSDL), correspondances (MSL) et formes du concepteur de Visual Studio,
// avec l'indentation de Visual Studio (deux espaces).

import { NODE_WIDTH } from '../diagram/layout';
import type { ColumnInfo, ParameterMode, Provider } from '../types';
import {
  conceptualType,
  isIdentity,
  isScalar,
  storeTypeFor,
  type Association,
  type EdmxOptions,
  type Entity,
  type Routine,
} from './model';

export const NS = {
  edmx: 'http://schemas.microsoft.com/ado/2009/11/edmx',
  ssdl: 'http://schemas.microsoft.com/ado/2009/11/edm/ssdl',
  csdl: 'http://schemas.microsoft.com/ado/2009/11/edm',
  msl: 'http://schemas.microsoft.com/ado/2009/11/mapping/cs',
  store: 'http://schemas.microsoft.com/ado/2007/12/edm/EntityStoreSchemaGenerator',
  annotation: 'http://schemas.microsoft.com/ado/2009/02/edm/annotation',
  custom: 'http://schemas.microsoft.com/ado/2013/11/edm/customannotation',
};

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Attrs = Record<string, string | number | boolean | undefined>;

/** Élément XML indenté (`children` : lignes déjà indentées). */
export function element(
  depth: number,
  name: string,
  attrs: Attrs,
  children: string[] = [],
): string {
  const pad = '  '.repeat(depth);
  const attributes = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${escape(String(v))}"`)
    .join('');
  return children.length
    ? `${pad}<${name}${attributes}>\n${children.join('\n')}\n${pad}</${name}>`
    : `${pad}<${name}${attributes} />`;
}

const keyElement = (depth: number, names: string[]) =>
  element(
    depth,
    'Key',
    {},
    names.map((n) => element(depth + 1, 'PropertyRef', { Name: n })),
  );

/* ── Stockage (SSDL) ─────────────────────────────────────────────────────── */

export const storeNamespace = (options: EdmxOptions) => `${options.namespace}.Store`;
export const storeContainer = (options: EdmxOptions) => `${options.namespace}StoreContainer`;

/** Schéma SSDL complet : reflet exact de la base (régénéré à chaque mise à jour). */
export function ssdlSchema(
  depth: number,
  options: EdmxOptions,
  entities: Entity[],
  associations: Association[],
  names: { namespace: string; container: string },
  routines: Routine[] = [],
): string {
  const types = entities.map((e) =>
    element(depth + 1, 'EntityType', { Name: e.storeType }, [
      keyElement(depth + 2, e.keys),
      ...e.table.columns.map((c) => {
        const type = storeTypeFor(options.provider, c.dataType);
        return element(depth + 2, 'Property', {
          Name: c.name,
          Type: type.base,
          MaxLength: type.maxLength,
          Precision: type.precision,
          Scale: type.scale,
          StoreGeneratedPattern: isIdentity(c) ? 'Identity' : undefined,
          Nullable: c.nullable ? undefined : 'false',
        });
      }),
    ]),
  );
  const assocs = associations.map((a) =>
    element(depth + 1, 'Association', { Name: a.name }, [
      element(depth + 2, 'End', {
        Role: storeRole(a, 'principal'),
        Type: `Self.${a.principal.storeType}`,
        Multiplicity: a.principalMultiplicity,
      }),
      element(depth + 2, 'End', {
        Role: storeRole(a, 'dependent'),
        Type: `Self.${a.dependent.storeType}`,
        Multiplicity: a.dependentMultiplicity,
      }),
      element(depth + 2, 'ReferentialConstraint', {}, [
        element(
          depth + 3,
          'Principal',
          { Role: storeRole(a, 'principal') },
          a.relation.refColumns.map((c) => element(depth + 4, 'PropertyRef', { Name: c })),
        ),
        element(
          depth + 3,
          'Dependent',
          { Role: storeRole(a, 'dependent') },
          a.relation.columns.map((c) => element(depth + 4, 'PropertyRef', { Name: c })),
        ),
      ]),
    ]),
  );
  const container = element(depth + 1, 'EntityContainer', { Name: names.container }, [
    ...entities.map((e) =>
      element(depth + 2, 'EntitySet', {
        Name: e.storeSet,
        EntityType: `Self.${e.storeType}`,
        Schema: e.table.schema,
        Table: e.storeSet !== e.table.name ? e.table.name : undefined,
        'store:Type': e.table.kind === 'view' ? 'Views' : 'Tables',
      }),
    ),
    ...associations.map((a) =>
      element(depth + 2, 'AssociationSet', { Name: a.name, Association: `Self.${a.name}` }, [
        element(depth + 3, 'End', {
          Role: storeRole(a, 'principal'),
          EntitySet: a.principal.storeSet,
        }),
        element(depth + 3, 'End', {
          Role: storeRole(a, 'dependent'),
          EntitySet: a.dependent.storeSet,
        }),
      ]),
    ),
  ]);
  return element(
    depth,
    'Schema',
    {
      Namespace: names.namespace,
      Provider: options.providerName,
      ProviderManifestToken: options.providerManifestToken,
      Alias: 'Self',
      'xmlns:store': NS.store,
      'xmlns:customannotation': NS.custom,
      xmlns: NS.ssdl,
    },
    [
      ...types,
      ...assocs,
      ...routines.map((r) => ssdlFunction(depth + 1, options.provider, r)),
      container,
    ],
  );
}

const MODES: Record<ParameterMode, string> = {
  in: 'In',
  out: 'Out',
  'in-out': 'InOut',
  return: 'Out',
};

/** Type du stockage avec ses facettes (« nvarchar », MaxLength 50). */
const storeFacets = (provider: Provider, dataType: string) => {
  const type = storeTypeFor(provider, dataType);
  return {
    Type: type.base,
    MaxLength: type.maxLength,
    Precision: type.precision,
    Scale: type.scale,
  };
};

/** Fonction ou procédure du modèle de stockage, avec ses paramètres. */
export function ssdlFunction(depth: number, provider: Provider, r: Routine): string {
  const { routine } = r;
  const scalar = isScalar(routine);
  return element(
    depth,
    'Function',
    {
      Name: r.storeName,
      ReturnType: scalar ? storeTypeFor(provider, routine.returns!).base : undefined,
      Aggregate: 'false',
      BuiltIn: 'false',
      NiladicFunction: 'false',
      IsComposable: String(r.storeComposable),
      ParameterTypeSemantics: 'AllowImplicitConversion',
      Schema: routine.schema,
      StoreFunctionName: r.storeName !== routine.name ? routine.name : undefined,
    },
    [
      ...routine.parameters.map((p, i) =>
        element(depth + 1, 'Parameter', {
          Name: r.parameterNames[i],
          ...storeFacets(provider, p.dataType),
          Mode: MODES[p.mode],
        }),
      ),
      // Fonction table composable : lignes décrites dans le stockage.
      ...(r.importComposable && routine.columns.length
        ? [
            element(depth + 1, 'ReturnType', {}, [
              element(depth + 2, 'CollectionType', {}, [
                element(
                  depth + 3,
                  'RowType',
                  {},
                  routine.columns.map((c) =>
                    element(depth + 4, 'Property', {
                      Name: c.name,
                      ...storeFacets(provider, c.dataType),
                      Nullable: c.nullable ? undefined : 'false',
                    }),
                  ),
                ),
              ]),
            ]),
          ]
        : []),
    ],
  );
}

const storeRole = (a: Association, side: 'principal' | 'dependent') =>
  side === 'principal'
    ? a.principal.storeType
    : a.principal === a.dependent
      ? `${a.dependent.storeType}1`
      : a.dependent.storeType;

/* ── Conceptuel (CSDL) ───────────────────────────────────────────────────── */

export function csdlProperty(
  depth: number,
  options: EdmxOptions,
  entity: Entity,
  column: string,
): string {
  const c = entity.table.columns.find((x) => x.name === column)!;
  return element(depth, 'Property', csdlPropertyAttrs(options, entity.properties.get(column)!, c));
}

export function csdlPropertyAttrs(
  options: EdmxOptions,
  name: string,
  c: {
    dataType: string;
    nullable: boolean;
    default?: string | null;
    name: string;
    primaryKey: boolean;
  },
): Attrs {
  const type = conceptualType(options.provider, c.dataType);
  return {
    Name: name,
    Type: type.type,
    MaxLength: type.maxLength,
    FixedLength: type.fixedLength === undefined ? undefined : String(type.fixedLength),
    Unicode: type.unicode === undefined ? undefined : String(type.unicode),
    Precision: type.precision,
    Scale: type.scale,
    Nullable: c.nullable ? undefined : 'false',
    'annotation:StoreGeneratedPattern': isIdentity(c) ? 'Identity' : undefined,
  };
}

export function csdlEntityType(
  depth: number,
  options: EdmxOptions,
  entity: Entity,
  navigations: string[],
): string {
  return element(depth, 'EntityType', { Name: entity.type }, [
    keyElement(
      depth + 1,
      entity.keys.map((k) => entity.properties.get(k)!),
    ),
    ...entity.table.columns.map((c) => csdlProperty(depth + 1, options, entity, c.name)),
    ...navigations,
  ]);
}

/** Propriétés de navigation d'une entité pour les associations données. */
export function navigationsOf(
  depth: number,
  entity: Entity,
  associations: Association[],
): string[] {
  const out: string[] = [];
  for (const a of associations) {
    if (a.principal === entity)
      out.push(
        element(depth, 'NavigationProperty', {
          Name: a.principalNavigation,
          Relationship: `Self.${a.name}`,
          FromRole: a.principalRole,
          ToRole: a.dependentRole,
        }),
      );
    if (a.dependent === entity)
      out.push(
        element(depth, 'NavigationProperty', {
          Name: a.dependentNavigation,
          Relationship: `Self.${a.name}`,
          FromRole: a.dependentRole,
          ToRole: a.principalRole,
        }),
      );
  }
  return out;
}

export function csdlAssociation(depth: number, a: Association): string {
  return element(depth, 'Association', { Name: a.name }, [
    element(depth + 1, 'End', {
      Role: a.principalRole,
      Type: `Self.${a.principal.type}`,
      Multiplicity: a.principalMultiplicity,
    }),
    element(depth + 1, 'End', {
      Role: a.dependentRole,
      Type: `Self.${a.dependent.type}`,
      Multiplicity: a.dependentMultiplicity,
    }),
    element(depth + 1, 'ReferentialConstraint', {}, [
      element(
        depth + 2,
        'Principal',
        { Role: a.principalRole },
        a.relation.refColumns.map((c) =>
          element(depth + 3, 'PropertyRef', { Name: a.principal.properties.get(c) ?? c }),
        ),
      ),
      element(
        depth + 2,
        'Dependent',
        { Role: a.dependentRole },
        a.relation.columns.map((c) =>
          element(depth + 3, 'PropertyRef', { Name: a.dependent.properties.get(c) ?? c }),
        ),
      ),
    ]),
  ]);
}

export const csdlEntitySet = (depth: number, e: Entity) =>
  element(depth, 'EntitySet', { Name: e.set, EntityType: `Self.${e.type}` });

export const csdlAssociationSet = (depth: number, a: Association) =>
  element(depth, 'AssociationSet', { Name: a.name, Association: `Self.${a.name}` }, [
    element(depth + 1, 'End', { Role: a.principalRole, EntitySet: a.principal.set }),
    element(depth + 1, 'End', { Role: a.dependentRole, EntitySet: a.dependent.set }),
  ]);

/** Paramètre d'un import de fonction (type conceptuel). */
export function csdlParameter(
  depth: number,
  options: EdmxOptions,
  name: string,
  p: { dataType: string; mode: ParameterMode },
): string {
  const type = conceptualType(options.provider, p.dataType);
  return element(depth, 'Parameter', {
    Name: name,
    Mode: MODES[p.mode],
    Type: type.type,
    MaxLength: type.maxLength,
    Precision: type.precision,
    Scale: type.scale,
  });
}

export function csdlFunctionImport(depth: number, options: EdmxOptions, r: Routine): string {
  return element(
    depth,
    'FunctionImport',
    {
      Name: r.importName,
      IsComposable: r.importComposable ? 'true' : undefined,
      ReturnType: r.resultType ? `Collection(${options.namespace}.${r.resultType})` : undefined,
    },
    r.routine.parameters.map((p, i) => csdlParameter(depth + 1, options, r.parameterNames[i], p)),
  );
}

/** Propriété d'un type complexe (colonne renvoyée par une fonction ou une procédure). */
export const complexPropertyAttrs = (options: EdmxOptions, name: string, c: ColumnInfo): Attrs => {
  const attrs = csdlPropertyAttrs(options, name, c);
  return { ...attrs, Nullable: c.nullable ? 'true' : 'false' };
};

export const csdlComplexType = (depth: number, options: EdmxOptions, r: Routine) =>
  element(
    depth,
    'ComplexType',
    { Name: r.resultType },
    r.routine.columns.map((c) =>
      element(
        depth + 1,
        'Property',
        complexPropertyAttrs(options, r.resultProperties.get(c.name)!, c),
      ),
    ),
  );

/* ── Correspondances (MSL) et concepteur ─────────────────────────────────── */

export function functionImportMapping(
  depth: number,
  options: EdmxOptions,
  storeNamespaceName: string,
  r: Routine,
): string {
  return element(
    depth,
    'FunctionImportMapping',
    { FunctionImportName: r.importName, FunctionName: `${storeNamespaceName}.${r.storeName}` },
    r.resultType
      ? [
          element(depth + 1, 'ResultMapping', {}, [
            element(
              depth + 2,
              'ComplexTypeMapping',
              { TypeName: `${options.namespace}.${r.resultType}` },
              r.routine.columns.map((c) =>
                scalarProperty(depth + 3, r.resultProperties.get(c.name)!, c.name),
              ),
            ),
          ]),
        ]
      : [],
  );
}

export const scalarProperty = (depth: number, property: string, column: string) =>
  element(depth, 'ScalarProperty', { Name: property, ColumnName: column });

export function entitySetMapping(depth: number, options: EdmxOptions, e: Entity): string {
  return element(depth, 'EntitySetMapping', { Name: e.set }, [
    element(depth + 1, 'EntityTypeMapping', { TypeName: `${options.namespace}.${e.type}` }, [
      element(
        depth + 2,
        'MappingFragment',
        { StoreEntitySet: e.storeSet },
        e.table.columns.map((c) => scalarProperty(depth + 3, e.properties.get(c.name)!, c.name)),
      ),
    ]),
  ]);
}

/**
 * Pixels du diagramme de Datanuki par pouce du concepteur de Visual Studio : une table y est
 * large de 1,5 pouce, ici de NODE_WIDTH pixels. La même échelle sert à l'aller et au retour.
 */
export const DESIGNER_SCALE = NODE_WIDTH / 1.5;

/** Forme d'une entité sur le diagramme du concepteur (positions en pouces). */
export const entityShape = (
  depth: number,
  namespace: string,
  e: Entity,
  index: number,
  position?: { x: number; y: number },
) =>
  element(depth, 'EntityTypeShape', {
    EntityType: `${namespace}.${e.type}`,
    Width: '1.5',
    PointX: (position ? position.x / DESIGNER_SCALE : 0.75 + (index % 5) * 2.5).toFixed(3),
    PointY: (position ? position.y / DESIGNER_SCALE : 0.75 + Math.floor(index / 5) * 3).toFixed(3),
  });

/* ── EDMX complet ────────────────────────────────────────────────────────── */

export function edmxDocument(
  options: EdmxOptions,
  entities: Entity[],
  assocs: Association[],
  positions: Map<string, { x: number; y: number }>,
  routines: Routine[] = [],
  /** Nom du diagramme du concepteur (celui du diagramme de Datanuki, s'il y en a un). */
  diagramName = 'Diagram1',
): string {
  const imported = routines.filter((r) => r.importName);
  const ns = options.namespace;
  const conceptual = element(
    3,
    'Schema',
    {
      Namespace: ns,
      Alias: 'Self',
      'annotation:UseStrongSpatialTypes': 'false',
      'xmlns:annotation': NS.annotation,
      'xmlns:customannotation': NS.custom,
      xmlns: NS.csdl,
    },
    [
      ...entities.map((e) => csdlEntityType(4, options, e, navigationsOf(5, e, assocs))),
      ...assocs.map((a) => csdlAssociation(4, a)),
      ...imported.filter((r) => r.resultType).map((r) => csdlComplexType(4, options, r)),
      element(
        4,
        'EntityContainer',
        { Name: options.container, 'annotation:LazyLoadingEnabled': 'true' },
        [
          ...entities.map((e) => csdlEntitySet(5, e)),
          ...assocs.map((a) => csdlAssociationSet(5, a)),
          ...imported.map((r) => csdlFunctionImport(5, options, r)),
        ],
      ),
    ],
  );
  const mappings = element(3, 'Mapping', { Space: 'C-S', xmlns: NS.msl }, [
    element(
      4,
      'EntityContainerMapping',
      { StorageEntityContainer: storeContainer(options), CdmEntityContainer: options.container },
      [
        ...entities.map((e) => entitySetMapping(5, options, e)),
        ...imported.map((r) => functionImportMapping(5, options, storeNamespace(options), r)),
      ],
    ),
  ]);
  const property = (depth: number, name: string, value: string) =>
    element(depth, 'DesignerProperty', { Name: name, Value: value });
  const designer = element(1, 'edmx:Designer', { xmlns: NS.edmx }, [
    element(2, 'Connection', {}, [
      element(3, 'DesignerInfoPropertySet', {}, [
        property(4, 'MetadataArtifactProcessing', 'EmbedInOutputAssembly'),
      ]),
    ]),
    element(2, 'Options', {}, [
      element(3, 'DesignerInfoPropertySet', {}, [
        property(4, 'ValidateOnBuild', 'true'),
        property(4, 'EnablePluralization', String(options.pluralize)),
        property(4, 'IncludeForeignKeysInModel', 'true'),
        property(4, 'UseLegacyProvider', 'false'),
        property(4, 'CodeGenerationStrategy', 'None'),
      ]),
    ]),
    element(2, 'Diagrams', {}, [
      element(3, 'Diagram', { DiagramId: 'datanuki', Name: diagramName }, [
        ...entities.map((e, i) => entityShape(4, ns, e, i, positions.get(e.key))),
        ...assocs.map((a) =>
          element(4, 'AssociationConnector', { Association: `${ns}.${a.name}` }),
        ),
      ]),
    ]),
  ]);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    element(0, 'edmx:Edmx', { Version: '3.0', 'xmlns:edmx': NS.edmx }, [
      element(1, 'edmx:Runtime', {}, [
        '    <!-- SSDL content -->',
        element(2, 'edmx:StorageModels', {}, [
          ssdlSchema(
            3,
            options,
            entities,
            assocs,
            { namespace: storeNamespace(options), container: storeContainer(options) },
            routines,
          ),
        ]),
        '    <!-- CSDL content -->',
        element(2, 'edmx:ConceptualModels', {}, [conceptual]),
        '    <!-- C-S mapping content -->',
        element(2, 'edmx:Mappings', {}, [mappings]),
      ]),
      designer,
    ]),
    '',
  ].join('\n');
}
