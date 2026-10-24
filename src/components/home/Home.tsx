import { motion } from 'motion/react';
import {
  CopyPlus,
  Ellipsis,
  FileInput,
  FlaskConical,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { openSqlFiles } from '../../lib/fileActions';
import { connectionTarget, relativeTime } from '../../lib/format';
import { withShortcut } from '../../lib/shortcuts';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useRecentFiles } from '../../store/recentFiles';
import { useTabs } from '../../store/tabs';
import { useWorksheets } from '../../store/worksheets';
import { useDiagrams } from '../../store/diagrams';
import { notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { useAnimations } from '../../hooks/useTheme';
import { openMenuBelow } from '../Menu';
import { connectionColor, ProviderBadge } from '../objectIcons';
import { Empty, Keys } from '../ui';
import { closeConnectionTabs } from '../../lib/transactions';

/** Accueil : connexions enregistrées, rangées par dossier. */
export function Home() {
  const t = useT();
  const { list, lastUsed } = useConnections();
  const [query, setQuery] = useState('');
  const animations = useAnimations();
  const open = useUi((s) => s.open);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = list.filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        connectionTarget(c).toLowerCase().includes(q) ||
        (c.folder ?? '').toLowerCase().includes(q),
    );
    const byFolder = new Map<string, SavedConnection[]>();
    for (const c of matching) {
      const key = c.folder?.trim() ?? '';
      byFolder.set(key, [...(byFolder.get(key) ?? []), c]);
    }
    // Dossiers nommés par ordre alphabétique, connexions sans dossier à la fin.
    return [...byFolder.entries()].sort(([a], [b]) => (!a ? 1 : !b ? -1 : a.localeCompare(b)));
  }, [list, query]);

  let index = 0;
  return (
    <div className="home">
      <div className="home-inner">
        <header className="home-header">
          <img src="/datanuki.svg" alt="" className="home-logo" draggable={false} />
          <div className="grow">
            <h1>{t('home.title')}</h1>
            <p className="muted">{t('home.subtitle')}</p>
          </div>
          <label className="home-search">
            <Search size={14} />
            <input
              value={query}
              placeholder={t('home.search')}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn"
            onClick={() => void openSqlFiles()}
            title={withShortcut(t('files.open'), 'open', t)}
          >
            <FileInput size={15} /> {t('home.openFile')}
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => open({ kind: 'connection', open: true })}
          >
            <Plus size={15} /> {t('home.new')}
          </button>
        </header>

        {backend.kind === 'demo' && (
          <div className="demo-banner">
            <FlaskConical size={15} /> {t('app.demo')}
          </div>
        )}

        {list.length === 0 ? (
          <Empty title={t('home.empty')}>{t('home.emptyBody')}</Empty>
        ) : groups.length === 0 ? (
          <Empty icon={<Search size={28} />} title={t('home.noMatch', { query })} />
        ) : (
          groups.map(([folder, connections]) => (
            <section key={folder || '-'} className="home-group">
              <h2>{folder || t('home.noFolder')}</h2>
              <div className="connection-grid">
                {connections.map((c) => (
                  <motion.div
                    key={c.id}
                    initial={animations ? { opacity: 0, y: 8 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index++, 12) * 0.025, duration: 0.2 }}
                  >
                    <ConnectionCard connection={c} lastUsed={lastUsed[c.id]} />
                  </motion.div>
                ))}
              </div>
            </section>
          ))
        )}

        <footer className="home-tips">
          <span className="faint">{t('home.tips.title')}</span>
          <span>
            <Keys name="run" /> {t('home.tips.run')}
          </span>
          <span>
            <Keys name="runScript" /> {t('home.tips.script')}
          </span>
          <span>
            <Keys name="explain" /> {t('home.tips.explain')}
          </span>
          <span>
            <Keys name="complete" /> {t('home.tips.complete')}
          </span>
          <span>
            <Keys name="save" /> {t('worksheets.save')}
          </span>
          <span>
            <Keys name="open" /> {t('home.tips.open')}
          </span>
        </footer>
      </div>
    </div>
  );
}

function ConnectionCard({
  connection,
  lastUsed,
}: {
  connection: SavedConnection;
  lastUsed?: number;
}) {
  const t = useT();
  const color = connectionColor(connection.color);
  const sheets = useWorksheets(
    (s) => s.list.filter((w) => w.connectionId === connection.id).length,
  );
  const openTab = () => useTabs.getState().open(connection.id);

  const menu = (button: HTMLElement) =>
    openMenuBelow(button, [
      {
        label: t('common.edit'),
        icon: <Pencil size={15} />,
        onClick: () => useUi.getState().open({ kind: 'connection', connection }),
      },
      {
        label: t('home.duplicate'),
        icon: <CopyPlus size={15} />,
        onClick: () =>
          useUi.getState().open({
            kind: 'connection',
            connection: {
              ...connection,
              id: '',
              name: t('home.copyName', { name: connection.name }),
              hasPassword: false,
            },
          }),
      },
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () =>
          confirm({
            title: t('home.confirmDelete'),
            message: t('home.confirmDeleteBody', { name: connection.name }),
            confirm: t('common.delete'),
            danger: true,
            onConfirm: async () => {
              // Onglets ouverts sur la connexion : leurs transactions réglées d'abord.
              if (!(await closeConnectionTabs(connection.id))) return;
              await useConnections.getState().remove(connection.id);
              useWorksheets.getState().forgetConnection(connection.id);
              useDiagrams.getState().forgetConnection(connection.id);
              useRecentFiles.getState().forgetConnection(connection.id);
              notify.success(t('home.deleted'), connection.name);
            },
          }),
      },
    ]);

  return (
    <div
      className="connection-card"
      role="button"
      tabIndex={0}
      style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
      onClick={openTab}
      onKeyDown={(e) => e.key === 'Enter' && openTab()}
      onContextMenu={(e) => {
        e.preventDefault();
        menu(e.currentTarget);
      }}
    >
      <ProviderBadge provider={connection.provider} size={38} />
      <div className="connection-card-text">
        <div className="connection-card-name ellipsis">{connection.name}</div>
        <div className="connection-card-target mono ellipsis">{connectionTarget(connection)}</div>
        <div className="connection-card-meta faint">
          {t(`common.providers.${connection.provider}`)} ·{' '}
          {lastUsed ? t('home.lastUsed', { when: relativeTime(lastUsed) }) : t('home.never')}
          {sheets > 0 && ` · ${t('worksheets.count', { count: sheets })}`}
        </div>
      </div>
      <button
        type="button"
        className="icon-btn small connection-card-menu"
        aria-label={t('common.edit')}
        onClick={(e) => {
          e.stopPropagation();
          menu(e.currentTarget);
        }}
      >
        <Ellipsis size={15} />
      </button>
    </div>
  );
}
