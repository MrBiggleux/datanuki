// Diagnostic guidé (#110, phase 3) : un symptôme (« la base est lente depuis 10 h »), puis un
// agent IA qui choisit, étape par étape, des lectures dans un catalogue fermé ; Datanuki les
// exécute et lui en rend le résultat, jusqu'au diagnostic. Sans état, testé (`tools.test.ts`).
//
// Garde-fous :
// - l'IA n'exécute rien et n'écrit jamais de SQL exécuté : elle ne fait que nommer des outils
//   de la liste (contrôles du bilan de santé, sessions, paramètres, stockage, tâches), lus en
//   lecture seule par Datanuki ; un nom inconnu n'est pas exécuté ;
// - ce qui part vers le modèle ne porte pas de données : noms d'objets, réglages et mesures, et
//   le texte des requêtes sans ses littéraux (`stripLiterals`, `withoutData`) ; jamais de nom de
//   compte, de machine ni de programme des sessions, ni le texte ou les messages des tâches.
// Textes envoyés en anglais (la consigne du modèle l'est aussi) ; la réponse vient dans la
// langue de l'utilisateur.

import { translate, type MessageKey, type Translate } from '../../i18n';
import {
  ACTIVITY_FAMILIES,
  activeCount,
  activityFamily,
  type ActivitySample,
} from '../activityChart';
import { adminSupported } from '../admin/model';
import type { ParameterList } from '../admin/parameters';
import type { JobList } from '../admin/jobs';
import { fillRatio, type StorageList } from '../admin/storage';
import { withoutData } from '../checkup/ai';
import {
  checksFor,
  formatBytes,
  formatDuration,
  type CheckId,
  type CheckResult,
} from '../checkup/model';
import { QUERY_CHECKS } from '../checkup/queries';
import { findingText, unavailableText } from '../checkup/report';
import type { Dialect } from '../sql/dialect';
import { stripLiterals } from '../sql/literals';
import type { Activity, Provider } from '../types';

const en: Translate = (key, params) => translate('en', key, params);
/** Nombres et tailles des textes envoyés (anglais). */
const LOCALE = 'en-US';

/** Bases du diagnostic guidé : des serveurs, avec leurs sessions et leur administration. */
const DIAGNOSIS_PROVIDERS: readonly Provider[] = [
  'postgres',
  'sql-server',
  'oracle',
  'mysql',
  'mariadb',
];

export const diagnosisSupported = (provider: Provider) => DIAGNOSIS_PROVIDERS.includes(provider);

/** Lectures qui ne sont pas des contrôles du bilan. */
export const READ_TOOLS = [
  'sessions',
  'activityTrend',
  'structure',
  'parameters',
  'storage',
  'jobs',
] as const;
export type ReadTool = (typeof READ_TOOLS)[number];

/** Outil du catalogue : un contrôle par requête du bilan, ou une autre lecture. */
export type DiagnosisToolId = CheckId | ReadTool;

/** Lectures qui changent d'un instant à l'autre : relues si le modèle les redemande. */
export const LIVE_TOOLS: ReadonlySet<DiagnosisToolId> = new Set(['sessions', 'activityTrend']);

/** Étapes de lecture au plus avant le diagnostic. */
export const MAX_STEPS = 4;
/** Outils au plus par étape. */
export const MAX_TOOLS = 4;

export interface DiagnosisTool {
  id: DiagnosisToolId;
  /** Ce que l'outil lit, pour le modèle (anglais). */
  description: string;
}

const READ_DESCRIPTIONS: Record<ReadTool, string> = {
  sessions:
    'Live server sessions right now: counts of open, active and blocked sessions, active ones by kind of work (cpu, io, commit, network, lock, other), most frequent waits, blocking sessions, and the longest-running statements (literals removed).',
  activityTrend:
    "Active sessions over the last minutes, per minute and kind of work, from the readings of Datanuki's activity center (only while it was open).",
  structure:
    'Structure checks of the current schema: foreign keys without an index, redundant indexes, tables without a primary key.',
  parameters:
    'Server parameters changed from their defaults (name, value, default, pending restart).',
  storage:
    'Storage: tablespaces, filegroups or databases with used, allocated and maximum size, fullest first.',
  jobs: 'Scheduled jobs: scheduler state, failed and running jobs, most recent runs with their status and duration (no job text).',
};

/** Contrôle du bilan, décrit au modèle : titre et pourquoi il compte. */
const checkDescription = (id: CheckId) =>
  `${en(`checkup.checks.${id}.title` as MessageKey)}: ${en(`checkup.checks.${id}.why` as MessageKey)}`;

/**
 * Catalogue d'une base : les lectures de l'activité d'abord, puis les contrôles par requête du
 * bilan, la structure et l'administration. `trend` : historique du centre d'activité disponible.
 */
export function diagnosisTools(provider: Provider, options: { trend: boolean }): DiagnosisTool[] {
  if (!diagnosisSupported(provider)) return [];
  const read = (id: ReadTool): DiagnosisTool => ({ id, description: READ_DESCRIPTIONS[id] });
  return [
    read('sessions'),
    ...(options.trend ? [read('activityTrend')] : []),
    ...checksFor(QUERY_CHECKS, provider).map((c) => ({
      id: c.id,
      description: checkDescription(c.id),
    })),
    read('structure'),
    ...(['parameters', 'storage', 'jobs'] as const)
      .filter((s) => adminSupported(provider, s))
      .map(read),
  ];
}

/** Catalogue en texte, pour la consigne : une ligne par outil. */
export const catalogText = (tools: readonly DiagnosisTool[]) =>
  tools.map((tool) => `- ${tool.id}: ${tool.description}`).join('\n');

/* Réponses du modèle. */

/** Réponse lue : des outils à exécuter, ou le diagnostic (Markdown). */
export type DiagnosisReply =
  | {
      kind: 'tools';
      /** Ce que le modèle veut vérifier (une phrase, langue de l'utilisateur). */
      reason: string;
      tools: DiagnosisToolId[];
      /** Noms demandés hors du catalogue (jamais exécutés). */
      unknown: string[];
    }
  | { kind: 'answer'; text: string };

const FENCE = /```(?:json)?\s*\n?([\s\S]*?)```/i;

/** Objet JSON d'une demande d'outils (`{"reason": …, "tools": […]}`), sinon `null`. */
function requestOf(text: string): { reason?: unknown; tools: unknown[] } | null {
  const trimmed = text.trim();
  const candidates = [FENCE.exec(trimmed)?.[1], trimmed.startsWith('{') ? trimmed : undefined];
  for (const candidate of candidates) {
    if (!candidate) continue;
    // Objet seul, ou premier objet d'un texte qui en contient un.
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) continue;
    try {
      const value: unknown = JSON.parse(candidate.slice(start, end + 1));
      if (value && typeof value === 'object' && Array.isArray((value as { tools?: unknown }).tools))
        return value as { reason?: unknown; tools: unknown[] };
    } catch {
      // Pas du JSON : une réponse en Markdown.
    }
  }
  return null;
}

/**
 * Lit une réponse du modèle : demande d'outils (JSON, seul ou dans un bloc ```json) limitée au
 * catalogue `allowed` et à `MAX_TOOLS`, sans doublon ; sinon, le diagnostic.
 */
export function parseReply(text: string, allowed: readonly DiagnosisToolId[]): DiagnosisReply {
  const request = requestOf(text);
  if (!request) return { kind: 'answer', text: text.trim() };
  const known = new Set<string>(allowed);
  const tools: DiagnosisToolId[] = [];
  const unknown: string[] = [];
  for (const raw of request.tools) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id) continue;
    if (!known.has(id)) {
      if (!unknown.includes(id)) unknown.push(id);
    } else if (!tools.includes(id as DiagnosisToolId) && tools.length < MAX_TOOLS)
      tools.push(id as DiagnosisToolId);
  }
  // Texte autour du bloc JSON : la raison, si le JSON n'en donne pas.
  const outside = text.replace(FENCE, '').trim();
  const reason =
    typeof request.reason === 'string' && request.reason.trim()
      ? request.reason.trim()
      : outside.startsWith('{')
        ? ''
        : outside;
  return { kind: 'tools', reason, tools, unknown };
}

/**
 * Début de réponse qui ressemble à une demande d'outils (JSON) : l'interface affiche « choix
 * des lectures » plutôt que le JSON en train d'arriver.
 */
export function looksLikeRequest(partial: string): boolean {
  const text = partial.trimStart();
  if (!text) return true;
  return text.startsWith('{') || '```json'.startsWith(text) || /^```(json)?\s*(\n|\{)/i.test(text);
}

/* Résultats envoyés au modèle. */

/** Texte d'un résultat borné (un outil ne doit pas remplir tout le contexte). */
export const RESULT_CHARS = 4000;

const bounded = (text: string, max = RESULT_CHARS) =>
  text.length > max ? `${text.slice(0, max - 1)}…\n[truncated]` : text;

const title = (id: CheckId) => en(`checkup.checks.${id}.title` as MessageKey);

/** Résultat d'un contrôle du bilan : constats sans littéraux, ou pourquoi il n'a pas été lu. */
export function checkBrief(result: CheckResult, dialect: Dialect): string {
  const head = `${title(result.id)} (${result.category})`;
  if (result.status === 'unavailable')
    return `${head}: not checked. ${unavailableText(en, result)}`;
  if (result.status === 'failed') return `${head}: the check failed.`;
  if (!result.findings.length) return `${head}: no finding.`;
  const lines = result.findings.map((finding) => {
    const f = withoutData(finding, dialect);
    // Correction proposée par le bilan, sur une ligne (sans littéraux, comme le constat).
    const fix = f.script?.replace(/\s+/g, ' ').trim();
    return `- [${f.severity}] ${findingText(en, f)}${fix ? `\n  Proposed fix: ${fix.length > 300 ? `${fix.slice(0, 299)}…` : fix}` : ''}`;
  });
  return `${head}: ${result.findings.length} finding(s):\n${lines.join('\n')}`;
}

/** Résultats des contrôles de structure (un seul outil). */
export const structureBrief = (results: readonly CheckResult[], dialect: Dialect) =>
  results.map((r) => checkBrief(r, dialect)).join('\n');

/** Instructions longues citées au plus dans le résultat des sessions. */
const LONGEST = 5;
/** Attentes citées au plus. */
const WAITS = 8;

/**
 * Sessions du serveur à l'instant : décomptes, familles, attentes, blocages et instructions les
 * plus longues (sans littéraux). Ni compte, ni machine, ni programme.
 */
export function sessionsBrief(provider: Provider, activity: Activity, dialect: Dialect): string {
  const sessions = activity.sessions.filter((s) => !s.current);
  const active = sessions.filter((s) => s.active || s.blockedBy.length);
  const blocked = sessions.filter((s) => s.blockedBy.length);
  const lines = [
    `Sessions right now (Datanuki's own excluded): ${sessions.length} open, ${active.length} active, ${blocked.length} blocked by a lock.`,
  ];
  if (activity.limited)
    lines.push('The account sees only its own sessions: the server-wide view is not available.');
  if (active.length) {
    const families = new Map<string, number>();
    for (const s of active) {
      const family = activityFamily(provider, s);
      families.set(family, (families.get(family) ?? 0) + 1);
    }
    lines.push(
      `Active sessions by kind of work: ${ACTIVITY_FAMILIES.filter((f) => families.has(f))
        .map((f) => `${f} ${families.get(f)}`)
        .join(', ')}.`,
    );
    const waits = new Map<string, number>();
    for (const s of active) if (s.wait?.trim()) waits.set(s.wait, (waits.get(s.wait) ?? 0) + 1);
    if (waits.size)
      lines.push(
        `Most frequent waits of active sessions: ${[...waits]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, WAITS)
          .map(([wait, count]) => `${wait} (${count})`)
          .join(', ')}.`,
      );
  }
  // Bloqueurs : sessions qui en bloquent d'autres, et ce qu'elles font elles-mêmes.
  const blockers = new Map<string, number>();
  for (const s of blocked)
    for (const id of s.blockedBy) blockers.set(id, (blockers.get(id) ?? 0) + 1);
  if (blockers.size) {
    lines.push('Blocking sessions:');
    for (const [id, count] of [...blockers].sort((a, b) => b[1] - a[1])) {
      const s = sessions.find((x) => x.id === id);
      const doing = !s
        ? 'not visible'
        : s.active
          ? `running${s.wait ? `, waiting on ${s.wait}` : ''}${s.elapsedMs !== null ? ` for ${formatDuration(LOCALE, s.elapsedMs / 1000)}` : ''}`
          : `idle${s.state ? ` (${s.state})` : ''}: likely an open transaction holding locks`;
      lines.push(`- session ${id} blocks ${count} session(s); it is ${doing}`);
    }
  }
  const longest = active
    .filter((s) => s.elapsedMs !== null && s.query?.trim())
    .sort((a, b) => (b.elapsedMs ?? 0) - (a.elapsedMs ?? 0))
    .slice(0, LONGEST);
  if (longest.length) {
    lines.push('Longest-running active statements (literals replaced by ?):');
    for (const s of longest) {
      const sql = stripLiterals(s.query ?? '', dialect)
        .replace(/\s+/g, ' ')
        .trim();
      const extra = [s.wait && `wait ${s.wait}`, s.blockedBy.length && 'blocked']
        .filter(Boolean)
        .join(', ');
      lines.push(
        `- ${formatDuration(LOCALE, (s.elapsedMs ?? 0) / 1000)}${extra ? ` (${extra})` : ''}: ${sql.length > 300 ? `${sql.slice(0, 299)}…` : sql}`,
      );
    }
  }
  return bounded(lines.join('\n'));
}

/**
 * Sessions actives des dernières minutes, moyenne par minute et par famille. `time` : heure
 * locale d'un instant (« 10:02 »).
 */
export function trendBrief(
  samples: readonly ActivitySample[],
  time: (at: number) => string,
): string {
  if (!samples.length) return 'No reading of the activity center yet.';
  const minutes = new Map<number, ActivitySample[]>();
  for (const s of samples) {
    const minute = Math.floor(s.at / 60_000);
    minutes.set(minute, [...(minutes.get(minute) ?? []), s]);
  }
  const avg = (list: ActivitySample[], value: (s: ActivitySample) => number) =>
    Math.round((list.reduce((sum, s) => sum + value(s), 0) / list.length) * 10) / 10;
  const lines = [
    `Active sessions per minute (average of the readings; minutes without a reading are missing), ${time(samples[0].at)} to ${time(samples[samples.length - 1].at)}:`,
  ];
  for (const [minute, list] of [...minutes].sort((a, b) => a[0] - b[0])) {
    const families = ACTIVITY_FAMILIES.map((f) => [f, avg(list, (s) => s.counts[f])] as const)
      .filter(([, v]) => v > 0)
      .map(([f, v]) => `${f} ${v}`)
      .join(', ');
    lines.push(
      `- ${time(minute * 60_000)}: ${avg(list, activeCount)} active${families ? ` (${families})` : ''}, ${avg(list, (s) => s.blocked)} blocked, ${avg(list, (s) => s.sessions)} open`,
    );
  }
  return bounded(lines.join('\n'));
}

/** Paramètres cités au plus. */
const PARAMETERS = 80;

/** Paramètres changés par rapport au défaut (ou dont on ne sait pas s'ils le sont). */
export function parametersBrief(list: ParameterList): string {
  const changed = list.parameters.filter((p) => p.modified !== false);
  const lines = [
    `Parameters changed from their defaults: ${changed.length} (of ${list.parameters.length}).`,
  ];
  for (const p of changed.slice(0, PARAMETERS)) {
    const details = [
      p.defaultValue !== null && `default ${p.defaultValue || "''"}`,
      p.modified === null && 'default unknown',
      p.pending !== null && `pending restart: ${p.pending || 'unknown value'}`,
      p.level === 'database' && 'database-level',
    ].filter(Boolean);
    lines.push(
      `- ${p.name} = ${p.value || "''"}${details.length ? ` (${details.join('; ')})` : ''}`,
    );
  }
  if (changed.length > PARAMETERS) lines.push(`- … and ${changed.length - PARAMETERS} more.`);
  if (list.pdb) lines.push('Connected to a pluggable database (PDB).');
  return bounded(lines.join('\n'));
}

/** Groupes de stockage cités au plus. */
const GROUPS = 25;

/** Stockage : groupes du plus rempli au moins rempli. */
export function storageBrief(list: StorageList): string {
  const size = (bytes: number | null) => (bytes === null ? 'unknown' : formatBytes(LOCALE, bytes));
  const groups = [...list.groups].sort((a, b) => (fillRatio(b) ?? -1) - (fillRatio(a) ?? -1));
  const lines = [
    `Storage${list.database ? ` of database ${list.database}` : ''}: ${groups.length} group(s), fullest first.`,
  ];
  for (const g of groups.slice(0, GROUPS)) {
    const ratio = fillRatio(g);
    const max =
      g.max !== null
        ? `, max ${size(g.max)}`
        : g.items.some((i) => i.unlimited)
          ? ', can grow without limit'
          : '';
    lines.push(
      `- ${g.name} (${g.kind}${g.system ? ', system' : ''}): used ${size(g.used)} of ${size(g.size)}${max}${ratio !== null ? `, ${Math.round(ratio * 100)}% full` : ''}${g.status ? `, ${g.status}` : ''}`,
    );
  }
  if (groups.length > GROUPS) lines.push(`- … and ${groups.length - GROUPS} more.`);
  return bounded(lines.join('\n'));
}

/** Tâches citées au plus. */
const JOBS = 15;

/**
 * Tâches planifiées : état du planificateur, en échec, en cours, puis les dernières exécutions.
 * Ni le texte de la tâche ni ses messages (ils peuvent porter des valeurs).
 */
export function jobsBrief(list: JobList): string {
  const jobs = list.jobs.filter((j) => !j.system);
  const failed = jobs.filter((j) => j.lastStatus === 'failed');
  const running = jobs.filter((j) => j.running);
  const lines = [
    `Scheduler: ${list.scheduler}. Jobs: ${jobs.length}, ${failed.length} failed on their last run, ${running.length} running now.`,
  ];
  const line = (j: (typeof jobs)[number]) =>
    `- ${j.name}${j.enabled ? '' : ' (disabled)'}${j.running ? ' (running)' : ''}: last run ${j.lastRun ?? 'never'}${j.lastStatus ? `, ${j.lastStatus}` : ''}${j.lastDuration !== null ? `, took ${formatDuration(LOCALE, j.lastDuration)}` : ''}${j.nextRun ? `, next ${j.nextRun}` : ''}${j.schedule ? `, schedule ${j.schedule}` : ''}`;
  const recent = [...jobs]
    .filter((j) => j.lastRun)
    .sort((a, b) => (b.lastRun ?? '').localeCompare(a.lastRun ?? ''));
  const cited = [...new Set([...failed, ...running, ...recent])].slice(0, JOBS);
  if (cited.length) lines.push('Failed, running, then most recent jobs:', ...cited.map(line));
  return bounded(lines.join('\n'));
}

/* Étapes envoyées au moteur. */

/** Étape déjà faite, pour le modèle : ce qu'il voulait vérifier et ce qui a été lu. */
export interface StepBrief {
  reason: string;
  results: string;
}

/** Résultats d'une étape en un texte : un bloc par outil. */
export function stepResults(
  results: readonly { tool: string; text: string }[],
  unknown: readonly string[] = [],
): string {
  const blocks = results.map((r) => `[${r.tool}]\n${r.text}`);
  if (unknown.length)
    blocks.push(`[not run]\nUnknown tools (not in the catalog): ${unknown.join(', ')}.`);
  return blocks.join('\n\n');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Heure locale d'un instant (« 10:02 »). */
export const clockTime = (at: number) => {
  const date = new Date(at);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** Date et heure locales avec le décalage (« 2026-12-17 10:42 (UTC+01:00) »), pour le modèle. */
export function localNow(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())} (UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)})`;
}
