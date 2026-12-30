import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { useRef } from 'react';
import { t } from '../i18n';
import { backend } from '../lib/backend';
import type { ModelRequest } from '../lib/modeler/changes';
import type { AdminSection } from '../lib/admin/model';
import type { DataView } from '../lib/dataView';
import type { TabAttachment } from '../lib/dataFiles';
import type { Dialect } from '../lib/sql/dialect';
import type { ParamValue } from '../lib/sql/params';
import type { DbObject, DebugBreakpoint, DebugUnit, FileEncoding, SourcePart } from '../lib/types';
import { contiguous, liveGroups, type TabGroup } from '../lib/tabGroups';
import { notify } from './toasts';
import { useSettings } from './settings';
import type { NewForeignKey, TableDesignerTab } from './ui';

/** Fichier .sql lié à une feuille (Ctrl+S l'écrit sur le disque). */
export interface SheetFile {
  path: string;
  name: string;
  encoding: FileEncoding;
  /** Date de modification connue (ms) : une date plus récente signale un changement ailleurs. */
  modified: number;
}

/** Objet dont une feuille montre le code. */
export interface SheetSource {
  schema: string;
  name: string;
  kind: string;
  /** Spécification ou corps seulement (package, type d'Oracle) ; absent : tout le code. */
  part?: SourcePart;
  /**
   * Empreinte du texte lu dans la base (`digest`) : un texte différent a été modifié ici et
   * n'est jamais remplacé en rouvrant l'objet.
   */
  digest?: string;
}

/** Feuille SQL d'un onglet : texte et position du curseur, mémorisés automatiquement. */
export interface Sheet {
  id: string;
  title: string;
  sql: string;
  /** Feuille ouverte depuis l'arborescence (source d'un objet). */
  source?: SheetSource;
  /**
   * Aperçu (un clic dans l'arborescence) : titre en italique, une seule feuille par onglet,
   * remplacée par l'aperçu suivant ; gardée dès qu'on la modifie, l'exécute, l'enregistre, la
   * renomme ou double-clique sur son onglet.
   */
  preview?: boolean;
  /** Feuille enregistrée liée (Ctrl+S met à jour la même feuille). */
  savedId?: string;
  /** Fichier .sql lié, à la place d'une feuille enregistrée. */
  file?: SheetFile;
  /** Texte au dernier enregistrement : une différence signale des modifications. */
  savedSql?: string;
  /** Sélection (ancre, tête) restaurée à la réouverture. */
  selection?: [number, number];
  /** Dialecte d'une feuille sans connexion (sinon celui de la base). */
  dialect?: Dialect;
  /** Feuille qui affiche un diagramme (à la place de l'éditeur SQL). */
  diagramId?: string;
  /**
   * Feuille qui affiche les dépendances d'un objet (menu « Dépendances… » de l'arborescence), à
   * la place de l'éditeur SQL ; rouverte avec l'espace de travail, relue à l'affichage.
   */
  dependencies?: { object: DbObject };
  /**
   * Feuille qui affiche le concepteur d'une table (« Aller à la définition », « Ouvrir dans un
   * onglet ») ; `rev` change après une exécution pour la relire.
   */
  design?: {
    schema: string;
    table?: string;
    rev?: number;
    /** Clé étrangère tracée sur un diagramme, ajoutée au brouillon (jusqu'à l'exécution). */
    foreignKey?: NewForeignKey;
    /** Onglet ouvert d'abord (relation d'un diagramme : ses clés étrangères). */
    tab?: TableDesignerTab;
  };
  /** Valeurs des paramètres de ses requêtes (`:id`, `@p0`, `?1`…), par nom. */
  params?: Record<string, ParamValue>;
  /** Toutes les lignes des résultats à chaque exécution, sans la limite des réglages. */
  allRows?: boolean;
  /**
   * Feuille « runbook » (`lib/runbook.ts`) : son texte est un document Markdown dont les blocs
   * ```sql s'exécutent cellule par cellule (`RunbookSheet`), à la place de l'éditeur SQL.
   */
  runbook?: boolean;
  /**
   * Feuille du débogueur PL/SQL (Oracle) : l'objet débogué, son unité (corps d'un package),
   * le bloc d'appel et les points d'arrêt, gardés avec l'espace de travail (`DebugSheet`).
   */
  debug?: {
    object: DbObject;
    unit: DebugUnit;
    block: string;
    breakpoints: DebugBreakpoint[];
  };
  /**
   * Feuille « Données » d'une table (« Modifier les données ») : filtres, tri et frise, la
   * grille sur toute la hauteur à la place de l'éditeur (`DataSheet`, `lib/dataView.ts`).
   */
  data?: DataView;
  /**
   * Feuille « Bilan de santé » d'un schéma (`CheckupSheet`, #110) : constats des contrôles, à
   * la place de l'éditeur ; rouverte avec l'espace de travail, relue à l'affichage.
   */
  checkup?: { schema: string };
  /**
   * Feuille « Administration » du serveur (`AdminSheet`, #110) : paramètres, comptes et rôles,
   * à la place de l'éditeur ; une par onglet, sa section gardée avec l'espace de travail.
   */
  admin?: { section: AdminSection };
  /**
   * Feuille « Diagnostic guidé » (`DiagnosisSheet`, #110) : symptôme, lectures choisies par
   * l'IA et diagnostic, à la place de l'éditeur ; le symptôme est gardé, les étapes non.
   */
  diagnosis?: { schema: string; symptom?: string };
  /**
   * Feuille « Modéliser avec l'IA » (`ModelerSheet`, `lib/modeler/`) : demandes et changements
   * proposés, gardés avec l'espace de travail ; la structure de la base est relue.
   */
  modeler?: { schema: string; requests: ModelRequest[] };
}

/** Feuille d'éditeur SQL (pas un diagramme ni un concepteur de table). */
export const isEditorSheet = (
  sheet: Pick<
    Sheet,
    | 'diagramId'
    | 'design'
    | 'dependencies'
    | 'debug'
    | 'data'
    | 'checkup'
    | 'admin'
    | 'diagnosis'
    | 'modeler'
  >,
) =>
  !sheet.diagramId &&
  !sheet.design &&
  !sheet.dependencies &&
  !sheet.debug &&
  !sheet.data &&
  !sheet.checkup &&
  !sheet.admin &&
  !sheet.diagnosis &&
  !sheet.modeler;

/** Côté d'une comparaison de schémas : connexion et schéma. */
export interface CompareSide {
  connectionId: string | null;
  schema?: string;
  /** Dossier de schéma exporté (`lib/schemaFiles.ts`), à la place d'une connexion. */
  folder?: string;
}

/** Réglages d'une comparaison, gardés avec son onglet. */
export interface CompareSettings {
  /** Index, clés étrangères et contraintes CHECK. */
  design: boolean;
  /** Vues, routines, séquences, déclencheurs… et leurs définitions. */
  programmable: boolean;
  /** Données des tables communes, comparées après les schémas. */
  data: boolean;
  ignoreCase: boolean;
  ignoreWhitespace: boolean;
  comments: boolean;
  columnOrder: boolean;
}

export const DEFAULT_COMPARE_SETTINGS: CompareSettings = {
  design: true,
  programmable: true,
  data: false,
  ignoreCase: false,
  ignoreWhitespace: true,
  comments: true,
  columnOrder: false,
};

/** Comparaison de deux schémas (A : la référence, B : la base comparée). */
export interface CompareSetup {
  a: CompareSide;
  b: CompareSide;
  settings: CompareSettings;
}

/**
 * Onglet : une session sur une connexion, avec ses feuilles ; ou, sans connexion
 * (`connectionId` nul), l'onglet « Fichiers » des scripts ouverts pour eux-mêmes, ou une
 * comparaison de schémas (`compare`, sans feuille).
 */
export interface SessionTab {
  id: string;
  connectionId: string | null;
  sheets: Sheet[];
  activeSheet: string;
  /** Numéro de la prochaine « Feuille n ». */
  sheetCounter: number;
  /** Schéma courant choisi dans la barre d'outils (auto-complétion, arborescence). */
  schema?: string;
  /** Onglet de comparaison de schémas : ses deux côtés et ses réglages. */
  compare?: CompareSetup;
  /** Groupe d'onglets (`groups`) ; ses onglets se suivent dans la barre. */
  group?: string;
  /**
   * Onglet « Fichiers de données » (DuckDB en mémoire) : fichiers ouverts, rattachés de nouveau
   * à chaque ouverture de sa session (`lib/dataFileActions.ts`).
   */
  dataFiles?: string[];
  /**
   * Onglet de données (« Fichiers de données » ou atelier) : connexions attachées en lecture
   * seule, attachées de nouveau à chaque ouverture de sa session (`lib/attachActions.ts`).
   */
  attached?: TabAttachment[];
}

interface TabsState {
  tabs: SessionTab[];
  /** Groupes d'onglets (nom, couleur, repli), `lib/tabGroups.ts`. */
  groups: TabGroup[];
  /** Nouveau groupe avec ces onglets ; rend son identifiant. */
  newGroup: (tabIds: string[], name: string, color: string) => string;
  /** Range l'onglet dans un groupe (`null` : hors de tout groupe). */
  setGroup: (tabId: string, groupId: string | null) => void;
  updateGroup: (groupId: string, patch: Partial<Omit<TabGroup, 'id'>>) => void;
  /** Défait le groupe, ses onglets restent ouverts. */
  ungroup: (groupId: string) => void;
  /** Onglet affiché ; `null` : l'accueil (liste des connexions). */
  activeId: string | null;
  /** Ouvre une session sur la connexion (ou active l'onglet existant, sauf `fresh`). */
  open: (connectionId: string, fresh?: boolean) => string;
  /** Onglet « Fichiers » (sans connexion), créé si besoin et affiché. */
  openFilesTab: () => string;
  /** Nouvel onglet de comparaison de schémas, affiché. */
  openCompareTab: (a?: CompareSide, b?: CompareSide) => string;
  /** Modifie les côtés ou les réglages d'une comparaison. */
  updateCompare: (tabId: string, patch: Partial<CompareSetup>) => void;
  /** Déplace une feuille vers un autre onglet (fichier associé à une connexion). */
  moveSheet: (fromTabId: string, sheetId: string, toTabId: string) => void;
  close: (id: string) => void;
  closeOthers: (id: string) => void;
  closeConnection: (connectionId: string) => void;
  activate: (id: string | null) => void;
  /** Onglet suivant / précédent (Ctrl+Tab), accueil compris. */
  cycle: (step: 1 | -1) => void;
  move: (id: string, beforeId: string | null) => void;
  addSheet: (tabId: string, sheet?: Partial<Sheet>) => string;
  closeSheet: (tabId: string, sheetId: string) => void;
  closeOtherSheets: (tabId: string, sheetId: string) => void;
  activateSheet: (tabId: string, sheetId: string) => void;
  updateSheet: (tabId: string, sheetId: string, patch: Partial<Sheet>) => void;
  /** Garde une feuille d'aperçu : le prochain aperçu ne la remplacera pas. */
  pinSheet: (tabId: string, sheetId: string) => void;
  setSchema: (tabId: string, schema: string) => void;
  /** Fichiers de données de l'onglet (liste complète). */
  setDataFiles: (tabId: string, files: string[]) => void;
  setAttached: (tabId: string, attached: TabAttachment[]) => void;
}

/**
 * Écoutes des onglets existants rouverts à la demande de l'utilisateur (`open` : clic sur une
 * connexion de l'accueil, palette, Jump List, « Se connecter »…), pas par simple navigation
 * entre onglets. Astuce React : un abonnement hors du store évite un import circulaire avec
 * `store/sessions.ts`, qui s'y abonne.
 */
const reopenListeners = new Set<(tabId: string) => void>();

/** S'abonne aux onglets existants rouverts par `open` ; rend la fonction qui désabonne. */
export function onTabReopened(listener: (tabId: string) => void): () => void {
  reopenListeners.add(listener);
  return () => reopenListeners.delete(listener);
}

const uid = (prefix: string) =>
  `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const newSheet = (n: number, patch?: Partial<Sheet>): Sheet => ({
  id: uid('s'),
  title: '',
  sql: '',
  ...patch,
  // Titre vide : « Feuille n », traduit à l'affichage.
  ...(patch?.title ? {} : { title: `#${n}` }),
});

const mapTab = (tabs: SessionTab[], id: string, f: (tab: SessionTab) => SessionTab) =>
  tabs.map((tab) => (tab.id === id ? f(tab) : tab));

/** Ancienne clé du stockage local (avant `workspace.json`) : reprise une fois. */
const LEGACY_KEY = 'datanuki.tabs';

/** Espace de travail enregistré par le moteur, lu une fois avant le premier rendu. */
const savedWorkspace = await backend.loadWorkspace().catch(() => null);

let flushWorkspace: () => Promise<void> = async () => {};

/**
 * Enregistre tout de suite les onglets et les feuilles (fermeture de la fenêtre), sans
 * attendre la pause qui suit la frappe.
 */
export const saveWorkspaceNow = () => flushWorkspace();

/**
 * Onglets et feuilles gardés par le moteur (`workspace.json`), pas dans le stockage local de
 * la WebView : limité à quelques Mo, il refusait en silence les gros scripts. Écriture
 * différée (le texte change à chaque frappe) : après une courte pause, en quittant la
 * fenêtre ou en la fermant (`saveWorkspaceNow`). L'état n'est converti en JSON qu'au moment
 * d'écrire : une frappe ne sérialise plus tous les onglets (gros scripts ouverts compris).
 */
function workspaceStorage(delay: number): PersistStorage<unknown> {
  let pending: StorageValue<unknown> | null = null;
  // Texte d'une écriture échouée, réessayée à la modification suivante.
  let failed: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let writing = Promise.resolve();
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    const text = pending ? JSON.stringify(pending) : failed;
    pending = null;
    failed = null;
    if (text === null) return writing;
    writing = writing
      .then(() => backend.saveWorkspace(text))
      .then(() => localStorage.removeItem(LEGACY_KEY))
      .catch((error: unknown) => {
        // Échec d'écriture (disque plein, droits) : réessayé à la modification suivante.
        if (pending === null) failed = text;
        notifyFailure(error);
      });
    return writing;
  };
  flushWorkspace = flush;
  if (typeof window !== 'undefined') {
    window.addEventListener('beforeunload', () => void flush());
    window.addEventListener('blur', () => void flush());
    // Tablette : l'application suspendue peut être fermée par le système sans autre évènement.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void flush();
    });
  }
  return {
    // Lecture synchrone (onglets rouverts dès le premier rendu) : texte lu au chargement du
    // module, sinon celui de l'ancienne version (stockage local).
    getItem: () => {
      if (pending) return pending;
      const text = failed ?? savedWorkspace ?? localStorage.getItem(LEGACY_KEY);
      return text ? (JSON.parse(text) as StorageValue<unknown>) : null;
    },
    setItem: (_key, value) => {
      pending = value;
      if (!timer) timer = setTimeout(() => void flush(), delay);
    },
    removeItem: () => {
      pending = null;
      failed = null;
      localStorage.removeItem(LEGACY_KEY);
    },
  };
}

/** Une seule notification par série d'échecs (chaque frappe en provoquerait une). */
let failureShown = false;
function notifyFailure(error: unknown) {
  if (failureShown) return;
  failureShown = true;
  setTimeout(() => (failureShown = false), 60_000);
  notify.error(t('worksheets.workspaceSaveFailed'), error);
}

export const useTabs = create<TabsState>()(
  persist(
    (set, get) => ({
      tabs: [],
      groups: [],
      activeId: null,

      newGroup(tabIds, name, color) {
        const id = uid('g');
        set((s) => {
          const tabs = s.tabs.map((t) => (tabIds.includes(t.id) ? { ...t, group: id } : t));
          return {
            groups: liveGroups([...s.groups, { id, name, color }], tabs),
            tabs: contiguous(tabs),
          };
        });
        return id;
      },
      setGroup: (tabId, groupId) =>
        set((s) => {
          const tabs = mapTab(s.tabs, tabId, (t) => ({ ...t, group: groupId ?? undefined }));
          return { tabs: contiguous(tabs), groups: liveGroups(s.groups, tabs) };
        }),
      updateGroup: (groupId, patch) =>
        set((s) => ({ groups: s.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) })),
      ungroup: (groupId) =>
        set((s) => ({
          groups: s.groups.filter((g) => g.id !== groupId),
          tabs: s.tabs.map((t) => (t.group === groupId ? { ...t, group: undefined } : t)),
        })),

      open(connectionId, fresh = false) {
        const existing = !fresh && get().tabs.find((t) => t.connectionId === connectionId);
        if (existing) {
          set({ activeId: existing.id });
          for (const listener of reopenListeners) listener(existing.id);
          return existing.id;
        }
        const sheet = newSheet(1);
        const tab: SessionTab = {
          id: uid('t'),
          connectionId,
          sheets: [sheet],
          activeSheet: sheet.id,
          sheetCounter: 2,
        };
        set((s) => {
          // Nouvel onglet juste après l'onglet actif, sinon à la fin.
          const index = s.tabs.findIndex((t) => t.id === s.activeId);
          const tabs = s.tabs.slice();
          tabs.splice(index < 0 ? tabs.length : index + 1, 0, tab);
          return { tabs, activeId: tab.id };
        });
        return tab.id;
      },

      openFilesTab() {
        const existing = get().tabs.find((t) => t.connectionId === null && !t.compare);
        if (existing) {
          set({ activeId: existing.id });
          return existing.id;
        }
        const sheet = newSheet(1, { dialect: 'sql' });
        const tab: SessionTab = {
          id: uid('t'),
          connectionId: null,
          sheets: [sheet],
          activeSheet: sheet.id,
          sheetCounter: 2,
        };
        // Toujours en tête : il ne dépend d'aucune base.
        set((s) => ({ tabs: [tab, ...s.tabs], activeId: tab.id }));
        return tab.id;
      },

      openCompareTab(a = { connectionId: null }, b = { connectionId: null }) {
        const tab: SessionTab = {
          id: uid('t'),
          connectionId: null,
          sheets: [],
          activeSheet: '',
          sheetCounter: 1,
          compare: { a, b, settings: DEFAULT_COMPARE_SETTINGS },
        };
        set((s) => {
          const index = s.tabs.findIndex((t) => t.id === s.activeId);
          const tabs = s.tabs.slice();
          tabs.splice(index < 0 ? tabs.length : index + 1, 0, tab);
          return { tabs, activeId: tab.id };
        });
        return tab.id;
      },

      updateCompare(tabId, patch) {
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) =>
            t.compare ? { ...t, compare: { ...t.compare, ...patch } } : t,
          ),
        }));
      },

      moveSheet(fromTabId, sheetId, toTabId) {
        const sheet = get()
          .tabs.find((t) => t.id === fromTabId)
          ?.sheets.find((s) => s.id === sheetId);
        if (!sheet || fromTabId === toTabId) return;
        set((s) => ({
          tabs: mapTab(
            mapTab(s.tabs, toTabId, (t) => {
              // La feuille vide d'un onglet tout juste ouvert est remplacée.
              const blank =
                t.sheets.length === 1 &&
                !t.sheets[0].sql.trim() &&
                !t.sheets[0].file &&
                !t.sheets[0].savedId;
              const sheets = blank ? [] : t.sheets.slice();
              const index = sheets.findIndex((x) => x.id === t.activeSheet);
              sheets.splice(index + 1, 0, { ...sheet, preview: false });
              return { ...t, sheets, activeSheet: sheet.id };
            }),
            fromTabId,
            (t) => {
              const index = t.sheets.findIndex((x) => x.id === sheetId);
              const sheets = t.sheets.filter((x) => x.id !== sheetId);
              if (sheets.length === 0)
                sheets.push(newSheet(1, t.connectionId ? undefined : { dialect: 'sql' }));
              const activeSheet =
                t.activeSheet === sheetId
                  ? (sheets[index] ?? sheets[index - 1] ?? sheets[0]).id
                  : t.activeSheet;
              return { ...t, sheets, activeSheet };
            },
          ),
          activeId: toTabId,
        }));
      },

      close(id) {
        set((s) => {
          const index = s.tabs.findIndex((t) => t.id === id);
          if (index < 0) return s;
          const tabs = s.tabs.filter((t) => t.id !== id);
          const activeId =
            s.activeId === id ? (tabs[index]?.id ?? tabs[index - 1]?.id ?? null) : s.activeId;
          return { tabs, activeId };
        });
      },

      closeOthers: (id) => set((s) => ({ tabs: s.tabs.filter((t) => t.id === id), activeId: id })),

      closeConnection(connectionId) {
        for (const tab of get().tabs.filter((t) => t.connectionId === connectionId)) {
          get().close(tab.id);
        }
      },

      activate: (activeId) => set({ activeId }),

      cycle(step) {
        const { tabs, activeId } = get();
        const order: (string | null)[] = [null, ...tabs.map((t) => t.id)];
        const index = order.indexOf(activeId);
        set({ activeId: order[(index + step + order.length) % order.length] });
      },

      move: (id, beforeId) =>
        set((s) => {
          const tab = s.tabs.find((t) => t.id === id);
          if (!tab || id === beforeId) return s;
          const rest = s.tabs.filter((t) => t.id !== id);
          const found = beforeId === null ? rest.length : rest.findIndex((t) => t.id === beforeId);
          const index = found < 0 ? rest.length : found;
          // Déposé entre deux onglets d'un groupe : il y entre ; hors de son groupe : il en sort.
          const before = rest[index - 1]?.group;
          const after = rest[index]?.group;
          const group =
            before && before === after
              ? before
              : tab.group && (before === tab.group || after === tab.group)
                ? tab.group
                : undefined;
          rest.splice(index, 0, { ...tab, group });
          return { tabs: contiguous(rest), groups: liveGroups(s.groups, rest) };
        }),

      addSheet(tabId, patch) {
        const tab = get().tabs.find((t) => t.id === tabId);
        if (!tab) return '';
        // Feuille de l'onglet « Fichiers » : SQL standard tant qu'on ne choisit pas.
        const sheet = newSheet(
          tab.sheetCounter,
          tab.connectionId ? patch : { dialect: 'sql', ...patch },
        );
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => {
            // Nouvelle feuille juste après la feuille active.
            const index = t.sheets.findIndex((x) => x.id === t.activeSheet);
            const sheets = t.sheets.slice();
            sheets.splice(index + 1, 0, sheet);
            return { ...t, sheets, activeSheet: sheet.id, sheetCounter: t.sheetCounter + 1 };
          }),
        }));
        return sheet.id;
      },

      closeSheet: (tabId, sheetId) =>
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => {
            const index = t.sheets.findIndex((x) => x.id === sheetId);
            let sheets = t.sheets.filter((x) => x.id !== sheetId);
            let counter = t.sheetCounter;
            // Toujours au moins une feuille.
            if (sheets.length === 0)
              sheets = [newSheet((counter = 1), t.connectionId ? undefined : { dialect: 'sql' })];
            if (sheets.length === 1 && !sheets[0].sql && !sheets[0].source) counter = 2;
            const activeSheet =
              t.activeSheet === sheetId
                ? (sheets[index] ?? sheets[index - 1] ?? sheets[0]).id
                : t.activeSheet;
            return { ...t, sheets, activeSheet, sheetCounter: Math.max(counter, 2) };
          }),
        })),

      closeOtherSheets: (tabId, sheetId) =>
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => ({
            ...t,
            sheets: t.sheets.filter((x) => x.id === sheetId),
            activeSheet: sheetId,
          })),
        })),

      activateSheet: (tabId, sheetId) =>
        set((s) => ({ tabs: mapTab(s.tabs, tabId, (t) => ({ ...t, activeSheet: sheetId })) })),

      updateSheet: (tabId, sheetId, patch) =>
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => ({
            ...t,
            sheets: t.sheets.map((x) => (x.id === sheetId ? { ...x, ...patch } : x)),
          })),
        })),

      pinSheet(tabId, sheetId) {
        // Sans effet (ni nouveau rendu) pour une feuille déjà gardée.
        const sheet = get()
          .tabs.find((t) => t.id === tabId)
          ?.sheets.find((x) => x.id === sheetId);
        if (sheet?.preview) get().updateSheet(tabId, sheetId, { preview: false });
      },

      setSchema: (tabId, schema) =>
        set((s) => ({ tabs: mapTab(s.tabs, tabId, (t) => ({ ...t, schema })) })),
      setDataFiles: (tabId, files) =>
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => ({
            ...t,
            dataFiles: files.length ? files : undefined,
          })),
        })),
      setAttached: (tabId, attached) =>
        set((s) => ({
          tabs: mapTab(s.tabs, tabId, (t) => ({
            ...t,
            attached: attached.length ? attached : undefined,
          })),
        })),
    }),
    {
      name: LEGACY_KEY,
      version: 1,
      storage: workspaceStorage(400) as PersistStorage<TabsState>,
    },
  ),
);

export const tabById = (id: string) => useTabs.getState().tabs.find((t) => t.id === id);

// Lancement sur l'accueil (réglage par défaut) : les onglets restaurés restent dans la barre,
// aucun n'est affiché ; chacun est chargé (éditeurs, arborescence) et connecté à sa première
// visite (`App`, `ConnectionWorkspace`). Beaucoup d'onglets ne ralentissent plus l'ouverture.
function startOnHome() {
  if (useSettings.getState().startPage === 'home' && useTabs.getState().activeId !== null)
    useTabs.setState({ activeId: null });
}
if (useTabs.persist.hasHydrated()) startOnHome();
else useTabs.persist.onFinishHydration(startOnHome);

// Onglets fermés : les groupes restés vides disparaissent.
useTabs.subscribe((state, previous) => {
  if (state.tabs === previous.tabs) return;
  const live = liveGroups(state.groups, state.tabs);
  if (live.length !== state.groups.length) useTabs.setState({ groups: live });
});
/**
 * Feuille vue par la structure de l'onglet (onglets des feuilles, panneaux) : sans son texte ni
 * sa sélection, qui changent à chaque frappe, mais avec ce qui s'en déduit pour l'affichage.
 */
export type SheetShape = Omit<Sheet, 'sql' | 'selection'> & {
  /** Modifiée depuis son enregistrement (liée à une feuille enregistrée ou à un fichier). */
  dirty: boolean;
};

/** Onglet sans le texte de ses feuilles (voir `useTabShape`). */
export type TabShape = Omit<SessionTab, 'sheets'> & { sheets: SheetShape[] };

const shapeOfSheet = ({ sql, selection: _selection, ...rest }: Sheet): SheetShape => ({
  ...rest,
  dirty: (!!rest.savedId || !!rest.file) && sql !== rest.savedSql,
});

/** Mêmes valeurs, champ par champ (les objets imbriqués sont comparés par référence). */
function sameFields(a: object, b: object) {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/** Deux formes d'onglet identiques (même structure, mêmes feuilles et états). */
export function sameTabShape(a: TabShape | undefined, b: TabShape | undefined) {
  if (!a || !b) return a === b;
  const { sheets: sa, ...ra } = a;
  const { sheets: sb, ...rb } = b;
  return sameFields(ra, rb) && sa.length === sb.length && sa.every((s, i) => sameFields(s, sb[i]));
}

/** Forme d'un onglet (sans le texte des feuilles). */
export function tabShape(tab: SessionTab | undefined): TabShape | undefined {
  return tab && { ...tab, sheets: tab.sheets.map(shapeOfSheet) };
}

/**
 * Onglet sans le texte de ses feuilles : le composant n'est pas redessiné à chaque frappe
 * dans l'éditeur, seulement quand la structure change (feuille ajoutée, renommée, active,
 * modifiée ou enregistrée, schéma…). Astuce React : le sélecteur rend le même objet tant que
 * le résultat est égal (comme `useShallow`), et `useSyncExternalStore` (dans zustand) ne
 * redessine alors rien.
 */
export function useTabShape(tabId: string): TabShape | undefined {
  const last = useRef<TabShape | undefined>(undefined);
  return useTabs((s) => {
    const next = tabShape(s.tabs.find((t) => t.id === tabId));
    if (sameTabShape(last.current, next)) return last.current;
    last.current = next;
    return next;
  });
}

/** Une feuille d'un onglet, texte compris (son éditeur, le panneau des paramètres). */
export const useSheet = (tabId: string, sheetId: string) =>
  useTabs((s) => s.tabs.find((t) => t.id === tabId)?.sheets.find((x) => x.id === sheetId));

/** Texte d'une feuille au moment de l'appel (menus, actions : jamais un texte périmé). */
export const sheetText = (tabId: string, sheetId: string) =>
  tabById(tabId)?.sheets.find((x) => x.id === sheetId)?.sql ?? '';

/**
 * Valeur déduite d'une feuille (une sélection non vide, un nombre de lignes…) : le composant
 * n'est redessiné que quand cette valeur change, pas à chaque frappe.
 */
export function useSheetValue<T>(tabId: string, sheetId: string, read: (sheet: Sheet) => T) {
  return useTabs((s) => {
    const sheet = s.tabs.find((t) => t.id === tabId)?.sheets.find((x) => x.id === sheetId);
    return sheet ? read(sheet) : undefined;
  });
}
