// Contenu d'un EDMX (colonnes, clés étrangères) attendu par un diagramme créé depuis ce
// fichier : affiché aussitôt, puis comparé à la base (tables et colonnes absentes signalées).
// Gardé pour la session ; à la réouverture, le diagramme lit la base seule.

import type { ColumnInfo, Relation } from './types';

export interface DiagramPreview {
  /** Colonnes attendues, par table (« schéma.nom »). */
  columns: Record<string, ColumnInfo[]>;
  relations: Relation[];
}

const previews = new Map<string, DiagramPreview>();

export const setDiagramPreview = (diagramId: string, preview: DiagramPreview) =>
  previews.set(diagramId, preview);

export const diagramPreview = (diagramId: string) => previews.get(diagramId);
