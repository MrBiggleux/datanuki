// Système hôte, dit par le moteur (`display.rs`, `cfg!(mobile)`) : sur une tablette, ce qui ne peut
// pas marcher est retiré de l'interface plutôt que proposé pour échouer (docs/TABLET.md) : terminal,
// dossiers (iOS n'en laisse pas choisir), outils en ligne de commande (Azure CLI, Copilot CLI),
// client Oracle, mises à jour. À ne pas confondre avec l'affichage tactile (`useTouch`).

import { create } from 'zustand';

export const usePlatform = create<{ mobile: boolean }>(() => ({ mobile: false }));

export const useMobile = () => usePlatform((s) => s.mobile);

/** Hors de React (menus construits à l'ouverture, palette). */
export const isMobile = () => usePlatform.getState().mobile;
