import { create } from 'zustand';
import type { Dialect } from '../lib/sql/dialect';
import type { DbObject, SavedConnection } from '../lib/types';

/** Fenêtres de dialogue (une seule à la fois). */
export type Dialog =
  | {
      kind: 'connection';
      connection?: SavedConnection;
      /** Ouvrir après enregistrement. */ open?: boolean;
    }
  | { kind: 'settings' }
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
      /** Distingue deux saisies successives identiques (état du champ remis à zéro). */
      nonce: number;
      resolve: (value: string | null) => void;
    }
  | {
      /** Concepteur de table : `table` absente pour une nouvelle table. */
      kind: 'table';
      tabId: string;
      schema: string;
      table?: string;
      /** Clé étrangère à ajouter (tracée sur un diagramme) : ouvre l'onglet des clés. */
      foreignKey?: NewForeignKey;
      /** Onglet ouvert d'abord (relation d'un diagramme : ses clés étrangères). */
      tab?: TableDesignerTab;
    }
  | {
      /** Concepteur de vue : `view` absente pour une nouvelle vue. */
      kind: 'view';
      tabId: string;
      schema: string;
      view?: string;
    }
  | { kind: 'routine'; tabId: string; routine: DbObject }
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

let prompts = 0;

/** Demande un texte (nom d'une feuille…) ; `null` si l'utilisateur renonce. */
export const askText = (prompt: {
  title: string;
  label: string;
  value: string;
  confirm: string;
  alternative?: { label: string; onSelect: () => void };
  raw?: boolean;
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
export type TableDesignerTab = 'columns' | 'indexes' | 'foreign-keys' | 'checks';

/** Clé étrangère proposée au concepteur de table (colonnes de la table → table référencée). */
export interface NewForeignKey {
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
}
