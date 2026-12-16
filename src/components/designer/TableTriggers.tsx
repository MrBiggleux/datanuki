import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, FileCode2, Plus, RotateCcw, Trash2, Zap } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { useT } from '../../i18n';
import { openSource } from '../../lib/actions';
import { canDisableTrigger, triggerTemplate, type TriggerChange } from '../../lib/ddl/trigger';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { Provider, TriggerInfo } from '../../lib/types';
import { useTabs } from '../../store/tabs';

// Code d'un déclencheur (CodeMirror en lecture seule), chargé au premier dépliage.
const CodeView = lazy(() =>
  import('../workspace/TextViewer').then((m) => ({ default: m.CodeView })),
);

/**
 * Onglet « Déclencheurs » du concepteur : ceux de la table, avec leur moment, leurs
 * opérations et leur code (déplié). Activer, désactiver ou supprimer s'ajoute au script du
 * concepteur, exécuté avec le reste ; modifier ou créer ouvre une feuille.
 */
export function TriggerList({
  tabId,
  provider,
  schema,
  table,
  triggers,
  changes,
  onChange,
}: {
  tabId: string;
  provider: Provider;
  schema: string;
  table: string;
  triggers: TriggerInfo[];
  changes: ReadonlyMap<string, TriggerChange>;
  onChange: (name: string, change: TriggerChange | null) => void;
}) {
  const t = useT();
  // Astuce React : un `Set` dans l'état se remplace (jamais modifié sur place), sinon React
  // ne voit pas le changement et ne redessine pas.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggleOpen = (name: string) =>
    setOpen((set) => {
      const next = new Set(set);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  const disable = canDisableTrigger(provider);

  const newTrigger = () => {
    const sql = triggerTemplate(provider, schema, table);
    useTabs.getState().addSheet(tabId, { title: t('designer.trigger.newTitle'), sql });
  };

  return (
    <div className="designer-list trigger-list">
      <AnimatePresence initial={false}>
        {triggers.map((trigger) => {
          const change = changes.get(trigger.name);
          const dropped = !!change?.drop;
          const enabled = change?.enabled ?? trigger.enabled;
          const expanded = open.has(trigger.name);
          return (
            <motion.div
              key={trigger.name}
              layout="position"
              className={`trigger-row${dropped ? ' dropped' : ''}${enabled ? '' : ' disabled'}`}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.14 }}
            >
              <div className="trigger-head">
                <button
                  type="button"
                  className={`icon-btn small trigger-expand${expanded ? ' open' : ''}`}
                  aria-expanded={expanded}
                  title={t(expanded ? 'designer.trigger.hideCode' : 'designer.trigger.showCode')}
                  onClick={() => toggleOpen(trigger.name)}
                >
                  <ChevronRight size={14} />
                </button>
                <Zap size={14} className="trigger-icon" />
                <button
                  type="button"
                  className="trigger-name mono ellipsis"
                  onClick={() => toggleOpen(trigger.name)}
                >
                  {trigger.name}
                </button>
                <span className="trigger-when">
                  {trigger.timing && (
                    <span className={`trigger-timing ${trigger.timing}`}>
                      {t(`designer.trigger.timing.${trigger.timing}`)}
                    </span>
                  )}
                  {trigger.events.map((event) => (
                    <span key={event} className="trigger-event mono">
                      {event.toUpperCase()}
                    </span>
                  ))}
                  <span className="faint">
                    {t(trigger.forEachRow ? 'designer.trigger.row' : 'designer.trigger.statement')}
                  </span>
                </span>
                {dropped ? (
                  <span className="trigger-state dropped">{t('designer.trigger.dropped')}</span>
                ) : disable ? (
                  <label className="trigger-state" title={t('designer.trigger.enabledHint')}>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) =>
                        onChange(
                          trigger.name,
                          e.target.checked === trigger.enabled
                            ? null
                            : { name: trigger.name, enabled: e.target.checked },
                        )
                      }
                    />
                    {t(enabled ? 'designer.trigger.enabled' : 'designer.trigger.disabled')}
                  </label>
                ) : (
                  <span />
                )}
                <span className="designer-row-actions">
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('designer.trigger.edit')}
                    onClick={() =>
                      void openSource(tabId, {
                        schema,
                        name: trigger.name,
                        kind: 'trigger',
                        parent: table,
                      })
                    }
                  >
                    <FileCode2 size={13} />
                  </button>
                  {dropped ? (
                    <button
                      type="button"
                      className="icon-btn small"
                      title={t('designer.trigger.keep')}
                      onClick={() => onChange(trigger.name, null)}
                    >
                      <RotateCcw size={13} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="icon-btn small danger"
                      title={t('designer.trigger.drop')}
                      onClick={() => onChange(trigger.name, { name: trigger.name, drop: true })}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </span>
              </div>
              {expanded && (
                <div className="trigger-code">
                  {trigger.definition ? (
                    <Suspense fallback={<pre className="mono">{trigger.definition}</pre>}>
                      <CodeView
                        text={trigger.definition}
                        language="sql"
                        dialect={PROVIDER_DIALECTS[provider]}
                        wrap={false}
                      />
                    </Suspense>
                  ) : (
                    <p className="designer-none faint">{t('designer.trigger.noCode')}</p>
                  )}
                </div>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
      {!triggers.length && <p className="designer-none faint">{t('designer.trigger.none')}</p>}
      <div className="designer-under">
        <button type="button" className="btn small" onClick={newTrigger}>
          <Plus size={14} /> {t('designer.trigger.add')}
        </button>
        <span className="faint trigger-hint">{t('designer.trigger.hint')}</span>
      </div>
    </div>
  );
}
