import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { FileInput, TriangleAlert, X } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { DragGhost } from './components/DragGhost';
import { KeyBar } from './components/KeyBar';
import { ContextMenu } from './components/Menu';
import { Dialogs } from './components/dialogs/Dialogs';
import { CommandPalette } from './components/CommandPalette';
import { HelpDialog } from './components/help/HelpDialog';
import { TourDialog } from './components/help/TourDialog';
import { Home } from './components/home/Home';
import { TabStrip } from './components/TabStrip';
import { Toasts } from './components/Toasts';
import { SeasonalLayer } from './components/seasons/SeasonalLayer';
import { Workspace } from './components/workspace/Workspace';
import { CompareView } from './components/compare/CompareView';
import { useShortcuts } from './hooks/useShortcuts';
import { useAnimations, useLiteMode, useTheme } from './hooks/useTheme';
import { useDrawers } from './hooks/useTouch';
import { languageInfo, useT } from './i18n';
import { backend } from './lib/backend';
import { openDataFiles } from './lib/dataFileActions';
import { checkChangedFiles, openFiles } from './lib/fileActions';
import { useConnections } from './store/connections';
import { useSettings } from './store/settings';
import { saveWorkspaceNow, useTabShape, useTabs } from './store/tabs';
import { startBackButton } from './lib/backButton';
import { startSoftKeyboard } from './lib/softKeyboard';
import { startLongPress } from './lib/touch';
import { useCollection } from './store/collection';
import { useSnippets } from './store/snippets';
import { useWorksheets } from './store/worksheets';
import { useDiagrams } from './store/diagrams';
import { closeTab, confirmQuit, hasPendingWork } from './lib/transactions';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Empty } from './components/ui';
import { startAutoSave } from './lib/autoSave';
import { startHealthChecks } from './lib/sessionHealth';
import { useHelp } from './store/help';
import { useOnboarding } from './store/onboarding';

export function App() {
  useTheme();
  useShortcuts();
  useDrawers();
  const animations = useAnimations();
  const lite = useLiteMode();
  // Astuce React : des sélecteurs étroits (l'onglet actif, la liste des identifiants) ; la
  // frappe dans une feuille change l'onglet, pas cette liste : l'application entière (barre
  // d'onglets, dialogues, autres onglets) n'est plus redessinée à chaque touche.
  const activeId = useTabs((s) => s.activeId);
  const tabIds = useTabs(useShallow((s) => s.tabs.map((tab) => tab.id)));
  // Onglets déjà affichés depuis le lancement : seuls eux sont montés (éditeurs, arborescence,
  // résultats) ; un onglet restauré ne coûte rien tant qu'on ne s'y rend pas.
  // Astuce React : un état ajusté pendant le rendu (et non dans un effet) : React refait le
  // rendu aussitôt, avant d'afficher quoi que ce soit, sans passage intermédiaire à l'écran.
  const [visited, setVisited] = useState<ReadonlySet<string>>(() => new Set());
  if (activeId && !visited.has(activeId)) setVisited(new Set(visited).add(activeId));
  const loaded = useConnections((s) => s.loaded);
  const language = useSettings((s) => s.language);
  const tnsDirectory = useSettings((s) => s.tnsDirectory);
  const oracleClientDirectory = useSettings((s) => s.oracleClientDirectory);
  // Source de la bibliothèque d'équipe (dossier, ou connexion et table) : relue à chaque changement.
  const teamLibrary = useSettings(
    (s) =>
      `${s.teamLibrarySource}|${s.teamLibrary}|${s.teamLibraryConnection}|${s.teamLibraryTable}`,
  );
  const t = useT();
  const [dropping, setDropping] = useState(false);
  const helpOpen = useHelp((s) => s.open);
  const tourOpen = useOnboarding((s) => s.tourOpen);

  // Dossier du tnsnames.ora choisi dans les réglages : donné au moteur avant toute connexion.
  useEffect(() => {
    void backend.setTnsDirectory(tnsDirectory.trim() || null).catch(() => {});
  }, [tnsDirectory]);
  // Dossier d'Instant Client : donné au moteur avant toute connexion Oracle.
  useEffect(() => {
    void backend.setOracleClientDirectory(oracleClientDirectory.trim() || null).catch(() => {});
  }, [oracleClientDirectory]);

  // Bibliothèque d'équipe : relue quand son dossier change.
  useEffect(() => {
    void useSnippets.getState().loadTeam();
  }, [teamLibrary]);
  // Collection d'équipe : de même, et au retour sur la fenêtre (plus bas).
  const teamConnections = useSettings((s) => s.teamConnections);
  useEffect(() => {
    void useCollection.getState().load();
  }, [teamConnections]);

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

  // Fichiers déposés sur la fenêtre : scripts dans l'onglet « Fichiers », fichiers de données
  // (CSV, Parquet…) dans un onglet DuckDB ; au retour sur la fenêtre, fichiers modifiés ailleurs.
  // Astuce React : la fonction renvoyée par l'effet le défait (désabonnement au démontage).
  useEffect(() => {
    const stop = backend.onFilesDropped(({ sql, data }) => {
      openFiles(sql);
      void openDataFiles(data);
    }, setDropping);
    // Fermer la fenêtre avec des modifications non appliquées (grille) ou non validées
    // (transaction) : demandé avant.
    // Les feuilles sont enregistrées avant que la fenêtre ne se ferme.
    const stopClose = backend.onCloseRequested(async () => {
      const quit = await confirmQuit();
      if (quit) await saveWorkspaceNow();
      return quit;
    }, hasPendingWork);
    const stopAutoSave = startAutoSave();
    // Sessions inactives vérifiées régulièrement (rouvertes si coupées, pastille juste).
    const stopHealthChecks = startHealthChecks();
    // Appui long au doigt : menus du clic droit.
    const stopLongPress = startLongPress();
    // Clavier à l'écran : l'application garde la partie visible.
    const stopSoftKeyboard = startSoftKeyboard();
    // Geste retour d'Android : ferme ce qui est au-dessus.
    const stopBackButton = startBackButton();
    // Retour sur la fenêtre : fichiers modifiés ailleurs, bibliothèque d'équipe mise à jour
    // (un `git pull` fait entre-temps).
    const onFocus = () => {
      void checkChangedFiles();
      void useSnippets.getState().loadTeam(true);
      void useCollection.getState().load();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      stop();
      stopClose();
      stopAutoSave();
      stopHealthChecks();
      stopLongPress();
      stopSoftKeyboard();
      stopBackButton();
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  // Affichage allégé : motion ne joue plus les déplacements, agrandissements ni les
  // animations de mise en page (`layout`) ; seuls les fondus, brefs, restent.
  return (
    <MotionConfig reducedMotion={lite ? 'always' : 'never'}>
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
          {/* Espaces de travail montés à leur première visite puis gardés (éditeurs, résultats) : seul l'actif est visible. */}
          {loaded &&
            tabIds.map(
              (id) =>
                (id === activeId || visited.has(id)) && (
                  <TabPage key={id} tabId={id} active={id === activeId} />
                ),
            )}
        </main>
        <KeyBar />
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
        <CommandPalette />
        {helpOpen && <HelpDialog />}
        {tourOpen && <TourDialog />}
        <ContextMenu />
        <DragGhost />
        {/* Ciel des thèmes « Saisons », vœux du jour et icône de saison (@bestiaire/seasons). */}
        <SeasonalLayer />
        <Toasts />
      </div>
    </MotionConfig>
  );
}

/**
 * Page d'un onglet : son espace de travail, ou sa comparaison de schémas. Abonnée à la seule
 * forme de son onglet (`useTabShape`, sans le texte des feuilles) : une frappe ne la redessine
 * pas, l'éditeur suit son texte lui-même.
 */
const TabPage = memo(function TabPage({ tabId, active }: { tabId: string; active: boolean }) {
  const tab = useTabShape(tabId);
  if (!tab) return null;
  return (
    <div className="page" hidden={!active}>
      {/* Dernier recours : un onglet qui ne peut pas s'afficher ne vide pas la fenêtre. */}
      <ErrorBoundary where="onglet" fallback={() => <TabError tabId={tabId} />}>
        {tab.compare ? (
          <CompareView tab={tab} active={active} />
        ) : (
          <Workspace tab={tab} active={active} />
        )}
      </ErrorBoundary>
    </div>
  );
});

/** Onglet qui n'a pas pu s'afficher : le fermer, le reste de l'application continue. */
function TabError({ tabId }: { tabId: string }) {
  const t = useT();
  return (
    <div className="sheet-error tab-error">
      <Empty icon={<TriangleAlert size={26} />} title={t('workspace.tabError.title')}>
        <span className="faint">{t('workspace.sheetError.hint')}</span>
        <div className="sheet-error-actions">
          <button type="button" className="btn small" onClick={() => void closeTab(tabId)}>
            <X size={14} /> {t('workspace.tabError.close')}
          </button>
        </div>
      </Empty>
    </div>
  );
}
