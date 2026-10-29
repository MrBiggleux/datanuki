import { useT } from '../../i18n';
import { formatDuration } from '../../lib/format';
import { healthStatus, useHealth } from '../../store/health';
import { errorText } from '../../store/toasts';
import { StatusIcon } from '../dialogs/ConnectionCheckDialog';

/**
 * Résultat de la dernière vérification d'une connexion (tuile, ligne de la liste) ; rien tant
 * qu'elle n'a pas été vérifiée.
 */
export function HealthDot({ id, size = 14 }: { id: string; size?: number }) {
  const t = useT();
  // Astuce React : deux sélecteurs étroits ; la tuile ne se redessine que si sa propre
  // vérification change, pas à chaque résultat d'une autre connexion.
  const check = useHealth((s) => s.results[id]);
  const running = useHealth((s) => !!s.running[id]);
  const status = healthStatus(check, running);
  if (status === 'unknown') return null;
  const title =
    status === 'ok'
      ? t('check.dot.ok', { ms: check?.ms == null ? '?' : formatDuration(check.ms) })
      : status === 'failed'
        ? t('check.dot.failed', { error: errorText(check?.error) })
        : t(`check.dot.${status}`);
  return (
    <span className={`health-dot ${status}`} title={title} role="img" aria-label={title}>
      <StatusIcon status={status} size={size} />
    </span>
  );
}
