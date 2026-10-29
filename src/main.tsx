import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installErrorLogging } from './lib/appLog';
import './styles/themes.css';
import './styles/app.css';
import './styles/dialogs.css';
import './styles/home.css';
import './styles/workspace.css';
import './styles/compare.css';
import './styles/help.css';

// Erreurs non rattrapées : journal de l'application et centre de notifications.
installErrorLogging();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
