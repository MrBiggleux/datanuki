// Exécution des commandes du menu de l'arborescence (`treeCommands.ts`) : script affiché et
// confirmé, exécuté dans la session de l'onglet (garde-fous de la connexion compris), puis
// dossiers concernés relus. Objets d'un dossier pas encore déplié : lus au moment du clic.

import { t } from '../i18n';
import { useSessions } from '../store/sessions';
import { useTree } from '../store/tree';
import { notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { backend } from './backend';
import { refreshSchema, runScript } from './ddlActions';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { splitStatements } from './sql/split';
import { TABLE_CHILDREN, type DbObject, type ObjectKind, type Provider } from './types';

/** Ce que la commande relit une fois faite. */
export interface CommandRefresh {
  schema: string;
  kinds: ObjectKind[];
  table?: string;
}

/**
 * Confirme puis exécute `statements` ; `title` : titre de la confirmation et de la
 * notification. Rien n'est fait sans instruction (base sans cette commande).
 */
export async function runTreeCommand(
  tabId: string,
  provider: Provider,
  command: { title: string; statements: string[]; refresh: CommandRefresh; danger?: boolean },
) {
  if (!command.statements.length) {
    notify.flash(t('treeCommands.nothing'));
    return;
  }
  const ok = await new Promise<boolean>((resolve) =>
    confirm({
      title: command.title,
      message: t('treeCommands.confirm', { count: command.statements.length }),
      confirm: t('treeCommands.run'),
      danger: command.danger,
      script: { dialect: PROVIDER_DIALECTS[provider], statements: command.statements },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
  if (!ok) return;
  const failure = await runScript(tabId, command.statements);
  // Index 0 : rien d'envoyé (garde-fous refusés, session absente).
  if (failure)
    notify.error(
      failure.index
        ? t('treeCommands.failed', { title: command.title, index: failure.index })
        : command.title,
      failure.error ?? undefined,
    );
  else notify.success(command.title, t('treeCommands.done', { count: command.statements.length }));
  const { schema, kinds, table } = command.refresh;
  refreshSchema(tabId, schema, kinds, table);
  // Sous-dossiers de la table (index, clés, contraintes, déclencheurs) relus eux aussi.
  if (table)
    for (const kind of TABLE_CHILDREN.slice(1))
      void useTree.getState().loadTableObjects(tabId, schema, table, kind, true);
}

/** Instructions d'un script (bloc PL/SQL terminé par `/` compris), découpées selon la base. */
export function scriptStatements(provider: Provider, script: string): string[] {
  return splitStatements(script, PROVIDER_DIALECTS[provider]).map((s) => s.text.trim());
}

/** Objets d'un dossier du schéma : ceux déjà lus par l'arborescence, sinon relus. */
export async function folderObjects(
  tabId: string,
  schema: string,
  kind: ObjectKind,
  loaded?: DbObject[],
): Promise<DbObject[]> {
  if (loaded) return loaded;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return [];
  return backend.objects(info.sessionId, schema, kind).catch((error) => {
    notify.error(t('workspace.tree.error'), error);
    return [];
  });
}

/** Index, clés ou contraintes d'une table, lus au moment du clic. */
export async function tableObjects(
  tabId: string,
  schema: string,
  table: string,
  kind: ObjectKind,
): Promise<DbObject[]> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return [];
  return backend.tableObjects(info.sessionId, schema, table, kind).catch((error) => {
    notify.error(t('workspace.tree.error'), error);
    return [];
  });
}
