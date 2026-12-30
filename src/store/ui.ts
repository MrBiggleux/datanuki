import { create } from 'zustand';
import type { FirewallBlock } from '../lib/azureFirewall';
import type { ComparedResult } from './resultCompare';
import type { Dialect } from '../lib/sql/dialect';
import type { ParamValue } from '../lib/sql/params';
import type { EditTarget } from '../lib/gridEdit';
import type { ExportSource } from '../lib/exportActions';
import type { CopyOrigin } from '../lib/tableCopyActions';
import type { SubsetOrigin } from '../lib/subsetActions';
import type { MultiTarget } from '../lib/multiRun';
import type {
  ColumnMeta,
  DbObject,
  ObjectKind,
  Provider,
  Row,
  SavedConnection,
  SchemaInfo,
  Snippet,
  ValueKind,
} from '../lib/types';

/** Sections de la fenêtre des réglages. */
export type SettingsSection =
  | 'appearance'
  | 'editor'
  | 'results'
  | 'connections'
  | 'oracle'
  | 'keyboard'
  | 'ai'
  | 'transfer'
  | 'about';

/** Fenêtres de dialogue (une seule à la fois). */
export type Dialog =
  | {
      kind: 'connection';
      connection?: SavedConnection;
      /** Ouvrir après enregistrement. */ open?: boolean;
      /** Dossier d'une nouvelle connexion (créée depuis le menu d'un dossier). */
      folder?: string;
    }
  | { kind: 'settings'; section?: SettingsSection }
  /** Import des connexions d'autres outils (SQL Developer, DBeaver…). */
  | { kind: 'import-connections' }
  /** Partage chiffré d'une ou plusieurs connexions (texte, QR code, fichier). */
  | { kind: 'share-connections'; connections: SavedConnection[] }
  /** Visionneuse d'une valeur binaire d'un résultat (ligne et colonne du résultat). */
  | {
      kind: 'blob';
      resultId: string;
      row: number;
      column: number;
      columnName: string;
      typeName: string;
      /** Nom de fichier lu dans une colonne voisine. */
      fileName?: string;
    }
  /** Import de connexions partagées ; `text` : texte déjà collé. */
  | { kind: 'import-share'; text?: string }
  /** Collection d'équipe ; `publish` : connexions à y publier, cochées d'avance. */
  | { kind: 'collection'; publish?: string[] }
  /** Nouvelle base (fichier, ou base d'un serveur connu), rangée dans `folder`. */
  | { kind: 'new-database'; folder?: string }
  /** Vérification des connexions : celles d'un dossier, une seule, ou toutes (`ids` absent). */
  | { kind: 'check-connections'; ids?: string[] }
  /** Le même script sur les bases d'un dossier ou d'une étiquette (`MultiRunDialog`). */
  | { kind: 'multi-run'; sql: string; target?: MultiTarget | null; dir?: string | null }
  /** Schémas affichés d'une connexion, choisis parmi `schemas` (tous ceux de la base). */
  | { kind: 'schema-filter'; connectionId: string; schemas: SchemaInfo[] }
  | {
      kind: 'prompt';
      title: string;
      label: string;
      value: string;
      confirm: string;
      /** Autre choix, à gauche des boutons (« Fichier .sql… ») : ferme la saisie. */
      alternative?: { label: string; onSelect: () => void };
      /** Valeur gardée telle quelle, vide permise (variable de substitution). */
      raw?: boolean;
      /** Suggestions (dossiers existants…) : champ avec liste. */
      suggestions?: string[];
      /** Distingue deux saisies successives identiques (état du champ remis à zéro). */
      nonce: number;
      resolve: (value: string | null) => void;
    }
  | {
      /** Concepteur de vue : `view` absente pour une nouvelle vue. */
      kind: 'view';
      tabId: string;
      schema: string;
      view?: string;
    }
  | { kind: 'routine'; tabId: string; routine: DbObject }
  /** Import d'un fichier (CSV, classeur) dans une table. */
  | { kind: 'import-data'; tabId: string; schema: string; table: string; path: string }
  /** Export d'un résultat ou d'une table : format, lignes lues ou toutes, options. */
  | { kind: 'export'; source: ExportSource }
  /** Copie de tables ou d'un résultat vers une autre connexion. */
  | { kind: 'copy-tables'; tabId: string; origin: CopyOrigin }
  /** Extraction de lignes liées, anonymisées. */
  | { kind: 'subset'; tabId: string; origin: SubsetOrigin }
  /** Snippet créé ou modifié ; `connectionId` : connexion de l'onglet (portée possible). */
  | { kind: 'snippet'; snippet: Snippet; connectionId: string | null; tabId?: string }
  /** Deux résultats de requête comparés (A retenu, B celui de l'onglet). */
  | { kind: 'compare-results'; a: ComparedResult; b: ComparedResult }
  /** Règle de pare-feu Azure pour une connexion refusée (`tabId` : session à rouvrir). */
  | { kind: 'azure-firewall'; connectionId: string; tabId?: string; block: FirewallBlock }
  /** Prérequis du poste (Oracle Instant Client, libaio, trousseau, Azure CLI). */
  | { kind: 'prerequisites' }
  /** Mise à jour trouvée : notes, téléchargement, installation (`UpdateDialog`). */
  | { kind: 'update' }
  /** Composants tiers livrés et leurs notices (`LicensesDialog`), depuis Réglages › À propos. */
  | { kind: 'licenses' }
  /** Versions successives d'une ligne (voyage dans le temps). */
  | { kind: 'row-history'; tabId: string; target: EditTarget; metas: ColumnMeta[]; row: Row }
  /** Journal des modifications d'une table (feuille « Données »). */
  | { kind: 'edit-journal'; tabId: string; connectionId: string; table: string }
  /** Requête d'un résultat relue à un instant passé, comparée au résultat actuel. */
  | { kind: 'past-compare'; tabId: string; provider: Provider; current: ComparedResult }
  | { kind: 'grid-format'; column: string; columnKind: ValueKind; connectionId: string | null }
  /** Dépendances d'un objet ; `drop` : ouverte pour le supprimer. */
  | { kind: 'dependencies'; tabId: string; object: DbObject; drop?: boolean }
  /** Assistant « Préparer les tests » (Oracle) : utPLSQL et schéma de tests de l'onglet. */
  | { kind: 'utplsql-setup'; tabId: string }
  /** Export d'un schéma en fichiers (dossier, tables de données de référence). */
  | { kind: 'schema-export'; tabId: string; schema: string }
  /** Bases attachées à un onglet de données (DuckDB, issue #15). */
  | { kind: 'attach-database'; tabId: string }
  /** Objets invalides d'un schéma (Oracle), à recompiler. */
  | {
      kind: 'invalid-objects';
      tabId: string;
      schema: string;
      kinds?: ObjectKind[];
      /** Ces objets seulement (`sorte|nom`), choisis par le filtre de l'arborescence. */
      only?: string[];
      autoRun?: boolean;
    }
  | {
      /** Commentaires proposés par l'IA : tables et vues du schéma (ou `object` seul). */
      kind: 'comments';
      tabId: string;
      schema: string;
      object?: string;
    }
  | {
      /** Modèle Entity Framework : tables du diagramme `diagramId`, sinon du schéma. */
      kind: 'edmx';
      tabId: string;
      schema: string;
      diagramId?: string;
    }
  | {
      kind: 'pick-connection';
      title: string;
      message: string;
      resolve: (connectionId: string | null) => void;
    }
  | {
      /** Choix parmi quelques possibilités (sous-diagramme d'un EDMX…). */
      kind: 'choose';
      title: string;
      message: string;
      choices: Choice[];
      /** Libellé du bouton qui renonce (par défaut « Annuler »). */
      cancel?: string;
      /** Choix qui engage des données (icône d'avertissement). */
      warning?: boolean;
      resolve: (value: string | null) => void;
    }
  | {
      kind: 'password';
      connection: SavedConnection;
      resolve: (answer: { password: string; remember: boolean } | null) => void;
    }
  | {
      /** Valeurs des paramètres d'une instruction (`:id`, `@p0`, `?`…) avant l'exécution. */
      kind: 'parameters';
      /** Onglet de l'instruction : sa session lit les listes de choix des clés. */
      tabId?: string;
      sql: string;
      names: string[];
      values: Record<string, ParamValue>;
      resolve: (values: Record<string, ParamValue> | null) => void;
    };

/** Demande de confirmation, affichée par-dessus le dialogue éventuellement ouvert. */
export interface Confirmation {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
  /** Script exécuté à la confirmation, affiché sous le message. */
  script?: { dialect: Dialect; statements: string[]; warnings?: string[] };
  onConfirm: () => void | Promise<void>;
  /** Renoncement (Annuler, Échap, fermeture). */
  onCancel?: () => void;
}

interface UiState {
  dialog: Dialog | null;
  confirmation: Confirmation | null;
  open: (dialog: Dialog) => void;
  close: () => void;
  closeConfirmation: () => void;
}

export const useUi = create<UiState>()((set) => ({
  dialog: null,
  confirmation: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
  closeConfirmation: () => set({ confirmation: null }),
}));

export const confirm = (confirmation: Confirmation) => useUi.setState({ confirmation });

/** Demande le mot de passe d'une connexion ; `null` si l'utilisateur renonce. */
export const askPassword = (connection: SavedConnection) =>
  new Promise<{ password: string; remember: boolean } | null>((resolve) =>
    useUi.getState().open({ kind: 'password', connection, resolve }),
  );

/** Demande les valeurs des paramètres d'une instruction ; `null` si l'utilisateur renonce. */
export const askParameters = (prompt: {
  tabId?: string;
  sql: string;
  names: string[];
  values: Record<string, ParamValue>;
}) =>
  new Promise<Record<string, ParamValue> | null>((resolve) =>
    useUi.getState().open({ kind: 'parameters', ...prompt, resolve }),
  );

let prompts = 0;

/** Demande un texte (nom d'une feuille…) ; `null` si l'utilisateur renonce. */
export const askText = (prompt: {
  title: string;
  label: string;
  value: string;
  confirm: string;
  alternative?: { label: string; onSelect: () => void };
  raw?: boolean;
  suggestions?: string[];
}) =>
  new Promise<string | null>((resolve) =>
    useUi.getState().open({ kind: 'prompt', ...prompt, nonce: ++prompts, resolve }),
  );

/** Possibilité proposée par `askChoice`. */
export interface Choice {
  value: string;
  label: string;
  detail?: string;
}

/** Demande de choisir une possibilité ; `null` si l'utilisateur renonce. */
export const askChoice = (prompt: {
  title: string;
  message: string;
  choices: Choice[];
  cancel?: string;
  warning?: boolean;
}) =>
  new Promise<string | null>((resolve) =>
    useUi.getState().open({ kind: 'choose', ...prompt, resolve }),
  );

/** Demande une connexion (fichiers ouverts depuis l'accueil) ; `null` si l'utilisateur renonce. */
export const askConnection = (prompt: { title: string; message: string }) =>
  new Promise<string | null>((resolve) =>
    useUi.getState().open({ kind: 'pick-connection', ...prompt, resolve }),
  );

/** Onglets du concepteur de table. */
export type TableDesignerTab = 'columns' | 'indexes' | 'foreign-keys' | 'checks' | 'triggers';

/** Clé étrangère proposée au concepteur de table (colonnes de la table → table référencée). */
export interface NewForeignKey {
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
}
