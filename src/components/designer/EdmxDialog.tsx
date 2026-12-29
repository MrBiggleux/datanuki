import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  FileCode2,
  FileInput,
  FolderDown,
  Info,
  Link2Off,
  Minus,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { modelAnswer, type PickObject } from '../../lib/aiActions';
import { changesText, type PickResult } from '../../lib/aiModel';
import { backend } from '../../lib/backend';
import { edmxGroup, notifySync, readDiagramFile, syncEdmxGroup } from '../../lib/diagramActions';
import {
  designerDiagrams,
  EFCORE_PROVIDERS,
  edmxOptions,
  edmxRoutines,
  edmxSummary,
  edmxTables,
  generateEdmx,
  scaffoldEfCore,
  t4Templates,
  updateEdmx,
  type EdmxChange,
  type EdmxOptions,
  type EfCoreNote,
  type EfCoreOptions,
} from '@bestiaire/ef';
import {
  defaultOptions,
  readRoutines,
  readTables,
  ROUTINE_PROVIDERS,
  type TableRef,
} from '../../lib/edmxActions';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { DbObject, FileEncoding, Provider, SqlFile } from '../../lib/types';
import { aiReady, openAiSettings, useAiEnabled } from '../../store/assist';
import { useConnections } from '../../store/connections';
import { useDiagrams } from '../../store/diagrams';
import { useEdmxLinks } from '../../store/edmx';
import { sessionOf, useSessions } from '../../store/sessions';
import { tabById } from '../../store/tabs';
import { errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { AiPickForm } from '../AiPickForm';
import { ObjectIcon } from '../objectIcons';
import { Field, Modal, Segmented, Spinner } from '../ui';
import { EfCoreFields } from './EfCoreFields';
import { ModelAiAnswer, type ModelAnswer } from './ModelAiAnswer';
import { ModelChangesPanel } from './ModelChangesPanel';
import { Select } from '../Select';
import { useMobile } from '../../store/platform';

type Mode = 'generate' | 'update';
type Target = 'ef6' | 'efcore';
type Section = 'tables' | 'views' | 'routines';

/** Élément proposé : table, vue, fonction ou procédure. */
interface Item {
  key: string;
  object: DbObject;
}

const SECTIONS: Section[] = ['tables', 'views', 'routines'];
/** Valeur du choix « nouveau diagramme du concepteur ». */
const NEW_DESIGNER = '\u0001';
/** Remarques du code EF Core montrées après l'écriture. */
const NOTE_KINDS = { 'routine-skipped': 1, 'relation-skipped': 1, keyless: 1 } as const;
const nameKey = (r: { schema: string; name: string }) => `${r.schema}.${r.name}`;
const itemKey = (o: { kind: string; schema: string; name: string }) => `${o.kind}:${nameKey(o)}`;
const item = (object: DbObject): Item => ({ key: itemKey(object), object });
const sectionOf = (o: DbObject): Section =>
  o.kind === 'table' ? 'tables' : o.kind === 'view' ? 'views' : 'routines';

/** Fonctions et procédures des schémas donnés (celles que la base sait lister). */
async function listRoutines(sessionId: string, schemas: string[]): Promise<DbObject[]> {
  const lists = await Promise.all(
    schemas.flatMap((s) =>
      (['function', 'procedure'] as const).map((kind) =>
        backend.objects(sessionId, s, kind).catch(() => []),
      ),
    ),
  );
  return lists.flat();
}

/** Chemin d'un fichier voisin (même dossier). */
const sibling = (path: string, name: string) =>
  path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1) + name;

/**
 * Modèle Entity Framework 6 (EDMX) : généré depuis les tables, vues, fonctions et procédures
 * d'un diagramme ou d'un schéma, puis attaché (au diagramme, sinon à la connexion) et mis à
 * jour depuis la base, avec la liste des changements avant l'enregistrement. Les modèles T4
 * de Visual Studio, qui en génèrent les classes et le contexte, peuvent être écrits à côté.
 */
export function EdmxDialog({
  tabId,
  provider,
  schema,
  diagramId,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  diagramId?: string;
  onClose: () => void;
}) {
  const t = useT();
  const connectionId = tabById(tabId)?.connectionId ?? '';
  const connection = useConnections((s) => s.list.find((c) => c.id === connectionId));
  const diagram = useDiagrams((s) => s.list.find((d) => d.id === diagramId));
  const linked = useEdmxLinks((s) => s.byConnection[connectionId]);
  const attachedPath = diagramId ? (diagram?.edmx ?? undefined) : linked;
  const database = useSessions((s) => s.byTab[tabId]?.info?.server.database);
  const routinesSupported = ROUTINE_PROVIDERS.includes(provider);

  const [target, setTarget] = useState<Target>('ef6');
  const [mode, setMode] = useState<Mode>(attachedPath ? 'update' : 'generate');
  const [section, setSection] = useState<Section>('tables');
  const [available, setAvailable] = useState<Record<Section, Item[]> | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [options, setOptions] = useState<EdmxOptions>(() =>
    defaultOptions(provider, database || diagram?.name || schema || 'Model'),
  );
  // Modèles T4 : proposés à la génération ; à la mise à jour, ceux du projet sont gardés.
  const [templates, setTemplates] = useState({ generate: true, update: false });
  // Mise à jour depuis un diagramme : les tables qu'on en a retirées quittent aussi le modèle.
  const [dropMissing, setDropMissing] = useState(false);
  const [file, setFile] = useState<SqlFile | null>(null);
  const [model, setModel] = useState<{ tables: Set<string>; routines: Set<string> } | null>(null);
  const [result, setResult] = useState<{
    xml: string;
    diagramXml?: string;
    changes: EdmxChange[];
  } | null>(null);
  // Fichier « .edmx.diagram » (diagrammes du concepteur rangés à part), s'il existe.
  const [diagramFile, setDiagramFile] = useState<string | undefined>();
  // Diagramme du concepteur mis à jour depuis ce diagramme : existant, ou nouveau (son nom).
  const [designerChoice, setDesignerChoice] = useState<{ name: string; isNew: boolean } | null>(
    null,
  );
  // EF Core : options (noms repris de ceux de l'EDMX) et fichiers écrits.
  const [core, setCore] = useState<EfCoreOptions>(() => {
    const base = options.namespace.replace(/Model$/, '');
    return {
      namespace: `${base}.Data`,
      context: `${base}Context`,
      provider,
      pluralize: true,
      databaseNames: false,
      nullableReferences: true,
    };
  });
  const [written, setWritten] = useState<{
    dir: string;
    files: string[];
    notes: EfCoreNote[];
  } | null>(null);
  const mobile = useMobile();
  const coreSupported = !!EFCORE_PROVIDERS[provider];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Aides IA : « Choisir avec l'IA » ouvert, réponse sur le modèle (relecture, changements).
  const aiEnabled = useAiEnabled();
  const [aiPick, setAiPick] = useState(false);
  const [aiAnswer, setAiAnswer] = useState<ModelAnswer | null>(null);
  // « Améliorer avec l'IA » : modifications du modèle proposées, en revue.
  const [improving, setImproving] = useState(false);
  const aiJob = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (aiJob.current) void backend.aiCancel(aiJob.current);
    };
  }, []);

  // Tables et vues du diagramme : clé stable (déplacer une table ou attacher l'EDMX au
  // diagramme ne recharge pas les listes, ni ne perd ce qui est coché).
  const nodesKey = diagram?.nodes.map(itemKey).join('|');

  // Proposés : tables et vues du diagramme (sinon du schéma), fonctions et procédures de ses
  // schémas. Tables cochées d'avance, vues et fonctions au choix.
  useEffect(() => {
    let cancelled = false;
    const nodes = useDiagrams.getState().list.find((d) => d.id === diagramId)?.nodes;
    const load = async (): Promise<DbObject[]> => {
      const sessionId = sessionOf(tabId)?.info?.sessionId;
      const tables: DbObject[] = nodes
        ? nodes.map(({ schema, name, kind }) => ({ schema, name, kind }))
        : sessionId
          ? (await backend.completion(sessionId, schema)).map((x) => ({
              schema,
              name: x.table,
              kind: x.kind === 'table' ? 'table' : 'view',
            }))
          : [];
      const schemas = nodes ? [...new Set(nodes.map((n) => n.schema))] : [schema];
      const routines = sessionId && routinesSupported ? await listRoutines(sessionId, schemas) : [];
      return [...tables, ...routines];
    };
    void load().then((objects) => {
      if (cancelled) return;
      const grouped: Record<Section, Item[]> = { tables: [], views: [], routines: [] };
      for (const o of objects) grouped[sectionOf(o)].push(item(o));
      setAvailable(grouped);
      // Diagramme : ses tables et vues y sont pour entrer dans le modèle, toutes cochées.
      setChecked(new Set([...grouped.tables, ...(nodes ? grouped.views : [])].map((i) => i.key)));
    });
    return () => {
      cancelled = true;
    };
  }, [tabId, schema, diagramId, nodesKey, routinesSupported]);

  // Lecture d'un EDMX : ses tables et fonctions (pour proposer les nouvelles), ses options.
  const openModel = (read: SqlFile) => {
    try {
      setModel({
        tables: new Set(edmxTables(read.text).map(itemKey)),
        routines: new Set(edmxRoutines(read.text).map(nameKey)),
      });
      setOptions((o) => ({ ...o, ...edmxOptions(read.text), provider }));
      setFile(read);
      setDiagramFile(undefined);
      void readDiagramFile(read.path).then(setDiagramFile);
      setResult(null);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  };

  // EDMX attaché : relu pour connaître son contenu et ses options.
  useEffect(() => {
    if (!attachedPath || !backend.filesByPath || file) return;
    let cancelled = false;
    backend
      .readSqlFile(attachedPath)
      .then((read) => !cancelled && openModel(read))
      .catch((e) => !cancelled && setError(errorText(e)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attachedPath]);

  const attach = (path: string) => {
    if (diagramId) useDiagrams.getState().update(diagramId, { edmx: path });
    else useEdmxLinks.getState().attach(connectionId, path);
  };
  const detach = () => {
    if (diagramId) useDiagrams.getState().update(diagramId, { edmx: null });
    else useEdmxLinks.getState().detach(connectionId);
    setFile(null);
    setModel(null);
    setResult(null);
    if (aiJob.current) void backend.aiCancel(aiJob.current);
    setAiAnswer(null);
    setImproving(false);
  };

  /** Modifications approuvées du modèle : EDMX (et `.edmx.diagram`) réécrits. */
  const saveModelChanges = async (out: { xml: string; diagramXml?: string }) => {
    if (!file) return;
    const info = await backend.writeSqlFile(file.path, out.xml, file.encoding);
    if (out.diagramXml) {
      await backend.writeSqlFile(`${file.path}.diagram`, out.diagramXml, file.encoding);
      setDiagramFile(out.diagramXml);
    }
    setFile({ ...file, text: out.xml, modified: info.modified });
    // Analyse faite sur l'ancien modèle : à refaire.
    setResult(null);
  };

  const positions = useMemo(
    () => new Map((diagram?.nodes ?? []).map((n) => [nameKey(n), { x: n.x, y: n.y }])),
    [diagram],
  );
  // Proposés à l'ajout (mise à jour) : ce qui n'est pas encore dans le modèle.
  const inModel = (i: Item) =>
    !!model &&
    (sectionOf(i.object) === 'routines'
      ? model.routines.has(nameKey(i.object))
      : model.tables.has(i.key));
  // Mise à jour d'un EDMX : seul cas où ce qui est déjà dans le modèle n'est pas proposé.
  const updating = target === 'ef6' && mode === 'update';

  // Diagrammes du concepteur de l'EDMX (sous-diagrammes) ; celui que ce diagramme met à jour :
  // celui qu'il reflète déjà, sinon (EDMX à un seul diagramme) ce diagramme, sinon un nouveau
  // diagramme du concepteur à son nom.
  const designer = useMemo(() => {
    if (!file) return [];
    try {
      return designerDiagrams(file.text, diagramFile);
    } catch {
      return [];
    }
  }, [file, diagramFile]);
  const designerTarget = (() => {
    if (!diagram || !file) return null;
    if (designerChoice) return designerChoice;
    const linkedName = diagram.edmxDiagram;
    if (linkedName && designer.some((d) => d.name === linkedName))
      return { name: linkedName, isNew: false };
    if (!linkedName && designer.length <= 1)
      return designer[0] ? { name: designer[0].name, isNew: false } : null;
    return { name: linkedName || diagram.name, isNew: true };
  })();
  // Sous-diagramme (EDMX à plusieurs diagrammes, ou nouveau) : il montre exactement les tables
  // de ce diagramme ; les autres tables restent dans le modèle.
  const mirror = !!designerTarget && (designerTarget.isNew || designer.length > 1);
  // Diagrammes du groupe de cet EDMX (mis à jour ensemble).
  const groupSize = useDiagrams(
    (s) =>
      s.list.filter((d) => !!file && d.connectionId === connectionId && d.edmx === file.path)
        .length,
  );
  const candidates = (s: Section) => (available?.[s] ?? []).filter((i) => !updating || !inModel(i));
  const chosen = (s: Section) => candidates(s).filter((i) => checked.has(i.key));

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  /** Modèles T4 écrits à côté de l'EDMX (`Modele.tt`, `Modele.Context.tt`). */
  const writeTemplates = async (edmxPath: string) => {
    const name = edmxPath.split(/[\\/]/).pop() ?? edmxPath;
    const list = t4Templates(name);
    for (const template of list)
      await backend.writeSqlFile(sibling(edmxPath, template.name), template.text, 'utf-8-bom');
    notify.success(t('edmx.templatesSaved'), list.map((x) => x.name).join(', '));
  };

  const generate = () =>
    run(async () => {
      const tableRefs = [...chosen('tables'), ...chosen('views')].map((i) => i.object as TableRef);
      const { tables, relations } = await readTables(tabId, tableRefs);
      const routines = await readRoutines(
        tabId,
        chosen('routines').map((i) => i.object),
      );
      const generated = generateEdmx(
        tables,
        relations,
        options,
        positions,
        routines,
        diagram?.name,
      );
      const path = await backend.pickSavePath(t('edmx.title'), `${options.namespace}.edmx`, 'edmx');
      if (!path) return;
      const target = /\.edmx$/i.test(path) ? path : `${path}.edmx`;
      // Visual Studio écrit ses EDMX en UTF-8 avec BOM.
      const encoding: FileEncoding = 'utf-8-bom';
      await backend.writeSqlFile(target, generated.xml, encoding);
      attach(target);
      if (diagramId && diagram)
        useDiagrams.getState().update(diagramId, { edmxDiagram: diagram.name });
      setResult(generated);
      setFile({
        path: target,
        name: target.split(/[\\/]/).pop() ?? target,
        text: generated.xml,
        encoding,
        modified: Date.now(),
      });
      setModel({
        tables: new Set(tableRefs.map(itemKey)),
        routines: new Set(routines.map(nameKey)),
      });
      notify.success(t('edmx.saved'), target);
      if (templates.generate) await writeTemplates(target);
    });

  /** Code EF Core écrit dans un dossier choisi (fichiers existants remplacés après accord). */
  const generateCore = () =>
    run(async () => {
      const tableRefs = [...chosen('tables'), ...chosen('views')].map((i) => i.object as TableRef);
      const { tables, relations } = await readTables(tabId, tableRefs);
      const routines = await readRoutines(
        tabId,
        chosen('routines').map((i) => i.object),
      );
      const { files, notes } = scaffoldEfCore(tables, relations, routines, { ...core, provider });
      const dir = await backend.pickDirectory(t('efcore.pickFolder'));
      if (!dir) return;
      const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
      const pathOf = (name: string) => `${dir.replace(/[\\/]+$/, '')}${separator}${name}`;
      const write = async () => {
        for (const f of files) await backend.writeSqlFile(pathOf(f.name), f.text, 'utf-8');
        setWritten({ dir, files: files.map((f) => f.name), notes });
        notify.success(t('efcore.saved', { count: files.length }), dir);
      };
      const existing = backend.filesByPath
        ? (await Promise.all(files.map((f) => backend.fileModified(pathOf(f.name))))).filter(
            (m) => m !== null,
          ).length
        : 0;
      if (!existing) return write();
      confirm({
        title: t('efcore.existsTitle'),
        message: t('efcore.exists', { count: existing, dir }),
        confirm: t('efcore.replace'),
        danger: true,
        onConfirm: () => run(write),
      });
    });

  const analyze = () =>
    run(async () => {
      if (!file) return;
      const inFile = edmxTables(file.text);
      // Autres diagrammes du groupe de cet EDMX (un par diagramme du concepteur) : leurs
      // tables restent dans le modèle, et leurs diagrammes du concepteur sont mis à jour.
      const others = diagramId
        ? edmxGroup(connectionId, file.path).filter((d) => d.id !== diagramId && d.edmxDiagram)
        : [];
      const onDiagram = new Set(
        [...(diagram?.nodes ?? []), ...others.flatMap((d) => d.nodes)].map(nameKey),
      );
      const drop =
        diagram && dropMissing && !mirror ? inFile.filter((r) => !onDiagram.has(nameKey(r))) : [];
      const inModel = new Set(inFile.map(nameKey));
      const tableRefs = [
        ...inFile.filter((r) => !drop.includes(r)),
        ...[...chosen('tables'), ...chosen('views')].map((i) => i.object as TableRef),
        // Tables placées sur les autres diagrammes du groupe, pas encore dans le modèle.
        ...others
          .flatMap((d) => d.nodes)
          .filter((n) => !inModel.has(nameKey(n)))
          .map(({ schema, name, kind }) => ({ schema, name, kind })),
      ].filter((r, i, all) => all.findIndex((x) => itemKey(x) === itemKey(r)) === i);
      const { tables, relations } = await readTables(tabId, tableRefs);
      // Fonctions du modèle retrouvées dans la base (les autres en sont retirées) ; base sans
      // fonctions lisibles : celles du modèle sont gardées telles quelles.
      let routines = null;
      const sessionId = sessionOf(tabId)?.info?.sessionId;
      if (routinesSupported && sessionId) {
        const current = edmxRoutines(file.text);
        const existing = await listRoutines(sessionId, [...new Set(current.map((r) => r.schema))]);
        const names = new Set(current.map(nameKey));
        routines = await readRoutines(tabId, [
          ...existing.filter((o) => names.has(nameKey(o))),
          ...chosen('routines').map((i) => i.object),
        ]);
      }
      let updated = updateEdmx(
        file.text,
        tables,
        relations,
        { ...options, provider },
        positions,
        routines,
        new Set(drop.map(nameKey)),
        {
          diagramXml: diagramFile,
          target: designerTarget?.name.trim() || undefined,
          mirror,
        },
      );
      // Puis le diagramme du concepteur de chaque autre diagramme du groupe, à ses positions
      // (le modèle, déjà à jour, ne change plus : seules les formes suivent).
      for (const other of others) {
        const next = updateEdmx(
          updated.xml,
          tables,
          relations,
          { ...options, provider },
          new Map(other.nodes.map((n) => [nameKey(n), { x: n.x, y: n.y }])),
          routines,
          new Set(),
          {
            diagramXml: updated.diagramXml ?? diagramFile,
            target: other.edmxDiagram ?? undefined,
            mirror: true,
          },
        );
        updated = {
          xml: next.xml,
          diagramXml: next.diagramXml ?? updated.diagramXml,
          changes: [...updated.changes, ...next.changes],
        };
      }
      setResult(updated);
    });

  const apply = () =>
    run(async () => {
      if (!file || !result) return;
      const info = await backend.writeSqlFile(file.path, result.xml, file.encoding);
      // Diagrammes du concepteur rangés dans « .edmx.diagram » : réécrit lui aussi.
      if (result.diagramXml) {
        await backend.writeSqlFile(`${file.path}.diagram`, result.diagramXml, file.encoding);
        setDiagramFile(result.diagramXml);
      }
      if (diagramId && designerTarget)
        useDiagrams.getState().update(diagramId, { edmxDiagram: designerTarget.name.trim() });
      setDesignerChoice(null);
      setFile({ ...file, text: result.xml, modified: info.modified });
      setModel({
        tables: new Set(edmxTables(result.xml).map(itemKey)),
        routines: new Set(edmxRoutines(result.xml).map(nameKey)),
      });
      setResult({ xml: result.xml, changes: [] });
      notify.success(t('edmx.updated'), info.name);
      // Diagrammes de cet EDMX (son groupe) : vérifiés et mis à jour d'après le nouveau modèle.
      if (edmxGroup(connectionId, file.path).length)
        notifySync(
          await syncEdmxGroup(
            connectionId,
            file.path,
            result.xml,
            result.diagramXml ?? diagramFile,
          ),
          info.name,
        );
      if (templates.update) await writeTemplates(file.path);
    });

  const toggle = (key: string) =>
    setChecked((set) => {
      const next = new Set(set);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const setAll = (s: Section, on: boolean) =>
    setChecked((set) => {
      const next = new Set(set);
      for (const i of candidates(s)) {
        if (on) next.add(i.key);
        else next.delete(i.key);
      }
      return next;
    });

  // Proposés à l'IA : ce que montrent les onglets (à la mise à jour, ce qui manque au modèle).
  const pickCandidates = (): PickObject[] =>
    SECTIONS.flatMap(candidates).map(({ key, object }) => ({
      key,
      schema: object.schema,
      name: object.name,
      kind: object.kind,
      detail: object.detail,
    }));

  /** Sélection de l'IA : remplace les cases des objets proposés, et les noms du modèle. */
  const applyPick = (pick: PickResult) => {
    const offered = new Set(pickCandidates().map((c) => c.key));
    const picked = new Set(pick.keys);
    setChecked((set) => new Set([...[...set].filter((k) => !offered.has(k)), ...picked]));
    // Onglet affiché sans objet choisi : le premier qui en a.
    if (!candidates(section).some((i) => picked.has(i.key))) {
      const first = SECTIONS.find((s) => candidates(s).some((i) => picked.has(i.key)));
      if (first) setSection(first);
    }
    const namespace = pick.namespace;
    if (namespace && !updating) {
      const base = namespace.replace(/Model$/, '') || namespace;
      setOptions((o) => ({ ...o, namespace, container: `${base}Entities` }));
      setCore((c) => ({ ...c, namespace: `${base}.Data`, context: `${base}Context` }));
    }
  };

  /**
   * Relecture du modèle par l'IA, ou explication des changements analysés : résumé du modèle
   * conceptuel, changements, structure des tables du modèle (jamais de données).
   */
  const askModel = async (kind: ModelAnswer['kind']) => {
    if (!file || aiJob.current) return;
    if (!(await aiReady())) return openAiSettings();
    let summary: string;
    try {
      summary = edmxSummary(file.text);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    const changes = updating && result ? changesText(result.changes) : '';
    const opId = crypto.randomUUID();
    aiJob.current = opId;
    setAiAnswer({ kind, text: '', opId });
    // Astuce React : la forme fonctionnelle de `setState` lit l'état à jour (le flux arrive
    // après des rendus) ; une réponse plus ancienne n'écrase pas la suivante.
    const update = (next: (a: ModelAnswer) => ModelAnswer | null) =>
      setAiAnswer((a) => (a?.opId === opId ? next(a) : a));
    try {
      const answer = await modelAnswer(
        tabId,
        { kind, model: summary, changes },
        edmxTables(file.text),
        (text) => update((a) => ({ ...a, text })),
        opId,
      );
      update((a) =>
        answer ? { ...a, text: answer.text, opId: null, cancelled: answer.cancelled } : null,
      );
    } catch (e) {
      update(() => null);
      notify.error(t('assist.panel.failed'), e);
    } finally {
      if (aiJob.current === opId) aiJob.current = null;
    }
  };

  const changeIcon = (kind: EdmxChange['kind']) =>
    kind.endsWith('added') ? (
      <Plus size={13} />
    ) : kind.endsWith('removed') ? (
      <Minus size={13} />
    ) : kind === 'relation-skipped' || kind === 'function-store-only' ? (
      <TriangleAlert size={13} />
    ) : (
      <RefreshCw size={12} />
    );

  const totalChosen = SECTIONS.reduce((n, s) => n + chosen(s).length, 0);
  const shown = candidates(section);
  const alreadyIn = updating ? (available?.[section] ?? []).filter((i) => inModel(i)).length : 0;
  const modelName = file?.name.replace(/\.edmx$/i, '') ?? options.namespace;
  const templatesOn = mode === 'generate' ? templates.generate : templates.update;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('efcore.title')}
      icon={<Boxes size={18} />}
      width={800}
      className="designer edmx-dialog"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          {target === 'efcore' ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !totalChosen || !coreSupported}
              onClick={() => void generateCore()}
            >
              {busy ? <Spinner size={13} /> : <FolderDown size={14} />} {t('efcore.generate')}
            </button>
          ) : mode === 'generate' ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !totalChosen}
              onClick={() => void generate()}
            >
              {busy ? <Spinner size={13} /> : <Save size={14} />} {t('edmx.saveAs')}
            </button>
          ) : result && result.changes.length > 0 ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void apply()}
            >
              {busy ? <Spinner size={13} /> : <Save size={14} />} {t('edmx.apply')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={busy || !file}
              onClick={() => void analyze()}
            >
              {busy ? <Spinner size={13} /> : <RefreshCw size={14} />} {t('edmx.analyze')}
            </button>
          )}
        </>
      }
    >
      <div className="edmx-head">
        {/* Code EF Core : plusieurs fichiers dans un dossier choisi, impossible sur iPad. */}
        {!mobile && (
          <Segmented
            value={target}
            options={[
              { value: 'ef6', label: t('efcore.targets.ef6') },
              { value: 'efcore', label: t('efcore.targets.efcore') },
            ]}
            onChange={setTarget}
          />
        )}
        {target === 'ef6' && (
          <Segmented
            value={mode}
            options={[
              { value: 'generate', label: t('edmx.generate') },
              { value: 'update', label: t('edmx.update') },
            ]}
            onChange={(m) => {
              setMode(m);
              setResult(null);
            }}
          />
        )}
        <span className="grow" />
        {aiEnabled && target === 'ef6' && file && (
          <button
            type="button"
            className="btn small ghost ai-action"
            disabled={!!aiAnswer?.opId}
            title={t('assist.design.reviewHint')}
            onClick={() => void askModel('review-model')}
          >
            <Sparkles size={14} /> {t('assist.design.review')}
          </button>
        )}
        {aiEnabled && target === 'ef6' && file && (
          <button
            type="button"
            className={`btn small ghost ai-action${improving ? ' active' : ''}`}
            aria-pressed={improving}
            title={t('assist.design.improveHint')}
            onClick={() => setImproving(!improving)}
          >
            <Wand2 size={14} /> {t('assist.design.improve')}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {aiEnabled && target === 'ef6' && file && improving && (
          <ModelChangesPanel
            tabId={tabId}
            xml={file.text}
            diagramXml={diagramFile}
            review={aiAnswer?.kind === 'review-model' && !aiAnswer.opId ? aiAnswer.text : undefined}
            onSave={saveModelChanges}
            onClose={() => setImproving(false)}
          />
        )}
      </AnimatePresence>
      <span className="faint edmx-intro">
        {target === 'efcore' ? t('efcore.intro') : t('edmx.intro')}
      </span>

      {target === 'efcore' ? (
        <EfCoreFields options={{ ...core, provider }} onChange={setCore} />
      ) : mode === 'generate' ? (
        <>
          <div className="form-grid">
            <Field label={t('edmx.namespace')}>
              <input
                className="input mono"
                value={options.namespace}
                onChange={(e) => setOptions({ ...options, namespace: e.target.value })}
              />
            </Field>
            <Field label={t('edmx.container')}>
              <input
                className="input mono"
                value={options.container}
                onChange={(e) => setOptions({ ...options, container: e.target.value })}
              />
            </Field>
            <Field label={t('edmx.provider')}>
              <input
                className="input mono"
                value={options.providerName}
                onChange={(e) => setOptions({ ...options, providerName: e.target.value })}
              />
            </Field>
            <Field label={t('edmx.token')}>
              <input
                className="input mono"
                value={options.providerManifestToken}
                onChange={(e) => setOptions({ ...options, providerManifestToken: e.target.value })}
              />
            </Field>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={options.pluralize}
              onChange={(e) => setOptions({ ...options, pluralize: e.target.checked })}
            />
            {t('edmx.pluralize')}
          </label>
        </>
      ) : (
        <div className="edmx-attached">
          <span className="field-label">{t('edmx.attached')}</span>
          <div className="input-row">
            <span className="input mono ellipsis edmx-path" title={file?.path ?? attachedPath}>
              {file?.path ??
                attachedPath ??
                t('edmx.notAttached', { name: diagram?.name ?? connection?.name ?? '' })}
            </span>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                const read = await backend.openTextFile(t('edmx.attach'), {
                  name: 'EDMX',
                  extensions: ['edmx'],
                });
                if (!read) return;
                openModel(read);
                attach(read.path);
              }}
            >
              <FileInput size={14} /> {t('edmx.attach')}
            </button>
            {(file || attachedPath) && (
              <button type="button" className="btn ghost" onClick={detach} title={t('edmx.detach')}>
                <Link2Off size={14} />
              </button>
            )}
          </div>
          <span className="faint edmx-hint">
            {t('edmx.updateHint')} {diagram && t('edmx.fromDiagram')}
          </span>
          {diagram && file && (
            <div className="edmx-designer">
              <span className="field-label">{t('edmx.designer.label')}</span>
              <div className="input-row">
                <Select
                  value={designerTarget?.isNew ? NEW_DESIGNER : (designerTarget?.name ?? '')}
                  aria-label={t('edmx.designer.label')}
                  onChange={(value) => {
                    setResult(null);
                    setDesignerChoice(
                      value === NEW_DESIGNER
                        ? { name: diagram.name, isNew: true }
                        : { name: value, isNew: false },
                    );
                  }}
                  options={[
                    ...designer.map((d) => ({
                      value: d.name,
                      label: d.name,
                      hint: t('diagram.tables', { count: d.shapes.size }),
                    })),
                    { value: NEW_DESIGNER, label: t('edmx.designer.new') },
                  ]}
                />
                {designerTarget?.isNew && (
                  <input
                    className="input"
                    value={designerTarget.name}
                    aria-label={t('edmx.designer.name')}
                    placeholder={t('edmx.designer.name')}
                    onChange={(e) => {
                      setResult(null);
                      setDesignerChoice({ name: e.target.value, isNew: true });
                    }}
                  />
                )}
              </div>
              <span className="faint edmx-hint">
                {mirror
                  ? t('edmx.designer.mirrorHint')
                  : t('edmx.designer.mainHint', { name: designerTarget?.name ?? '' })}
                {groupSize > 1 ? ` ${t('edmx.designer.groupHint', { count: groupSize })}` : ''}
                {diagramFile ? ` ${t('edmx.designer.separateFile')}` : ''}
              </span>
            </div>
          )}
          {diagram && !mirror && (
            <label className="check">
              <input
                type="checkbox"
                checked={dropMissing}
                onChange={(e) => {
                  setDropMissing(e.target.checked);
                  setResult(null);
                }}
              />
              {t('edmx.dropMissing')}
            </label>
          )}
        </div>
      )}

      {/* Tables, vues, fonctions et procédures : un onglet chacune, avec leur nombre. */}
      <div className="edmx-sections">
        <Segmented
          value={section}
          onChange={setSection}
          options={SECTIONS.map((s) => ({
            value: s,
            label: (
              <>
                {t(`edmx.sections.${s}`)}
                <span className="tab-count">
                  {available ? `${chosen(s).length}/${candidates(s).length}` : '…'}
                </span>
              </>
            ),
          }))}
        />
        <span className="grow" />
        {alreadyIn > 0 && <span className="faint">{t('edmx.inModel', { count: alreadyIn })}</span>}
        {aiEnabled && (
          <button
            type="button"
            className={`btn small ghost ai-action${aiPick ? ' active' : ''}`}
            disabled={!available}
            aria-pressed={aiPick}
            onClick={() => setAiPick(!aiPick)}
          >
            <Sparkles size={14} /> {t('assist.design.pickButton')}
          </button>
        )}
        <button
          type="button"
          className="btn small ghost"
          disabled={!shown.length}
          onClick={() => setAll(section, true)}
        >
          {t('edmx.all')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          disabled={!shown.length}
          onClick={() => setAll(section, false)}
        >
          {t('edmx.none')}
        </button>
      </div>
      <AnimatePresence initial={false}>
        {aiEnabled && aiPick && available && (
          <AiPickForm
            tabId={tabId}
            target="model"
            candidates={pickCandidates()}
            current={[...checked]}
            onPick={applyPick}
            onClose={() => setAiPick(false)}
          />
        )}
      </AnimatePresence>
      <div className={`edmx-tables modal-grow${section === 'routines' ? ' routines' : ''}`}>
        {available === null ? (
          <Spinner size={14} />
        ) : section === 'routines' && !routinesSupported ? (
          <span className="faint edmx-empty">{t('edmx.routinesUnsupported')}</span>
        ) : !shown.length ? (
          <span className="faint edmx-empty">{t('edmx.empty')}</span>
        ) : (
          shown.map(({ key, object }) => (
            <label key={key} className="add-tables-item" title={nameKey(object)}>
              <input type="checkbox" checked={checked.has(key)} onChange={() => toggle(key)} />
              <ObjectIcon kind={object.kind} size={14} />
              <span className="ellipsis">{object.name}</span>
              {object.schema !== schema && <span className="faint">{object.schema}</span>}
              {section === 'routines' && object.detail && (
                <span className="faint mono ellipsis edmx-detail">{object.detail}</span>
              )}
            </label>
          ))
        )}
      </div>
      {target === 'ef6' && section === 'routines' && routinesSupported && (
        <span className="faint edmx-hint">
          <Info size={12} /> {t('edmx.scalarNote')}
        </span>
      )}

      {target === 'ef6' && (
        <label className="check">
          <input
            type="checkbox"
            checked={templatesOn}
            onChange={(e) => setTemplates({ ...templates, [mode]: e.target.checked })}
          />
          {t('edmx.templates')}
        </label>
      )}
      {target === 'ef6' && templatesOn && (
        <span className="faint edmx-hint">{t('edmx.templatesHint', { model: modelName })}</span>
      )}

      <AnimatePresence>
        {target === 'efcore' && written && (
          <motion.div
            className="edmx-changes"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <div className="designer-section-title">
              {t('efcore.written', { dir: written.dir })}
            </div>
            <ul>
              {written.notes
                .filter((n) => n.kind in NOTE_KINDS)
                .map((n, i) => (
                  <li key={`n${i}`} className="edmx-change relation-skipped">
                    <TriangleAlert size={13} />
                    {t(`efcore.notes.${n.kind as keyof typeof NOTE_KINDS}`, { name: n.name })}
                  </li>
                ))}
              {written.files.map((f) => (
                <li key={f} className="edmx-change entity-added">
                  <FileCode2 size={13} />
                  <span className="mono">{f}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
      {error && (
        <div className="designer-error">
          <strong>{t('edmx.invalid')}</strong>
          <pre>{error}</pre>
        </div>
      )}
      <AnimatePresence>
        {target === 'ef6' && result && (
          <motion.div
            className="edmx-changes"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            <div className="designer-section-title">
              <span className="grow">{t('edmx.changes')}</span>
              {aiEnabled && updating && file && result.changes.length > 0 && (
                <button
                  type="button"
                  className="btn small ghost ai-action"
                  disabled={!!aiAnswer?.opId}
                  onClick={() => void askModel('explain-changes')}
                >
                  <Sparkles size={14} /> {t('assist.design.explainChanges')}
                </button>
              )}
            </div>
            {result.changes.length === 0 ? (
              <p className="muted">{t('edmx.noChanges')}</p>
            ) : (
              <ul>
                {result.changes.map((c, i) => (
                  <li key={i} className={`edmx-change ${c.kind}`}>
                    {changeIcon(c.kind)}
                    {t(`edmx.kinds.${c.kind}`, { name: c.name, detail: c.detail ?? '' })}
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {target === 'ef6' && aiAnswer && (
          <ModelAiAnswer
            answer={aiAnswer}
            dialect={PROVIDER_DIALECTS[provider]}
            onStop={() => aiAnswer.opId && void backend.aiCancel(aiAnswer.opId)}
            onAgain={() => void askModel(aiAnswer.kind)}
            onClose={() => setAiAnswer(null)}
          />
        )}
      </AnimatePresence>
    </Modal>
  );
}
