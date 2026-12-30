import { useVirtualizer } from '@tanstack/react-virtual';
import { ExternalLink, Scale, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import data from 'virtual:licenses';
import { useTouch } from '../../hooks/useTouch';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  filterComponents,
  LICENSE_KINDS,
  type LicenseComponent,
  type LicenseKind,
} from '../../lib/licenses';
import { rowHeightFor } from '../../lib/touch';
import { notify } from '../../store/toasts';
import { Modal, Segmented } from '../ui';

const ALL = data.components;

/**
 * Licences tierces (Réglages › À propos) : composants livrés avec l'application, et la notice de
 * celui qu'on choisit.
 *
 * Astuce React : cette fenêtre est chargée par `React.lazy` (`Dialogs`). Tout ce qu'elle importe et
 * qu'elle est seule à importer, dont les textes des licences (plus d'un mégaoctet), part dans son
 * propre fichier, lu à la première ouverture : le démarrage n'en paie rien.
 */
export default function LicensesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<LicenseKind | 'all'>('all');
  const [chosen, setChosen] = useState<LicenseComponent | null>(null);
  const shown = useMemo(() => filterComponents(ALL, query, kind), [query, kind]);
  // Déduit au rendu plutôt que remis à jour par un effet : le choix suit la recherche.
  const index = Math.max(0, chosen ? shown.indexOf(chosen) : 0);
  const current = shown[index];

  return (
    <Modal
      open
      title={t('licenses.title')}
      icon={<Scale size={18} />}
      onClose={onClose}
      width={980}
      className="licenses-dialog"
    >
      <p className="licenses-intro">{t('licenses.intro')}</p>
      <div className="licenses-tools">
        <label className="tree-filter">
          <Search size={13} />
          <input
            autoFocus
            value={query}
            placeholder={t('licenses.search')}
            aria-label={t('licenses.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div role="group" aria-label={t('licenses.origin')}>
          <Segmented<LicenseKind | 'all'>
            value={kind}
            onChange={setKind}
            options={[
              { value: 'all', label: t('licenses.all') },
              ...LICENSE_KINDS.map((value) => ({ value, label: t(`licenses.kinds.${value}`) })),
            ]}
          />
        </div>
        <span className="faint" aria-live="polite">
          {t('licenses.count', { count: shown.length })}
        </span>
      </div>
      <div className="licenses-body modal-grow">
        {current ? (
          <>
            <ComponentList components={shown} index={index} onChoose={setChosen} />
            <Notice key={ALL.indexOf(current)} component={current} />
          </>
        ) : (
          <div className="licenses-empty faint">{t('licenses.noMatch')}</div>
        )}
      </div>
    </Modal>
  );
}

function ComponentList({
  components,
  index,
  onChoose,
}: {
  components: LicenseComponent[];
  index: number;
  onChoose: (component: LicenseComponent) => void;
}) {
  const t = useT();
  const height = rowHeightFor(44, useTouch());
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: components.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => height,
    overscan: 8,
  });

  const onKeyDown = (e: KeyboardEvent) => {
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 0) / height) - 1);
    const last = components.length - 1;
    const target = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      PageDown: index + page,
      PageUp: index - page,
      Home: 0,
      End: last,
    }[e.key];
    if (target === undefined) return;
    e.preventDefault();
    const next = Math.min(last, Math.max(0, target));
    onChoose(components[next]);
    virtual.scrollToIndex(next);
  };

  return (
    <div
      ref={scroller}
      className="licenses-list"
      role="listbox"
      tabIndex={0}
      aria-label={t('licenses.title')}
      aria-activedescendant={`license-${index}`}
      onKeyDown={onKeyDown}
    >
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map((row) => {
          const c = components[row.index];
          return (
            <div
              key={row.key}
              id={`license-${row.index}`}
              role="option"
              aria-selected={row.index === index}
              aria-setsize={components.length}
              aria-posinset={row.index + 1}
              className={`licenses-row${row.index === index ? ' active' : ''}`}
              style={{ height, transform: `translateY(${row.start}px)` }}
              onClick={() => onChoose(c)}
            >
              <span className="licenses-name">
                <span className="ellipsis" title={c.name}>
                  {c.name}
                </span>
                <span className="faint">
                  {c.version || (c.via && t('licenses.within', { name: c.via }))}
                </span>
              </span>
              <span className="faint ellipsis">{c.license}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Notice({ component: c }: { component: LicenseComponent }) {
  const t = useT();
  return (
    <motion.div
      className="licenses-notice"
      tabIndex={0}
      role="region"
      aria-label={c.name}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.12 }}
    >
      <header>
        <strong>
          {c.name} {c.version}
        </strong>
        <span className="import-tag">{c.license}</span>
        <span className="import-tag">{t(`licenses.kinds.${c.kind}`)}</span>
        {c.via && <span className="faint">{t('licenses.within', { name: c.via })}</span>}
        <button
          type="button"
          className="link-btn"
          title={c.url}
          onClick={() =>
            void backend
              .openUrl(c.url)
              .catch((error: unknown) => notify.error(t('licenses.openFailed'), error))
          }
        >
          <ExternalLink size={13} /> {t('licenses.source')}
        </button>
      </header>
      {c.notices.map((n) => (
        <section key={n.text}>
          <h4 className="mono">{n.file}</h4>
          <pre>{data.texts[n.text]}</pre>
        </section>
      ))}
    </motion.div>
  );
}
