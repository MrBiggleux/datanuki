import { DOMParser } from '@xmldom/xmldom';
import { describe, expect, it } from 'vitest';
import type { ColumnInfo, Relation } from '../types';
import {
  designerDiagrams,
  edmxDiagram,
  edmxOptions,
  edmxRoutines,
  edmxSummary,
  edmxTables,
  generateEdmx,
  updateEdmx,
  type EdmRoutine,
  type EdmTable,
  type EdmxOptions,
} from './edmx';
import {
  conceptualType,
  isIdentity,
  plural,
  singular,
  storeType,
  storeTypeFor,
  withKeys,
} from './model';
import { t4Templates } from './templates';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});

const customers: EdmTable = {
  schema: 'dbo',
  name: 'Customers',
  kind: 'table',
  columns: [
    col('Id', 'int', { nullable: false, primaryKey: true }),
    col('Name', 'nvarchar(100)', { nullable: false }),
  ],
};
const orders: EdmTable = {
  schema: 'dbo',
  name: 'Orders',
  kind: 'table',
  columns: [
    col('Id', 'int', { nullable: false, primaryKey: true }),
    col('CustomerId', 'int', { nullable: false }),
    col('Total', 'decimal(12,2)'),
    col('Note', 'varchar(max)'),
  ],
};
const legacy: EdmTable = {
  schema: 'dbo',
  name: 'Legacy',
  kind: 'table',
  columns: [col('Code', 'char(3)', { nullable: false, primaryKey: true })],
};
const totals: EdmTable = {
  schema: 'dbo',
  name: 'CustomerTotals',
  kind: 'view',
  columns: [col('CustomerId', 'int', { nullable: false }), col('Revenue', 'money')],
};
const fk: Relation = {
  name: 'FK_Orders_Customers',
  schema: 'dbo',
  table: 'Orders',
  columns: ['CustomerId'],
  refSchema: 'dbo',
  refTable: 'Customers',
  refColumns: ['Id'],
};
const options: EdmxOptions = {
  namespace: 'VentesModel',
  container: 'VentesEntities',
  provider: 'sql-server',
  providerName: 'System.Data.SqlClient',
  providerManifestToken: '2012',
  pluralize: true,
};

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'text/xml');
const attr = (xml: string, tag: string, name: string, attribute: string) =>
  Array.from(parse(xml).getElementsByTagName(tag))
    .find((e) => e.getAttribute('Name') === name)
    ?.getAttribute(attribute);

describe('noms et types', () => {
  it('singulier et pluriel', () => {
    expect(singular('Categories')).toBe('Category');
    expect(singular('Boxes')).toBe('Box');
    expect(singular('Orders')).toBe('Order');
    expect(singular('Status')).toBe('Status');
    expect(plural('Category')).toBe('Categories');
    expect(plural('Box')).toBe('Boxes');
    expect(plural('Key')).toBe('Keys');
  });

  it('types de stockage et conceptuels', () => {
    expect(storeType('nvarchar(50)')).toEqual({ base: 'nvarchar', maxLength: '50' });
    expect(storeType('numeric(12,2)')).toEqual({ base: 'numeric', precision: 12, scale: 2 });
    expect(storeType('character varying(255)')).toEqual({
      base: 'character varying',
      maxLength: '255',
    });
    expect(conceptualType('sql-server', 'nvarchar(50)')).toEqual({
      type: 'String',
      maxLength: '50',
      unicode: true,
    });
    expect(conceptualType('sql-server', 'varchar(max)')).toEqual({
      type: 'String',
      maxLength: 'Max',
      unicode: false,
    });
    expect(conceptualType('postgres', 'timestamp with time zone').type).toBe('DateTimeOffset');
    expect(conceptualType('oracle', 'NUMBER(10,0)').type).toBe('Int64');
    expect(conceptualType('mysql', 'tinyint(1)').type).toBe('Boolean');
    expect(conceptualType('sql-server', 'timestamp').type).toBe('Binary');
  });
});

describe('génération', () => {
  const { xml, changes } = generateEdmx([customers, orders, totals], [fk], options);

  it('modèles de stockage, conceptuel et correspondances', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<edmx:Edmx Version="3.0"')).toBe(
      true,
    );
    const doc = parse(xml);
    expect(doc.getElementsByTagName('parsererror').length).toBe(0);
    // Entités au singulier, ensembles au pluriel ; vue avec clé déduite (colonnes non NULL).
    expect(xml).toContain('<EntityType Name="Customer">');
    expect(xml).toContain('<EntitySet Name="Customers" EntityType="Self.Customer" />');
    expect(xml).toContain(
      '<EntitySet Name="CustomerTotals" EntityType="Self.CustomerTotals" Schema="dbo" store:Type="Views" />',
    );
    expect(attr(xml, 'Property', 'Total', 'Precision')).toBe('12');
    expect(xml).toContain(
      '<NavigationProperty Name="Orders" Relationship="Self.FK_Orders_Customers" FromRole="Customer" ToRole="Order" />',
    );
    expect(xml).toContain(
      '<NavigationProperty Name="Customer" Relationship="Self.FK_Orders_Customers" FromRole="Order" ToRole="Customer" />',
    );
    expect(xml).toContain('<End Role="Customer" Type="Self.Customer" Multiplicity="1" />');
    expect(xml).toContain('<ScalarProperty Name="CustomerId" ColumnName="CustomerId" />');
    expect(changes.filter((c) => c.kind === 'entity-added')).toHaveLength(3);
  });

  it('options et tables relues', () => {
    expect(edmxTables(xml).map((t) => t.name)).toEqual(['Customers', 'Orders', 'CustomerTotals']);
    expect(edmxOptions(xml)).toMatchObject({
      namespace: 'VentesModel',
      container: 'VentesEntities',
      pluralize: true,
    });
  });
});

describe('résumé pour les aides IA', () => {
  it('entités, tables, clés, propriétés, navigations et associations', () => {
    const { xml } = generateEdmx([customers, orders, totals], [fk], options);
    const summary = edmxSummary(xml).split('\n');
    expect(summary[0]).toBe('Namespace VentesModel, container VentesEntities');
    expect(summary).toContain('Entity Customer (set Customers) maps dbo.Customers');
    expect(summary).toContain('  key: Id');
    expect(summary).toContain('  Name String(100) not null');
    expect(summary).toContain('  Total Decimal(12,2) null');
    expect(summary).toContain('  key: CustomerId');
    expect(summary).toContain('  navigation Orders → Order (*)');
    expect(summary).toContain('  navigation Customer → Customer (1)');
    expect(summary).toContain(
      'Entity CustomerTotal (set CustomerTotals) maps dbo.CustomerTotals (view)',
    );
    expect(summary).toContain(
      'Association FK_Orders_Customers: Customer (1) — Order (*), Order.CustomerId → Customer.Id',
    );
  });
});

describe('mise à jour', () => {
  const base = generateEdmx([customers, orders, legacy], [fk], options).xml;
  // Personnalisation du développeur : propriété renommée dans le modèle conceptuel.
  const customized = base
    .replace(
      '<Property Name="Name" Type="String" MaxLength="100"',
      '<Property Name="FullName" Type="String" MaxLength="100"',
    )
    .replace(
      '<ScalarProperty Name="Name" ColumnName="Name" />',
      '<ScalarProperty Name="FullName" ColumnName="Name" />',
    )
    .replace('<PropertyRef Name="Name" />', '<PropertyRef Name="FullName" />');

  const products: EdmTable = {
    schema: 'dbo',
    name: 'Products',
    kind: 'table',
    columns: [
      col('Id', 'int', { nullable: false, primaryKey: true }),
      col('Label', 'nvarchar(80)'),
    ],
  };
  const ordersNow: EdmTable = {
    ...orders,
    columns: [
      ...orders.columns
        .filter((c) => c.name !== 'Note')
        .map((c) => (c.name === 'Total' ? { ...c, dataType: 'decimal(14,2)' } : c)),
      col('ProductId', 'int'),
    ],
  };
  const customersNow: EdmTable = {
    ...customers,
    columns: [...customers.columns, col('Email', 'nvarchar(200)')],
  };
  const productFk: Relation = {
    name: 'FK_Orders_Products',
    schema: 'dbo',
    table: 'Orders',
    columns: ['ProductId'],
    refSchema: 'dbo',
    refTable: 'Products',
    refColumns: ['Id'],
  };
  const { xml, changes } = updateEdmx(
    customized,
    [customersNow, ordersNow, products],
    [fk, productFk],
    options,
  );

  it('garde les noms du développeur, reporte les changements de la base', () => {
    expect(parse(xml).getElementsByTagName('parsererror').length).toBe(0);
    expect(xml).not.toContain('xmlns=""');
    expect(xml).toContain('<ScalarProperty Name="FullName" ColumnName="Name" />');
    expect(xml).toContain('<Property Name="Email" Type="String" MaxLength="200" Unicode="true" />');
    expect(xml).not.toContain('Name="Note"');
    expect(xml).not.toContain('Name="Legacy"');
    expect(xml).not.toContain('VentesModel.Legacy');
    expect(xml).toContain('<EntityType Name="Product">');
    expect(xml).toContain(
      '<NavigationProperty Name="Orders" Relationship="Self.FK_Orders_Products" FromRole="Product" ToRole="Order" />',
    );
    expect(xml).toContain(
      '<NavigationProperty Name="Product" Relationship="Self.FK_Orders_Products" FromRole="Order" ToRole="Product" />',
    );
    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: 'entity-removed', name: 'Legacy' },
        { kind: 'property-added', name: 'Customer', detail: 'Email' },
        { kind: 'property-removed', name: 'Order', detail: 'Note' },
        { kind: 'property-changed', name: 'Order', detail: 'Total' },
        { kind: 'entity-added', name: 'Product' },
        { kind: 'association-added', name: 'FK_Orders_Products' },
      ]),
    );
    // Stockage : reflet exact de la base.
    expect(
      edmxTables(xml)
        .map((t) => t.name)
        .sort(),
    ).toEqual(['Customers', 'Orders', 'Products']);
  });

  it('indentation de Visual Studio pour les éléments ajoutés', () => {
    expect(xml).toMatch(/\n {10}<Property Name="Email"/);
    expect(xml).toMatch(/\n {16}<ScalarProperty Name="Email" ColumnName="Email" \/>/);
  });

  it('une deuxième mise à jour sans changement ne change rien', () => {
    const again = updateEdmx(xml, [customersNow, ordersNow, products], [fk, productFk], options);
    expect(again.changes).toEqual([]);
    expect(again.xml).toBe(xml);
  });
});

describe('modèles T4', () => {
  it('nommés d’après l’EDMX, qu’ils lisent', () => {
    const [types, context] = t4Templates('VentesModel.edmx');
    expect([types.name, context.name]).toEqual(['VentesModel.tt', 'VentesModel.Context.tt']);
    expect(types.text.startsWith('<#@ template language="C#"')).toBe(true);
    expect(context.text).toContain('const string inputFile = @"VentesModel.edmx";');
    expect(context.text).toContain('WriteFunctionImport');
    expect(types.text).not.toContain('$edmxInputFile$');
  });
});

describe('fonctions et procédures', () => {
  const report: EdmRoutine = {
    schema: 'dbo',
    name: 'usp_Monthly Report',
    kind: 'procedure',
    parameters: [{ name: '@Month', dataType: 'char(7)', mode: 'in' }],
    columns: [col('City', 'nvarchar(80)'), col('Orders', 'int', { nullable: false })],
  };
  const tvf: EdmRoutine = {
    schema: 'dbo',
    name: 'CustomerOrders',
    kind: 'function',
    parameters: [{ name: '@CustomerId', dataType: 'int', mode: 'in' }],
    columns: [col('Id', 'int', { nullable: false }), col('Total', 'decimal(12,2)')],
  };
  const scalar: EdmRoutine = {
    schema: 'dbo',
    name: 'fn_Level',
    kind: 'function',
    parameters: [{ name: '@Revenue', dataType: 'decimal(12,2)', mode: 'in' }],
    returns: 'varchar(10)',
    columns: [],
  };
  const archive: EdmRoutine = {
    schema: 'dbo',
    name: 'usp_Archive',
    kind: 'procedure',
    parameters: [{ name: '@Count', dataType: 'int', mode: 'in-out' }],
    columns: [],
  };

  it('imports, types complexes, correspondances ; fonctions scalaires en stockage', () => {
    const { xml, changes } = generateEdmx([customers], [], options, new Map(), [
      report,
      tvf,
      scalar,
      archive,
    ]);
    const doc = parse(xml);
    const imports = Array.from(doc.getElementsByTagName('FunctionImport'));
    expect(imports.map((i) => i.getAttribute('Name'))).toEqual([
      'usp_Monthly_Report',
      'CustomerOrders',
      'usp_Archive',
    ]);
    expect(imports[0].getAttribute('ReturnType')).toBe(
      'Collection(VentesModel.usp_Monthly_Report_Result)',
    );
    expect(imports[0].getAttribute('IsComposable')).toBeNull();
    expect(imports[1].getAttribute('IsComposable')).toBe('true');
    expect(imports[2].getAttribute('ReturnType')).toBeNull();
    // Paramètres sans « @ », types conceptuels, sens.
    const month = imports[0].getElementsByTagName('Parameter')[0];
    expect([month.getAttribute('Name'), month.getAttribute('Type')]).toEqual(['Month', 'String']);
    expect(imports[2].getElementsByTagName('Parameter')[0].getAttribute('Mode')).toBe('InOut');
    // Stockage : nom d'origine gardé, scalaire composable avec son type renvoyé.
    expect(attr(xml, 'Function', 'usp_Monthly_Report', 'StoreFunctionName')).toBe(
      'usp_Monthly Report',
    );
    expect(attr(xml, 'Function', 'fn_Level', 'ReturnType')).toBe('varchar');
    expect(attr(xml, 'Function', 'fn_Level', 'IsComposable')).toBe('true');
    expect(attr(xml, 'Function', 'usp_Archive', 'IsComposable')).toBe('false');
    expect(xml).toContain('<RowType>');
    expect(attr(xml, 'ComplexType', 'usp_Monthly_Report_Result', 'Name')).toBeDefined();
    expect(xml).toContain(
      '<FunctionImportMapping FunctionImportName="usp_Monthly_Report" FunctionName="VentesModel.Store.usp_Monthly_Report">',
    );
    expect(changes).toContainEqual({ kind: 'function-store-only', name: 'fn_Level' });
    expect(edmxRoutines(xml).map((r) => r.name)).toEqual([
      'usp_Monthly Report',
      'CustomerOrders',
      'fn_Level',
      'usp_Archive',
    ]);
  });

  it('mise à jour : retraits, colonnes et paramètres, noms de Visual Studio gardés', () => {
    const first = generateEdmx([customers], [], options, new Map(), [report, archive]).xml;
    // Renommé dans Visual Studio : l'import et une propriété du résultat.
    const edited = first
      .replace(/usp_Monthly_Report"/g, 'RapportMensuel"')
      .replace('<ScalarProperty Name="City"', '<ScalarProperty Name="Ville"')
      .replace('<Property Name="City"', '<Property Name="Ville"');
    const { xml, changes } = updateEdmx(edited, [customers], [], options, new Map(), [
      {
        ...report,
        parameters: [...report.parameters, { name: '@Top', dataType: 'int', mode: 'in' }],
        columns: [...report.columns, col('Revenue', 'money')],
      },
      tvf,
    ]);
    expect(changes).toEqual(
      expect.arrayContaining([
        { kind: 'function-removed', name: 'usp_Archive' },
        { kind: 'property-added', name: 'usp_Monthly_Report_Result', detail: 'Revenue' },
        { kind: 'function-changed', name: 'RapportMensuel' },
        { kind: 'function-added', name: 'CustomerOrders' },
      ]),
    );
    expect(xml).toContain('<ScalarProperty Name="Ville" ColumnName="City" />');
    expect(xml).not.toContain('usp_Archive');
    const imported = Array.from(parse(xml).getElementsByTagName('FunctionImport'));
    expect(imported.map((i) => i.getAttribute('Name'))).toEqual([
      'RapportMensuel',
      'CustomerOrders',
    ]);
    expect(imported[0].getElementsByTagName('Parameter')).toHaveLength(2);
    // Une seconde mise à jour ne change plus rien.
    const again = updateEdmx(xml, [customers], [], options, new Map(), [
      {
        ...report,
        parameters: [...report.parameters, { name: '@Top', dataType: 'int', mode: 'in' }],
        columns: [...report.columns, col('Revenue', 'money')],
      },
      tvf,
    ]);
    expect(again.changes).toEqual([]);
    expect(again.xml).toBe(xml);
  });

  it('fonctions illisibles dans la base : gardées telles quelles', () => {
    const first = generateEdmx([customers], [], options, new Map(), [report]).xml;
    const { xml, changes } = updateEdmx(first, [customers], [], options, new Map(), null);
    expect(changes).toEqual([]);
    expect(xml).toContain('<Function Name="usp_Monthly_Report"');
    expect(xml).toContain('FunctionImport Name="usp_Monthly_Report"');
  });
});

describe('types du manifeste du fournisseur (validés par Entity Framework 6)', () => {
  it('PostgreSQL : noms de Npgsql, facettes déclarées, inconnus en texte', () => {
    expect(storeTypeFor('postgres', 'integer')).toEqual({ base: 'int4' });
    expect(storeTypeFor('postgres', 'character varying(80)')).toEqual({
      base: 'varchar',
      maxLength: '80',
    });
    expect(storeTypeFor('postgres', 'timestamp(3) with time zone')).toEqual({
      base: 'timestamptz',
    });
    expect(storeTypeFor('postgres', 'numeric(12,2)')).toEqual({
      base: 'numeric',
      precision: 12,
      scale: 2,
    });
    expect(storeTypeFor('postgres', 'jsonb')).toEqual({ base: 'text' });
    expect(conceptualType('postgres', 'jsonb').type).toBe('String');
    expect(conceptualType('postgres', 'timestamp with time zone').type).toBe('DateTimeOffset');
  });

  it('SQL Server : « (max) » dans le nom du type, sysname', () => {
    expect(storeTypeFor('sql-server', 'nvarchar(max)')).toEqual({ base: 'nvarchar(max)' });
    expect(storeTypeFor('sql-server', 'sysname')).toEqual({ base: 'nvarchar', maxLength: '128' });
    expect(storeTypeFor('sql-server', 'nvarchar(50)')).toEqual({
      base: 'nvarchar',
      maxLength: '50',
    });
  });

  it('colonnes de la clé non NULL', () => {
    const view = withKeys({
      schema: 's',
      name: 'v',
      kind: 'view',
      columns: [col('a', 'int'), col('b', 'int')],
    });
    expect(view.columns.map((c) => c.nullable)).toEqual([false, false]);
  });
});

describe('diagramme depuis un EDMX', () => {
  it('tables, positions du concepteur (aller-retour) et relations', () => {
    const positions = new Map([
      ['dbo.Customers', { x: 40, y: 60 }],
      ['dbo.Orders', { x: 400, y: 60 }],
    ]);
    const { xml } = generateEdmx([customers, orders, totals], [fk], options, positions);
    const { tables, links, relations } = edmxDiagram(xml);
    expect(tables.map((t) => [t.name, t.kind, t.columns.length, t.position])).toEqual([
      ['Customers', 'table', 2, { x: 40, y: 60 }],
      ['Orders', 'table', 4, { x: 400, y: 60 }],
      ['CustomerTotals', 'view', 2, expect.any(Object)],
    ]);
    expect(links).toEqual([['dbo.Orders', 'dbo.Customers']]);
    // Colonnes et clés étrangères du modèle de stockage, affichées sans attendre la base.
    expect(tables[1].columns[0]).toMatchObject({ name: 'Id', primaryKey: true, nullable: false });
    expect(relations).toEqual([
      expect.objectContaining({
        table: 'Orders',
        columns: ['CustomerId'],
        refTable: 'Customers',
        refColumns: ['Id'],
      }),
    ]);
  });
});

describe('sous-diagrammes du concepteur', () => {
  const positions = new Map([
    ['dbo.Customers', { x: 40, y: 60 }],
    ['dbo.Orders', { x: 400, y: 60 }],
  ]);
  const { xml: base } = generateEdmx([customers, orders, totals], [fk], options, positions);
  const [main] = designerDiagrams(base);
  const orderType = [...main.shapes.keys()].find((t) => t.startsWith('Order'))!;
  // Deuxième diagramme (Visual Studio : « Ajouter un nouveau diagramme ») : les commandes.
  const second = `<Diagram DiagramId="b2" Name="Ventes"><EntityTypeShape EntityType="VentesModel.${orderType}" Width="1.5" PointX="3" PointY="1.5" /></Diagram>`;
  const twoDiagrams = base.replace('</Diagrams>', `${second}</Diagrams>`);
  // Visual Studio 2012+ : diagrammes rangés dans un fichier « .edmx.diagram ».
  const inner = /<Diagrams>([\s\S]*)<\/Diagrams>/.exec(twoDiagrams)![1];
  const split = twoDiagrams.replace(inner, '');
  const diagramFile = `<?xml version="1.0" encoding="utf-8"?>
<edmx:Edmx Version="3.0" xmlns:edmx="http://schemas.microsoft.com/ado/2009/11/edmx">
  <edmx:Designer xmlns="http://schemas.microsoft.com/ado/2009/11/edmx">
    <edmx:Diagrams>${inner}</edmx:Diagrams>
  </edmx:Designer>
</edmx:Edmx>
`;

  it('lus dans l’EDMX ou dans le fichier .edmx.diagram', () => {
    const names = (list: { name: string }[]) => list.map((d) => d.name);
    expect(names(designerDiagrams(twoDiagrams))).toEqual(['Diagram1', 'Ventes']);
    expect(names(designerDiagrams(split))).toEqual([]);
    expect(names(designerDiagrams(split, diagramFile))).toEqual(['Diagram1', 'Ventes']);
    expect(designerDiagrams(split, diagramFile)[1].shapes.get(orderType)).toEqual({
      x: Math.round(3 * (230 / 1.5)),
      y: Math.round(1.5 * (230 / 1.5)),
    });
  });

  it('diagramme d’un sous-diagramme : ses seules tables, à ses positions', () => {
    const { tables } = edmxDiagram(split, { diagramXml: diagramFile, diagram: 'Ventes' });
    expect(tables.map((t) => [t.name, t.position])).toEqual([['Orders', { x: 460, y: 230 }]]);
    // Sans sous-diagramme choisi : toutes les tables, positions du premier diagramme.
    expect(edmxDiagram(split, { diagramXml: diagramFile }).tables).toHaveLength(3);
  });

  it('mise à jour : sous-diagramme créé, reflet du diagramme de Datanuki', () => {
    const shown = new Map([
      ['dbo.Customers', { x: 0, y: 0 }],
      ['dbo.Orders', { x: 300, y: 0 }],
    ]);
    const { xml, diagramXml, changes } = updateEdmx(
      split,
      [customers, orders, totals],
      [fk],
      options,
      shown,
      [],
      new Set(),
      { diagramXml: diagramFile, target: 'Clients', mirror: true },
    );
    expect(changes).toContainEqual({ kind: 'diagram-created', name: 'Clients' });
    // L'EDMX garde ses diagrammes vides ; le fichier .edmx.diagram reçoit le nouveau.
    expect(designerDiagrams(xml)).toEqual([]);
    const diagrams = designerDiagrams(xml, diagramXml);
    expect(diagrams.map((d) => d.name)).toEqual(['Diagram1', 'Ventes', 'Clients']);
    expect(diagrams[2].shapes.size).toBe(2);
    expect(diagramXml).toMatch(/<AssociationConnector Association="VentesModel\.[^"]+" \/>/);
    // Les autres diagrammes ne bougent pas.
    expect(diagrams[1].shapes.size).toBe(1);

    // Sous-diagramme existant : une table retirée du diagramme de Datanuki quitte sa forme,
    // pas le modèle.
    const again = updateEdmx(
      xml,
      [customers, orders, totals],
      [fk],
      options,
      new Map([['dbo.Customers', { x: 0, y: 0 }]]),
      [],
      new Set(),
      { diagramXml, target: 'Clients', mirror: true },
    );
    const clients = designerDiagrams(again.xml, again.diagramXml)[2];
    expect(clients.shapes.size).toBe(1);
    expect(again.diagramXml).not.toMatch(
      /Name="Clients">[\s\S]*AssociationConnector[\s\S]*<\/Diagram>\s*<\/edmx:Diagrams>/,
    );
    expect(edmxDiagram(again.xml).tables).toHaveLength(3);
  });
});

describe('colonnes générées par la base', () => {
  it('signalées par le moteur (IDENTITY, AUTO_INCREMENT), sinon devinées', () => {
    // SQL Server, MySQL : rien dans la valeur par défaut, seul le moteur le sait.
    expect(isIdentity(col('Id', 'int', { autoIncrement: true }))).toBe(true);
    expect(isIdentity(col('Id', 'int'))).toBe(false);
    expect(isIdentity(col('id', 'integer', { default: "nextval('t_id_seq'::regclass)" }))).toBe(
      true,
    );
    const { xml } = generateEdmx(
      [
        {
          ...legacy,
          columns: [col('Id', 'int', { primaryKey: true, nullable: false, autoIncrement: true })],
        },
      ],
      [],
      options,
    );
    expect(xml).toContain('StoreGeneratedPattern="Identity"');
    expect(xml).toContain('annotation:StoreGeneratedPattern="Identity"');
  });
});
