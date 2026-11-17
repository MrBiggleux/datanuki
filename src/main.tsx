import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorLogging } from './lib/appLog';
import { initRenderEnv } from './lib/renderMode';
import './styles/themes.css';
import './styles/app.css';
import './styles/dialogs.css';
import './styles/home.css';
import './styles/workspace.css';
import './styles/compare.css';
import './styles/help.css';

// Erreurs non rattrapées : journal de l'application et centre de notifications.
installErrorLogging();

// Rendu sans carte graphique ou session à distance : affichage allégé en automatique
// (lib/renderMode.ts), détecté avant le premier rendu.
initRenderEnv();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
