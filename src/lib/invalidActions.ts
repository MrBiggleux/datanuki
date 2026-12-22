// Objet invalide (Oracle) : son code ouvert à l'endroit de l'erreur, et sa recompilation depuis
// l'arborescence (menu « Recompiler »), résultat notifié (erreurs de compilation comprises), catégorie de l'objet relue.

import { t } from '../i18n';
import { useSessions } from '../store/sessions';
import { notify } from '../store/toasts';
import { backend } from './backend';
import { allowStatements } from './safeguards';
import { refreshSchema } from './ddlActions';
import { COMPILE_TYPES, errorLine } from './invalidObjects';
import { openSource } from './actions';
import { locateErrors, mainErrors, partOf } from './sql/compileMarks';
import { afterRecompile } from './compileActions';
import type { CompileError, DbObject, SourcePart } from './types';

/**
 * Ouvre le code d'une unité invalide (la spécification ou le corps d'un package), à l'erreur
 * demandée, sinon à la première qui n'est pas la conséquence d'une autre.
 */
export const openInvalid = (
  tabId: string,
  object: DbObject,
  unit: { objectType: string; errors: CompileError[] },
  error?: CompileError,
) =>
  openSource(tabId, object, {
    part: partOf(unit.objectType),
    at: (sql) => {
      const [located] = locateErrors(sql, object, [{ ...unit, valid: false }]);
      const found = error
        ? located.errors.find((e) => e.error === error)
        : mainErrors(located).find((e) => e.from !== undefined);
      return found?.from ?? null;
    },
  });

/**
 * Recompile un objet : la spécification et le corps d'un package ou d'un type, sauf `part`. Le
 * résultat porte sur toutes ses unités : un corps resté invalide n'est pas annoncé valide.
 */
export async function recompileObject(tabId: string, object: DbObject, part?: SourcePart) {
  const type = COMPILE_TYPES[object.kind];
  if (!type) return;
  const objectType = part === 'body' ? `${type} BODY` : type;
  const compile = `ALTER ${type} ${object.schema}.${object.name} COMPILE${part === 'body' ? ' BODY' : ''}`;
  if (!(await allowStatements(tabId, [compile], { confirmRisky: false }))) return;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    const outcome = await backend.recompile(info.sessionId, object.schema, object.name, objectType);
    const units = await backend.compileState(info.sessionId, object).catch(() => []);
    const failing = units.filter(
      (u) => !u.valid && (!part || u.objectType.endsWith(' BODY') === (part === 'body')),
    );
    const errors = failing.length ? failing.flatMap((u) => u.errors) : outcome.errors;
    if (failing.length || !outcome.valid)
      notify.error(
        t('invalid.stillInvalid', { name: object.name }),
        errors.map(errorLine).join('\n') || t('invalid.noErrors'),
      );
    else notify.success(t('invalid.valid', { name: object.name }));
    if (units.length) void afterRecompile(tabId, object, units);
  } catch (error) {
    notify.error(t('invalid.recompile'), error);
  }
  refreshSchema(tabId, object.schema, [object.kind]);
}
