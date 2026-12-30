import { Link2, Search, Unlink } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { attachToTab, detachFromTab } from '../../lib/attachActions';
import { backend } from '../../lib/backend';
import { attachRefusal, type AttachRefusal } from '../../lib/dataFiles';
import { connectionTarget } from '../../lib/format';
import { useConnections } from '../../store/connections';
import { useMobile } from '../../store/platform';
import { useTabs } from '../../store/tabs';
import { ProviderBadge } from '../objectIcons';
import { Modal, Spinner } from '../ui';

const NO_ATTACHMENTS: never[] = [];

/**
 * « Attacher une base… » d'un onglet de données (issue #15, phase 2) : les connexions
 * enregistrées que DuckDB sait lire (PostgreSQL, MySQL / MariaDB, SQLite, DuckDB), attachées
 * en lecture seule ; celles qui ne le peuvent pas disent pourquoi.
 */
export function AttachDatabaseDialog({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const t = useT();
  const mobile = useMobile();
  const connections = useConnections((s) => s.list);
  // Astuce React : un sélecteur qui rend la même référence (liste de l'onglet, ou une
  // constante) évite un rendu à chaque frappe dans une feuille.
  const attached = useTabs((s) => s.tabs.find((x) => x.id === tabId)?.attached ?? NO_ATTACHMENTS);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [maskForced, setMaskForced] = useState(false);

  useEffect(() => {
    void backend.maskingForced().then(setMaskForced, () => undefined);
  }, []);

  const rows = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return (
      connections
        .map((connection) => ({
          connection,
          refusal: attachRefusal(connection, maskForced, mobile),
        }))
        // Bases en mémoire et types sans extension : jamais proposés.
        .filter(({ refusal }) => refusal !== 'memory' && refusal !== 'provider')
        .filter(
          ({ connection }) =>
            !needle ||
            connection.name.toLowerCase().includes(needle) ||
            connectionTarget(connection).toLowerCase().includes(needle),
        )
        .sort((a, b) => a.connection.name.localeCompare(b.connection.name))
    );
  }, [connections, filter, maskForced, mobile]);

  const run = async (connectionId: string, work: () => Promise<unknown>) => {
    setBusy(connectionId);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  };

  const refusalText = (refusal: AttachRefusal) => t(`attach.refusals.${refusal}`);

  return (
    <Modal
      open
      onClose={onClose}
      title={t('attach.title')}
      icon={<Link2 size={18} />}
      width={640}
      className="attach-dialog"
      footer={
        <button type="button" className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <p className="field-help">{t('attach.intro')}</p>
      <label className="tree-filter attach-filter">
        <Search size={13} />
        <input
          value={filter}
          placeholder={t('attach.filter')}
          aria-label={t('attach.filter')}
          onChange={(e) => setFilter(e.target.value)}
        />
      </label>
      <div className="attach-list modal-grow">
        {rows.length === 0 && <p className="faint attach-empty">{t('attach.none')}</p>}
        {rows.map(({ connection, refusal }) => {
          const attachment = attached.find((a) => a.connectionId === connection.id);
          const working = busy === connection.id;
          return (
            <motion.div
              key={connection.id}
              layout
              className={`attach-row${attachment ? ' attached' : ''}${refusal ? ' refused' : ''}`}
            >
              <ProviderBadge provider={connection.provider} size={24} />
              <div className="attach-row-text">
                <span className="ellipsis">{connection.name}</span>
                <span className="mono faint ellipsis">{connectionTarget(connection)}</span>
              </div>
              <div className="attach-row-state">
                {attachment ? (
                  <span className="attach-alias" title={t('attach.aliasHint')}>
                    <Link2 size={12} /> <code>{attachment.alias}</code>
                  </span>
                ) : (
                  refusal && <span className="faint">{refusalText(refusal)}</span>
                )}
              </div>
              {attachment ? (
                <button
                  type="button"
                  className="btn small"
                  disabled={!!busy}
                  onClick={() => void run(connection.id, () => detachFromTab(tabId, attachment))}
                >
                  {working ? <Spinner size={12} /> : <Unlink size={13} />} {t('attach.detach')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn small"
                  disabled={!!busy || !!refusal}
                  onClick={() => void run(connection.id, () => attachToTab(tabId, connection.id))}
                >
                  {working ? <Spinner size={12} /> : <Link2 size={13} />} {t('attach.attach')}
                </button>
              )}
            </motion.div>
          );
        })}
      </div>
    </Modal>
  );
}
