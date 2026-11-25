import { EditorView } from '@codemirror/view';
import { Copy, FileDown, FileCode2, SquarePen, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { compareOptions, saveScript, scriptToSheet } from '../../lib/compareActions';
import { dataStatements } from '../../lib/compare/data';
import { scriptText, syncScript, type SyncWarning } from '../../lib/compare/script';
import { PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import type { SnapshotTable } from '../../lib/types';
import type { CompareState } from '../../store/compare';
import { connectionById } from '../../store/connections';
import type { TabShape } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { Modal, Segmented, Switch } from '../ui';
import { readOnlySql } from '../workspace/sqlTheme';

type Part = 'schema' | 'data';

/** Texte SQL en lecture seule, coloré comme une feuille. */
function SqlView({ text, dialect }: { text: string; dialect: Dialect }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      doc: text,
      extensions: readOnlySql(dialect),
      parent: host.current,
    });
    return () => view.destroy();
  }, [text, dialect]);
  return <div className="compare-script-editor modal-grow" ref={host} />;
}

/**
 * Script qui met B à l'image de A : structure (objets cochés dans la liste) ou données (tables
 * comparées). Jamais exécuté d'office : copié, enregistré, ou ouvert dans une feuille de B.
 */
export function ScriptDialog({
  open,
  tab,
  state,
  onClose,
}: {
  open: boolean;
  tab: TabShape;
  state: CompareState;
  onClose: () => void;
}) {
  const t = useT();
  const setup = tab.compare!;
  const [part, setPart] = useState<Part>('schema');
  const [drop, setDrop] = useState(false);
  const a = state.a.snapshot;
  const b = state.b.snapshot;
  const provider = b?.provider ?? 'postgres';
  const dialect = PROVIDER_DIALECTS[provider];
  const sameProvider = !!a && !!b && a.provider === b.provider;
  const name = (side: 'a' | 'b') =>
    `${connectionById(setup[side].connectionId ?? '')?.name ?? '?'} · ${(side === 'a' ? a : b)?.schema ?? ''}`;

  const dataTables = Object.entries(state.data).filter(
    ([key, d]) => d.status === 'done' && !state.excluded.includes(key),
  );

  // Astuce React : le script n'est recalculé que si la comparaison ou les choix changent.
  const result = useMemo(() => {
    if (!open || !a || !b || !state.diff || !sameProvider) return null;
    if (part === 'schema') {
      const keys = new Set(
        state.diff.objects.filter((o) => !state.excluded.includes(o.key)).map((o) => o.key),
      );
      return syncScript(state.diff, a, b, {
        keys,
        drop,
        compare: compareOptions(setup.settings),
      });
    }
    const statements = dataTables.flatMap(([key, d]) => {
      const object = state.diff!.objects.find((o) => o.key === key);
      const table = object?.b as SnapshotTable | undefined;
      if (!table || !d.diff || !d.plan) return [];
      return dataStatements(d.diff, {
        provider,
        schema: b.schema,
        table: table.name,
        columns: d.plan.columnsB,
        keyColumns: d.plan.keyColumns,
        identity: table.columns.filter((c) => c.autoIncrement).map((c) => c.name),
        drop,
      }).map((sql) => ({ sql, key }));
    });
    const warnings: SyncWarning[] = dataTables
      .filter(([, d]) => d.diff?.truncated)
      .map(([key]) => ({
        key,
        name: state.diff!.objects.find((o) => o.key === key)?.name ?? key,
        kind: 'manual',
      }));
    return { statements, warnings };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, a, b, state.diff, state.excluded, state.data, part, drop, setup.settings]);

  // Date du script : celle du calcul, pas de chaque affichage (l'éditeur serait recréé).
  const date = useMemo(() => (result ? new Date().toLocaleString() : ''), [result]);
  const header = `-- ${t('compare.script.header', { target: name('b'), source: name('a'), date })}`;
  const text = result?.statements.length ? scriptText(provider, result.statements, header) : '';
  const warning = (w: SyncWarning) =>
    w.kind === 'no-source' || w.kind === 'manual'
      ? t(part === 'data' ? 'compare.script.partial' : `compare.script.warnings.${w.kind}`)
      : t(`designer.warnings.${w.kind}`);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('compare.script.title')}
      icon={<FileCode2 size={18} />}
      width={920}
      className="compare-script"
      footer={
        <>
          <span className="faint grow">
            {t('compare.script.count', { count: result?.statements.length ?? 0 })}
          </span>
          <button
            type="button"
            className="btn"
            disabled={!text}
            onClick={() =>
              void navigator.clipboard
                .writeText(text)
                .then(() => notify.flash(t('compare.script.copied')))
            }
          >
            <Copy size={14} /> {t('compare.script.copy')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={!text}
            onClick={() => void saveScript(text, t('compare.script.fileName'))}
          >
            <FileDown size={14} /> {t('compare.script.save')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!text}
            onClick={() => {
              scriptToSheet(tab.id, text, t('compare.script.sheet'));
              onClose();
            }}
          >
            <SquarePen size={14} /> {t('compare.script.toSheet')}
          </button>
        </>
      }
    >
      <div className="compare-script-options">
        <Segmented
          value={part}
          onChange={setPart}
          options={[
            { value: 'schema', label: t('compare.script.schema') },
            {
              value: 'data',
              label: t('compare.script.data'),
              title: dataTables.length ? undefined : t('compare.script.noData'),
            },
          ]}
        />
        <label className="compare-script-drop">
          <Switch on={drop} onChange={setDrop} label={t('compare.script.drop')} />
          <span>{t(part === 'data' ? 'compare.script.dropRows' : 'compare.script.drop')}</span>
        </label>
        <div className="grow" />
        <span className="faint compare-script-target">
          <span className="side-b">B</span> ← <span className="side-a">A</span> · {name('b')}
        </span>
      </div>
      {!sameProvider ? (
        <div className="compare-script-empty faint">{t('compare.script.otherProvider')}</div>
      ) : (
        <>
          {result?.warnings.map((w) => (
            <div key={`${w.key}|${w.kind}`} className="designer-warning">
              <TriangleAlert size={14} /> <strong>{w.name}</strong> {warning(w)}
            </div>
          ))}
          {text ? (
            <SqlView text={text} dialect={dialect} />
          ) : (
            <div className="compare-script-empty faint">
              {part === 'data' && !dataTables.length
                ? t('compare.script.noData')
                : t('compare.script.nothing')}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
