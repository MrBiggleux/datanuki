// Contenu d'un EDMX (colonnes, clés étrangères) attendu par un diagramme créé depuis ce
// fichier : affiché aussitôt, puis comparé à la base (tables et colonnes absentes signalées).
// Gardé pour la session, et remplacé quand l'EDMX est relu ou mis à jour (diagramme ouvert
// revérifié aussitôt) ; à la réouverture de l'application, le diagramme lit la base seule.

import { create } from 'zustand';
import type { ColumnInfo, Relation } from './types';

export interface DiagramPreview {
  /** Colonnes attendues, par table (« schéma.nom »). */
  columns: Record<string, ColumnInfo[]>;
  relations: Relation[];
}

const usePreviews = create<{ byId: Record<string, DiagramPreview> }>(() => ({ byId: {} }));

export const setDiagramPreview = (diagramId: string, preview: DiagramPreview) =>
  usePreviews.setState((s) => ({ byId: { ...s.byId, [diagramId]: preview } }));

export const diagramPreview = (diagramId: string) => usePreviews.getState().byId[diagramId];

/** Aperçu d'un diagramme, suivi (astuce React : sélecteur zustand, rendu à chaque mise à jour). */
export const useDiagramPreview = (diagramId: string): DiagramPreview | undefined =>
  usePreviews((s) => s.byId[diagramId]);
