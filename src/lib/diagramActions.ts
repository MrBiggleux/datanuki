// Diagrammes : création (vide, toutes les tables et vues d'un schéma disposées
// automatiquement, ou celles d'un modèle Entity Framework), ouverture dans une feuille de
// l'onglet de la connexion, renommage, suppression ; suppression en base d'une relation ou
// d'une table depuis un diagramme.

import { t } from '../i18n';
import { backend } from './backend';
import { dropForeignKey, dropTables } from './ddl/drop';
import { creationScript, type ScriptTable, type ScriptView } from './ddl/script';
import { refreshSchema, runScript } from './ddlActions';
import { autoLayout, nodeHeight, shownHeight } from './diagram/layout';
import { setDiagramPreview } from './diagramPreview';
import { designerDiagrams, edmxDiagram } from './edmx/edmx';
import { PROVIDER_DIALECTS } from './sql/dialect';
import type { Diagram, DiagramNode, Provider, Relation } from './types';
import { showInSheet } from './worksheetActions';
import { useDiagramHistory } from '../store/diagramHistory';
import { useDiagrams } from '../store/diagrams';
import { sessionOf, useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { askChoice, askText, confirm } from '../store/ui';

/** Tables et vues d'un schéma, placées par la disposition automatique. */
export async function schemaNodes(tabId: string, schema: string): Promise<DiagramNode[]> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return [];
  const [tables, relations] = await Promise.all([
    backend.completion(info.sessionId, schema),
    backend.relations(info.sessionId, schema).catch(() => []),
  ]);
  const positions = autoLayout(
    tables.map((table) => ({ id: table.table, height: nodeHeight(table.columns.length) })),
    relations.map((r) => [r.table, r.refTable] as [string, string]),
  );
  return tables.map((table) => ({
    schema,
    name: table.table,
    kind: table.kind === 'view' ? 'view' : 'table',
    ...(positions[table.table] ?? { x: 0, y: 0 }),
  }));
}

/** Nouveau diagramme ; avec `schema`, toutes ses tables et vues. */
export async function newDiagram(tabId: string, schema?: string) {
  const connectionId = tabById(tabId)?.connectionId;
  if (!connectionId) return;
  const name = await askText({
    title: t('diagram.new'),
    label: t('diagram.name'),
    value: schema ?? t('diagram.defaultName'),
    confirm: t('common.create'),
  });
  if (!name?.trim()) return;
  try {
    const nodes = schema ? await schemaNodes(tabId, schema) : [];
    const diagram = await useDiagrams.getState().save({
      id: '',
      connectionId,
      name: name.trim(),
      nodes,
      edmx: null,
      createdAt: 0,
      updatedAt: 0,
    });
    openDiagram(diagram);
  } catch (error) {
    notify.error(t('diagram.new'), error);
  }
}

/**
 * Fichier `.edmx.diagram` d'un EDMX (Visual Studio 2012 et suivants y rangent les diagrammes
 * du concepteur) ; `undefined` s'il n'y en a pas ou si les fichiers ne se lisent pas par leur
 * chemin (démonstration).
 */
export async function readDiagramFile(edmxPath: string): Promise<string | undefined> {
  if (!backend.filesByPath || !edmxPath) return undefined;
  try {
    return (await backend.readSqlFile(`${edmxPath}.diagram`)).text;
  } catch {
    return undefined;
  }
}

/** Valeur du choix « tous les diagrammes du concepteur ». */
const ALL_DIAGRAMS = '\u0001';

/**
 * Diagramme d'un EDMX existant : ses tables et vues, aux positions du concepteur de Visual
 * Studio (sinon disposées automatiquement), l'EDMX attaché au diagramme. On y ajoute ensuite
 * des tables (glissées depuis l'arborescence) avant de mettre l'EDMX à jour. EDMX à plusieurs
 * diagrammes du concepteur (sous-diagrammes) : l'un d'eux, ou un diagramme par sous-diagramme.
 */
export async function diagramFromEdmx(tabId: string) {
  const connectionId = tabById(tabId)?.connectionId;
  if (!connectionId) return;
  try {
    const file = await backend.openTextFile(t('diagram.fromEdmx'), {
      name: 'EDMX',
      extensions: ['edmx'],
    });
    if (!file) return;
    const diagramXml = await readDiagramFile(file.path);
    const designer = designerDiagrams(file.text, diagramXml);
    const base = file.name.replace(/\.edmx$/i, '');
    // Un seul diagramme du concepteur (ou aucun) : toutes les tables du modèle.
    let chosen: (string | undefined)[] = [undefined];
    if (designer.length > 1) {
      const answer = await askChoice({
        title: t('diagram.fromEdmx'),
        message: t('diagram.edmxDiagrams.message', { count: designer.length }),
        choices: [
          {
            value: ALL_DIAGRAMS,
            label: t('diagram.edmxDiagrams.all'),
            detail: t('diagram.edmxDiagrams.allDetail', { count: designer.length }),
          },
          ...designer.map((d) => ({
            value: d.name,
            label: d.name,
            detail: t('diagram.tables', { count: d.shapes.size }),
          })),
        ],
      });
      if (answer === null) return;
      chosen = answer === ALL_DIAGRAMS ? designer.map((d) => d.name) : [answer];
    }
    let name: string | null = null;
    if (chosen.length === 1) {
      name = await askText({
        title: t('diagram.fromEdmx'),
        label: t('diagram.name'),
        value: chosen[0] ? `${base} — ${chosen[0]}` : base,
        confirm: t('common.create'),
      });
      if (!name?.trim()) return;
    }
    const created: Diagram[] = [];
    for (const only of chosen)
      created.push(
        await saveEdmxDiagram(connectionId, file.path, file.text, {
          name: name?.trim() || `${base} — ${only}`,
          diagramXml,
          only,
          designerName: only ?? designer[0]?.name ?? null,
        }),
      );
    openDiagram(created[0]);
    const count = created.reduce((n, d) => n + d.nodes.length, 0);
    notify.success(
      created.length > 1
        ? t('diagram.edmxDiagrams.created', { count: created.length })
        : t('diagram.fromEdmxDone', { count }),
      file.name,
    );
  } catch (error) {
    notify.error(t('diagram.fromEdmx'), error);
  }
}

/** Enregistre le diagramme d'un EDMX (ou de l'un de ses sous-diagrammes). */
async function saveEdmxDiagram(
  connectionId: string,
  path: string,
  xml: string,
  options: {
    name: string;
    diagramXml?: string;
    /** Sous-diagramme repris (ses seules tables), sinon toutes les tables. */
    only?: string;
    /** Diagramme du concepteur que le diagramme reflète. */
    designerName: string | null;
  },
): Promise<Diagram> {
  const { tables, links, relations } = edmxDiagram(xml, {
    diagramXml: options.diagramXml,
    diagram: options.only,
  });
  const key = (x: { schema: string; name: string }) => `${x.schema}.${x.name}`;
  // Tables sans position (EDMX sans concepteur, ou ajoutées hors de Visual Studio) :
  // disposées automatiquement, à droite des autres.
  const placed = tables.filter((x) => x.position);
  const right = Math.max(0, ...placed.map((x) => x.position!.x + 320));
  const auto = autoLayout(
    tables
      .filter((x) => !x.position)
      .map((x) => ({ id: key(x), height: shownHeight(x.columns.length) })),
    links,
  );
  const nodes: DiagramNode[] = tables.map((x) => ({
    schema: x.schema,
    name: x.name,
    kind: x.kind,
    ...(x.position ?? {
      x: (auto[key(x)]?.x ?? 0) + (placed.length ? right : 0),
      y: auto[key(x)]?.y ?? 0,
    }),
  }));
  const diagram = await useDiagrams.getState().save({
    id: '',
    connectionId,
    name: options.name,
    nodes,
    edmx: path,
    edmxDiagram: options.designerName,
    createdAt: 0,
    updatedAt: 0,
  });
  // Colonnes et relations de l'EDMX affichées aussitôt, vérifiées ensuite dans la base.
  setDiagramPreview(diagram.id, {
    columns: Object.fromEntries(tables.map((x) => [key(x), x.columns])),
    relations,
  });
  return diagram;
}

/** Ouvre le diagramme dans une feuille de l'onglet de sa connexion (affichée si déjà ouverte). */
export function openDiagram(diagram: Diagram) {
  const tabs = useTabs.getState();
  const tabId = tabs.open(diagram.connectionId);
  const open = tabById(tabId)?.sheets.find((s) => s.diagramId === diagram.id);
  if (open) tabs.activateSheet(tabId, open.id);
  else showInSheet(tabId, { title: diagram.name, sql: '', diagramId: diagram.id });
}

export async function renameDiagram(diagram: Diagram, name?: string) {
  const value =
    name ??
    (await askText({
      title: t('diagram.rename'),
      label: t('diagram.name'),
      value: diagram.name,
      confirm: t('diagram.rename'),
    }));
  if (!value?.trim() || value.trim() === diagram.name) return;
  try {
    const saved = await useDiagrams.getState().save({ ...diagram, name: value.trim() });
    const tabs = useTabs.getState();
    for (const tab of tabs.tabs)
      for (const sheet of tab.sheets.filter((s) => s.diagramId === saved.id))
        tabs.updateSheet(tab.id, sheet.id, { title: saved.name });
  } catch (error) {
    notify.error(t('diagram.rename'), error);
  }
}

export function deleteDiagram(diagram: Diagram) {
  confirm({
    title: t('diagram.confirmDelete'),
    message: t('diagram.confirmDeleteBody', { name: diagram.name }),
    confirm: t('common.delete'),
    danger: true,
    async onConfirm() {
      await useDiagrams.getState().remove(diagram.id);
      const tabs = useTabs.getState();
      for (const tab of tabs.tabs)
        for (const sheet of tab.sheets.filter((s) => s.diagramId === diagram.id))
          tabs.closeSheet(tab.id, sheet.id);
      notify.success(t('diagram.deleted'), diagram.name);
    },
  });
}

/** Session ouverte de l'onglet (métadonnées du diagramme). */
export const sessionIdOf = (tabId: string) => {
  const session = sessionOf(tabId);
  return session?.status === 'connected' ? session.info?.sessionId : undefined;
};

/** Exécute un script de suppression confirmé ; l'erreur éventuelle est notifiée. */
async function runDrop(tabId: string, title: string, statements: string[]) {
  const failed = await runScript(tabId, statements);
  if (failed) notify.error(t('designer.failed', { n: failed.index }), failed.error);
  else notify.success(title);
  return !failed;
}

/**
 * Relation d'un diagramme supprimée : sa clé étrangère, après confirmation (script affiché).
 * SQLite et DuckDB ne savent pas la supprimer sans recréer la table : signalé.
 */
export function dropRelation(tabId: string, provider: Provider, relation: Relation) {
  const sql = dropForeignKey(provider, relation);
  if (!sql) {
    notify.error(t('diagram.relation.drop'), t('designer.warnings.table-constraints'));
    return;
  }
  confirm({
    title: t('diagram.relation.confirmDrop'),
    message: t('diagram.relation.confirmDropBody', {
      name: relation.name,
      table: relation.table,
      ref: relation.refTable,
    }),
    confirm: t('common.delete'),
    danger: true,
    script: { dialect: PROVIDER_DIALECTS[provider], statements: [sql] },
    async onConfirm() {
      if (await runDrop(tabId, t('diagram.relation.dropped', { name: relation.name }), [sql]))
        refreshSchema(tabId, relation.schema, ['table'], relation.table);
    },
  });
}

/**
 * Tables supprimées de la base depuis un diagramme, avec les clés étrangères qui les
 * référencent dans leurs schémas ; retirées ensuite des diagrammes de la connexion.
 */
export async function dropTablesFromDiagram(
  tabId: string,
  provider: Provider,
  objects: { schema: string; name: string }[],
) {
  const info = await useSessions.getState().ensure(tabId);
  const connectionId = tabById(tabId)?.connectionId;
  if (!info || !connectionId || !objects.length) return;
  const schemas = [...new Set(objects.map((o) => o.schema))];
  const relations = (
    await Promise.all(schemas.map((s) => backend.relations(info.sessionId, s).catch(() => [])))
  ).flat();
  const statements = dropTables(provider, objects, relations);
  const referenced = statements.length > objects.length;
  const names = objects.map((o) => o.name).join(', ');
  const one = objects.length === 1;
  confirm({
    title: one
      ? t('diagram.node.confirmDrop')
      : t('diagram.node.confirmDropMany', { count: objects.length }),
    message: one
      ? t(referenced ? 'diagram.node.confirmDropReferenced' : 'diagram.node.confirmDropBody', {
          name: names,
        })
      : t(
          referenced
            ? 'diagram.node.confirmDropManyReferenced'
            : 'diagram.node.confirmDropManyBody',
          {
            names,
          },
        ),
    confirm: t('common.delete'),
    danger: true,
    script: { dialect: PROVIDER_DIALECTS[provider], statements },
    async onConfirm() {
      const done = one
        ? t('diagram.node.dropped', { name: names })
        : t('diagram.node.droppedMany', { names });
      if (!(await runDrop(tabId, done, statements))) return;
      for (const schema of schemas) refreshSchema(tabId, schema, ['table']);
      const gone = (n: DiagramNode) =>
        objects.some((o) => o.schema === n.schema && o.name === n.name);
      const diagrams = useDiagrams.getState();
      for (const d of diagrams.list.filter((x) => x.connectionId === connectionId))
        if (d.nodes.some(gone)) {
          diagrams.update(d.id, { nodes: d.nodes.filter((n) => !gone(n)) });
          // Annuler ne les fait pas réapparaître : elles n'existent plus.
          useDiagramHistory.getState().drop(d.id, gone);
        }
    },
  });
}

/**
 * Script SQL de création des tables et vues d'un diagramme (structure lue dans la base),
 * ouvert dans une nouvelle feuille ou enregistré dans un fichier .sql.
 */
export async function exportCreationScript(
  tabId: string,
  provider: Provider,
  diagram: Diagram,
  to: 'sheet' | 'file',
) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    const tables: ScriptTable[] = [];
    const views: ScriptView[] = [];
    const missing: string[] = [];
    const empty = { indexes: [], foreignKeys: [], checks: [] };
    // Une instruction à la fois sur la session : tables et vues lues l'une après l'autre.
    for (const node of diagram.nodes) {
      if (node.kind === 'view') {
        const source = await backend
          .objectSource(info.sessionId, { schema: node.schema, name: node.name, kind: 'view' })
          .catch(() => '');
        if (source) views.push({ schema: node.schema, name: node.name, source });
        else missing.push(node.name);
        continue;
      }
      const columns = await backend.columns(info.sessionId, node.schema, node.name);
      if (!columns.length) {
        missing.push(node.name);
        continue;
      }
      const design = await backend
        .tableDesign(info.sessionId, node.schema, node.name)
        .catch(() => empty);
      tables.push({ schema: node.schema, name: node.name, columns, design });
    }
    const script = creationScript(
      provider,
      t('diagram.script.header', { name: diagram.name }),
      tables,
      views,
    );
    const summary = t('diagram.script.summary', { tables: tables.length, views: views.length });
    if (missing.length) notify.error(t('diagram.script.missing'), missing.join(', '));
    if (to === 'sheet') {
      showInSheet(tabId, { title: `${diagram.name}.sql`, sql: script });
      notify.success(t('diagram.script.done'), summary);
      return;
    }
    const path = await backend.pickSavePath(
      t('diagram.toolbar.exportSqlFile'),
      `${diagram.name}.sql`,
      'sql',
    );
    if (!path) return;
    const target = /\.sql$/i.test(path) ? path : `${path}.sql`;
    const file = await backend.writeSqlFile(target, script, 'utf-8');
    notify.success(t('diagram.script.saved'), `${file.name} — ${summary}`);
  } catch (error) {
    notify.error(t('diagram.script.failed'), error);
  }
}
