import { ChartColumnBig, EyeOff, Filter, Sigma, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimations } from '../../hooks/useTheme';
import { currentLocale, useT } from '../../i18n';
import { localProfile, share, type ColumnProfile } from '../../lib/columnProfile';
import type { CellValue, ColumnMeta, Row } from '../../lib/types';
import { errorText } from '../../store/toasts';
import { Spinner } from '../ui';
import { visibleBottom, visibleTop } from '../../store/softKeyboard';

type Whole =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'done'; profile: ColumnProfile };

/**
 * Profil d'une colonne de la grille, ouvert sous son en-tête : lignes, NULL, valeurs
 * distinctes, minimum, maximum, moyenne, longueurs, valeurs les plus fréquentes (un clic
 * filtre dessus dans la feuille « Données ») et répartition des nombres ou des dates. Calculé
 * sur les lignes lues ; « Tout le résultat » le demande à la base quand le résultat est tronqué.
 */
export function ColumnProfileCard({
  column,
  index,
  rows,
  truncated,
  anchor,
  loadAll,
  onFilter,
  onClose,
}: {
  column: ColumnMeta;
  index: number;
  rows: Row[];
  /** Lignes lues limitées : le profil local n'est qu'un aperçu. */
  truncated: boolean;
  anchor: DOMRect;
  loadAll?: (column: ColumnMeta) => Promise<ColumnProfile>;
  onFilter?: (value: CellValue) => void;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  // Astuce React : `useMemo` ne recalcule le profil que si les lignes ou la colonne changent.
  const local = useMemo(() => localProfile(column, rows, index), [column, rows, index]);
  const [whole, setWhole] = useState<Whole>({ status: 'idle' });
  const profile = whole.status === 'done' ? whole.profile : local;
  const locale = currentLocale();
  const numbers = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const decimals = useMemo(
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }),
    [locale],
  );

  const readAll = () => {
    if (!loadAll) return;
    setWhole({ status: 'loading' });
    loadAll(column).then(
      (p) => setWhole({ status: 'done', profile: p }),
      (error: unknown) => setWhole({ status: 'error', error }),
    );
  };

  // Position : sous l'en-tête, gardée dans la fenêtre (au-dessus si la place manque).
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    // Tailles sans l'animation d'ouverture (offset*, pas getBoundingClientRect).
    const { offsetWidth: width, offsetHeight: height } = ref.current;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
    const below = anchor.bottom + 4;
    const top =
      below + height > visibleBottom() - 8
        ? Math.max(visibleTop() + 8, anchor.top - height - 4)
        : below;
    setPosition({ left, top });
  }, [anchor, profile]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
    };
  }, [onClose]);

  const filled = profile.total - profile.nulls;
  const shown = profile.top.reduce((s, v) => s + v.count, 0);
  const others = profile.total - shown;
  // Barres à l'échelle de la valeur la plus fréquente ; « Autres valeurs » sans barre.
  const most = Math.max(1, ...profile.top.map((v) => v.count));
  const unique = profile.distinct !== null && filled > 0 && profile.distinct === filled;
  const valueText = (value: CellValue) =>
    value === null
      ? 'NULL'
      : typeof value === 'number'
        ? decimals.format(value)
        : value === ''
          ? t('profile.emptyText')
          : String(value);

  const stats: { label: string; value: string; hint?: string }[] = [
    { label: t('profile.rows'), value: numbers.format(profile.total) },
    {
      label: 'NULL',
      value: numbers.format(profile.nulls),
      hint: `${share(profile.nulls, profile.total)} %`,
    },
  ];
  if (profile.distinct !== null)
    stats.push({
      label: t('profile.distinct'),
      value: numbers.format(profile.distinct),
      hint: unique ? t('profile.unique') : undefined,
    });
  if (profile.blanks !== null && profile.blanks > 0)
    stats.push({ label: t('profile.blanks'), value: numbers.format(profile.blanks) });
  const range: { label: string; value: string }[] = [];
  if (profile.min !== null) range.push({ label: t('profile.min'), value: valueText(profile.min) });
  if (profile.max !== null) range.push({ label: t('profile.max'), value: valueText(profile.max) });
  if (profile.avg !== null)
    range.push({ label: t('profile.avg'), value: decimals.format(profile.avg) });
  if (profile.lengths)
    range.push({
      label: t('profile.length'),
      value:
        profile.lengths.min === profile.lengths.max
          ? String(profile.lengths.min)
          : `${profile.lengths.min} – ${profile.lengths.max}`,
    });

  const bar = (count: number) => ({
    initial: animations ? { width: 0 } : false,
    animate: { width: `${(count / most) * 100}%` },
    transition: { duration: 0.35, ease: 'easeOut' as const },
  });

  return createPortal(
    <motion.div
      ref={ref}
      className="column-profile"
      role="dialog"
      aria-label={t('profile.title', { column: column.name })}
      style={position}
      initial={animations ? { opacity: 0, y: -4, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.12 }}
    >
      <header className="profile-head">
        <ChartColumnBig size={15} className="profile-icon" />
        <div className="profile-title">
          <strong className="ellipsis">{column.name}</strong>
          <span className="faint ellipsis">{column.typeName}</span>
        </div>
        <button
          type="button"
          className="icon-btn small"
          title={t('common.close')}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>
      <div className="profile-scope">
        <span className="faint">
          {whole.status === 'done'
            ? t('profile.scopeAll')
            : truncated
              ? t('profile.scopeLoaded', { count: profile.total })
              : t('profile.scopeComplete')}
        </span>
        {truncated && loadAll && whole.status !== 'done' && (
          <button
            type="button"
            className="btn small"
            disabled={whole.status === 'loading'}
            onClick={readAll}
            title={t('profile.readAllHint')}
          >
            {whole.status === 'loading' ? <Spinner size={12} /> : <Sigma size={13} />}
            {t('profile.readAll')}
          </button>
        )}
      </div>
      {whole.status === 'error' && <div className="profile-error">{errorText(whole.error)}</div>}
      {column.masked && (
        <div className="profile-masked faint">
          <EyeOff size={13} /> {t('profile.masked')}
        </div>
      )}
      <div className="profile-body">
        <div className="profile-stats">
          {stats.map((s) => (
            <div key={s.label} className="profile-stat">
              <span className="faint">{s.label}</span>
              <strong>{s.value}</strong>
              {s.hint && <span className="profile-hint">{s.hint}</span>}
            </div>
          ))}
        </div>
        {range.length > 0 && (
          <dl className="profile-range">
            {range.map((r) => (
              <div key={r.label}>
                <dt className="faint">{r.label}</dt>
                <dd className="ellipsis" title={r.value}>
                  {r.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {profile.top.length > 0 && !unique && (
          <section className="profile-section">
            <h4 className="faint">{t('profile.top')}</h4>
            <ul className="profile-top">
              {profile.top.map((v) => {
                const text = valueText(v.value);
                const content = (
                  <>
                    <span className={`profile-value ellipsis${v.value === null ? ' null' : ''}`}>
                      {text}
                    </span>
                    <span className="profile-bar">
                      <motion.span {...bar(v.count)} />
                    </span>
                    <span className="profile-count">{numbers.format(v.count)}</span>
                    <span className="profile-share faint">{share(v.count, profile.total)} %</span>
                  </>
                );
                return (
                  <li key={`${typeof v.value}:${String(v.value)}`} title={text}>
                    {onFilter ? (
                      <button
                        type="button"
                        className="profile-row"
                        onClick={() => {
                          onFilter(v.value);
                          onClose();
                        }}
                        title={t('profile.filterOn', { value: text })}
                      >
                        {content}
                        <Filter size={12} className="profile-filter" />
                      </button>
                    ) : (
                      <div className="profile-row">{content}</div>
                    )}
                  </li>
                );
              })}
              {others > 0 && (
                <li>
                  <div className="profile-row others">
                    <span className="profile-value faint ellipsis">{t('profile.others')}</span>
                    <span />
                    <span className="profile-count">{numbers.format(others)}</span>
                    <span className="profile-share faint">{share(others, profile.total)} %</span>
                  </div>
                </li>
              )}
            </ul>
          </section>
        )}
        {profile.histogram && (
          <Histogram
            kind={profile.histogram.kind}
            bins={profile.histogram.bins}
            format={(n) =>
              profile.histogram!.kind === 'date'
                ? new Date(n).toLocaleDateString(locale)
                : decimals.format(n)
            }
            count={(n) => numbers.format(n)}
            title={t('profile.histogram')}
          />
        )}
      </div>
    </motion.div>,
    document.body,
  );
}

/** Répartition des valeurs en barres verticales ; bornes de chaque barre au survol. */
function Histogram({
  bins,
  format,
  count,
  title,
}: {
  kind: 'number' | 'date';
  bins: { from: number; to: number; count: number }[];
  format: (n: number) => string;
  count: (n: number) => string;
  title: string;
}) {
  const animations = useAnimations();
  const most = Math.max(1, ...bins.map((b) => b.count));
  return (
    <section className="profile-section">
      <h4 className="faint">{title}</h4>
      <div className="profile-histogram">
        {bins.map((b, i) => (
          <span
            key={i}
            className="profile-bin"
            title={`${format(b.from)} – ${format(b.to)} : ${count(b.count)}`}
          >
            <motion.span
              initial={animations ? { height: 0 } : false}
              animate={{ height: `${Math.max(b.count ? 4 : 0, (b.count / most) * 100)}%` }}
              transition={{ duration: 0.35, ease: 'easeOut', delay: animations ? i * 0.015 : 0 }}
            />
          </span>
        ))}
      </div>
      <div className="profile-axis faint">
        <span className="ellipsis">{format(bins[0].from)}</span>
        <span className="ellipsis">{format(bins[bins.length - 1].to)}</span>
      </div>
    </section>
  );
}
