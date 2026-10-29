import { AnimatePresence, motion } from 'motion/react';
import { FileInput } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DragGhost } from './components/DragGhost';
import { ContextMenu } from './components/Menu';
import { Dialogs } from './components/dialogs/Dialogs';
import { HelpDialog } from './components/help/HelpDialog';
import { TourDialog } from './components/help/TourDialog';
import { Home } from './components/home/Home';
import { TabStrip } from './components/TabStrip';
import { Toasts } from './components/Toasts';
import { Workspace } from './components/workspace/Workspace';
import { CompareView } from './components/compare/CompareView';
import { useShortcuts } from './hooks/useShortcuts';
import { useAnimations, useTheme } from './hooks/useTheme';
import { languageInfo, useT } from './i18n';
import { backend } from './lib/backend';
import { checkChangedFiles, openFiles } from './lib/fileActions';
import { useConnections } from './store/connections';
import { useSettings } from './store/settings';
import { saveWorkspaceNow, useTabs } from './store/tabs';
import { useSnippets } from './store/snippets';
import { useWorksheets } from './store/worksheets';
import { useDiagrams } from './store/diagrams';
import { confirmQuit, pendingTabs } from './lib/transactions';
import { startAutoSave } from './lib/autoSave';
import { useHelp } from './store/help';
import { useOnboarding } from './store/onboarding';

export function App() {
  useTheme();
  useShortcuts();
  const animations = useAnimations();
  const { tabs, activeId } = useTabs();
  const loaded = useConnections((s) => s.loaded);
  const language = useSettings((s) => s.language);
  const t = useT();
  const [dropping, setDropping] = useState(false);
  const helpOpen = useHelp((s) => s.open);
  const tourOpen = useOnboarding((s) => s.tourOpen);

  // Langue du document : lecteurs d'écran, césure.
  useEffect(() => {
    document.documentElement.lang = languageInfo(language).locale;
  }, [language]);

  useEffect(() => {
    // Prise en main après l'installation, notes de version après une mise à jour.
    useOnboarding.getState().greet();
    void useConnections.getState().load();
    void useWorksheets.getState().load();
    void useSnippets.getState().load();
    void useDiagrams.getState().load();
  }, []);

  // Fichiers .sql déposés sur la fenêtre ; au retour sur la fenêtre, fichiers modifiés ailleurs.
  // Astuce React : la fonction renvoyée par l'effet le défait (désabonnement au démontage).
  useEffect(() => {
    const stop = backend.onSqlFilesDropped((files) => openFiles(files), setDropping);
    // Fermer la fenêtre avec des modifications non validées : les valider ou les annuler.
    // Les feuilles sont enregistrées avant que la fenêtre ne se ferme.
    const stopClose = backend.onCloseRequested(
      async () => {
        const quit = await confirmQuit();
        if (quit) await saveWorkspaceNow();
        return quit;
      },
      () => pendingTabs().length > 0,
    );
    const stopAutoSave = startAutoSave();
    const onFocus = () => void checkChangedFiles();
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      stopClose();
      stopAutoSave();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return (
    <div className="app">
      <TabStrip />
      <main className="app-main">
        <AnimatePresence initial={false}>
          {activeId === null && (
            <motion.div
              key="home"
              className="page"
              initial={animations ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={animations ? { opacity: 0 } : undefined}
              transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <Home />
            </motion.div>
          )}
        </AnimatePresence>
        {/* Les espaces de travail restent montés (éditeurs, résultats) : seul l'actif est visible. */}
        {loaded &&
          tabs.map((tab) => (
            <div key={tab.id} className="page" hidden={tab.id !== activeId}>
              {tab.compare ? (
                <CompareView tab={tab} active={tab.id === activeId} />
              ) : (
                <Workspace tab={tab} active={tab.id === activeId} />
              )}
            </div>
          ))}
      </main>
      <AnimatePresence>
        {dropping && (
          <motion.div
            className="drop-overlay"
            initial={animations ? { opacity: 0 } : false}
            animate={{ opacity: 1 }}
            exit={animations ? { opacity: 0 } : undefined}
            transition={{ duration: 0.12 }}
          >
            <motion.div
              className="drop-card"
              initial={animations ? { scale: 0.94, y: 6 } : false}
              animate={{ scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            >
              <FileInput size={30} />
              <span>{t('files.dropHint')}</span>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      <Dialogs />
      {helpOpen && <HelpDialog />}
      {tourOpen && <TourDialog />}
      <ContextMenu />
      <DragGhost />
      <Toasts />
    </div>
  );
}
