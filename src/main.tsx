import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorLogging } from './lib/appLog';
import { backend } from './lib/backend';
import { useSettings } from './store/settings';
import { startWatches } from './lib/watchActions';
import { startLauncher } from './lib/launcherActions';
import { startUpdateChecks } from './lib/updateActions';
import { initRenderEnv } from './lib/renderMode';
import './styles/themes.css';
import './styles/app.css';
import './styles/dialogs.css';
import './styles/home.css';
import './styles/workspace.css';
import './styles/compare.css';
import './styles/help.css';
// Saisons et fêtes (kit @bestiaire/seasons) : ciel animé et accessoire du logo.
import './styles/touch.css';
import '../vendor/bestiaire/packages/seasons/src/seasons.css';

// Erreurs non rattrapées : journal de l'application et centre de notifications.
installErrorLogging();

// Dossier d'Oracle Instant Client donné au moteur avant tout rendu : un onglet restauré peut
// ouvrir sa connexion Oracle dès son premier affichage (l'effet d'`App` passe après).
void backend
  .setOracleClientDirectory(useSettings.getState().oracleClientDirectory.trim() || null)
  .catch(() => {});

// Rendu sans carte graphique ou session à distance : affichage allégé en automatique
// (lib/renderMode.ts), détecté avant le premier rendu.
initRenderEnv();

// Requêtes surveillées : vérification des échéances en arrière-plan (lib/watchActions.ts).
startWatches();

// Jump List (Windows) et menu du Dock (macOS) : tâches, connexions épinglées et récentes
// (lib/launcherActions.ts) ; action du lancement exécutée une fois l'application prête.
startLauncher();

// Mises à jour depuis les releases GitHub : recherche peu après le lancement, puis toutes les
// six heures (lib/updateActions.ts).
startUpdateChecks();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
