import { Rows3 } from 'lucide-react';
import { useT } from '../../i18n';
import { SAMPLE_TABLES } from '../../lib/aiSamples';
import { setSampleChoice, useSamplesOn } from '../../store/aiAnswers';
import { useAssist } from '../../store/assist';
import { useSettings } from '../../store/settings';
import { Switch } from '../ui';

/**
 * « Joindre un échantillon de données » des demandes d'une feuille (« Écrire avec l'IA » et
 * discussion) : cochée d'office ou non selon Réglages › IA, absente si le réglage ou le poste
 * (`DATANUKI_AI=nodata`) l'interdit.
 */
export function AiSampleSwitch({ sheetId, disabled }: { sheetId: string; disabled?: boolean }) {
  const t = useT();
  const mode = useSettings((s) => s.aiSamples);
  const rows = useSettings((s) => s.aiSampleRows);
  const on = useSamplesOn(sheetId);
  const forbidden = useAssist((s) => s.policy.noData);
  if (mode === 'never' || forbidden) return null;
  const hint = t('assist.samples.hint', { rows, tables: SAMPLE_TABLES });
  return (
    <label className={`ai-sample-switch${on ? ' on' : ''}`} title={hint}>
      <Switch
        on={on}
        disabled={disabled}
        label={t('assist.samples.attach')}
        onChange={(value) => setSampleChoice(sheetId, value)}
      />
      <Rows3 size={13} />
      <span className="ellipsis">{t('assist.samples.attach')}</span>
    </label>
  );
}
