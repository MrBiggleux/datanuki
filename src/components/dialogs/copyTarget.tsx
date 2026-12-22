// Choix d'une connexion qui reçoit des lignes : partagé par la copie de tables
// (`CopyTablesDialog`) et l'extraction de lignes liées (`SubsetDialog`).

import { useMemo } from 'react';
import { useT } from '../../i18n';
import { realEngine } from '../../lib/backend';
import { workbenchConnection } from '../../lib/dataFileActions';
import { isWorkbench } from '../../lib/dataFiles';
import { copyRefusal } from '../../lib/tableCopy';
import { useConnections } from '../../store/connections';
import { confirm } from '../../store/ui';
import { connectionItems } from '../connectionItems';
import { ProviderBadge } from '../objectIcons';
import type { SelectItem } from '../Select';

/** Atelier « Données locales » pas encore créé : proposé quand même comme destination. */
const NEW_WORKBENCH = '__workbench__';

/**
 * Connexions rangées par dossiers comme à l'accueil ; celles qui ne peuvent rien recevoir
 * restent visibles, avec leur raison.
 */
export function useTargetConnections(): SelectItem<string>[] {
  const t = useT();
  const connections = useConnections((s) => s.list);
  return useMemo(
    () => [
      ...(realEngine && !connections.some(isWorkbench)
        ? [
            {
              value: NEW_WORKBENCH,
              label: t('dataFiles.workbenchName'),
              icon: <ProviderBadge provider="duckdb" size={16} />,
            },
          ]
        : []),
      ...connectionItems(connections, t).map((item) => {
        if (typeof item !== 'object') return item;
        const refusal = copyRefusal(connections.find((c) => c.id === item.value)!);
        return refusal ? { ...item, hint: t(`copy.refusals.${refusal}`), disabled: true } : item;
      }),
    ],
    [connections, t],
  );
}

/** Connexion choisie dans cette liste ; l'atelier est créé à son premier choix. */
export const targetConnection = async (value: string) =>
  value === NEW_WORKBENCH ? (await workbenchConnection()).id : value;

/** Confirmation attendue sous forme de promesse. */
export const ask = (confirmation: Omit<Parameters<typeof confirm>[0], 'onConfirm' | 'onCancel'>) =>
  new Promise<boolean>((resolve) =>
    confirm({ ...confirmation, onConfirm: () => resolve(true), onCancel: () => resolve(false) }),
  );
