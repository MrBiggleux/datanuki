// Débogueur PL/SQL de la démonstration (aucun Oracle derrière) : un interpréteur simulé qui
// parcourt les lignes exécutables du bloc lancé et de l'unité appelée (procédure, fonction,
// membre d'un package), avec points d'arrêt, pas à pas, pile et valeurs factices, pour voir
// l'interface (`DebugSheet`) fonctionner. Le vrai : `drivers/oracle_debug.rs`.

import type {
  DebugAction,
  DebugBreakpoint,
  DebugFrame,
  DebugState,
  DebugUnit,
  DebugValue,
} from '../types';

/** Code d'une unité tel qu'ALL_SOURCE le donne, tiré d'un script CREATE OR REPLACE. */
export function demoUnitLines(source: string, kind: string): string[] {
  const chunks = source.split(/^\/\s*$/m).map((c) => c.replace(/^\s*\n/, ''));
  const wantBody = /BODY/i.test(kind);
  const chunk =
    chunks.find((c) =>
      wantBody
        ? /^\s*CREATE\s+OR\s+REPLACE\s+\w+\s+BODY/i.test(c)
        : !/^\s*CREATE\s+OR\s+REPLACE\s+\w+\s+BODY/i.test(c),
    ) ?? chunks[0];
  const text = chunk.replace(/^\s*CREATE\s+OR\s+REPLACE\s+/i, '').replace(/\s+$/, '');
  return text.split('\n');
}

interface Step {
  unit: DebugUnit | null;
  line: number;
  /** Ligne du bloc qui a appelé l'unité (pile). */
  caller?: number;
}

const executable = (text: string) => {
  const t = text.trim();
  return (
    !!t &&
    !t.startsWith('--') &&
    !/^(DECLARE|BEGIN|EXCEPTION)$/i.test(t) &&
    !/^END\b/i.test(t) &&
    !/^(PROCEDURE|FUNCTION|PACKAGE|TRIGGER)\b/i.test(t) &&
    !/^\w+\s+[\w.%()]+(\s*:=.*)?;$/.test(t.replace(/CONSTANT\s+/i, '')) // déclaration
  );
};

/** Lignes exécutables (numéros) d'un corps BEGIN … END entre deux lignes. */
function bodyLines(lines: string[], from: number, to: number): number[] {
  const out: number[] = [];
  let inBody = false;
  for (let i = from; i < Math.min(to, lines.length); i++) {
    if (/^\s*BEGIN\b/i.test(lines[i])) inBody = true;
    else if (inBody && executable(lines[i])) out.push(i + 1);
  }
  return out;
}

/** Lignes du membre appelé d'un package (`pkg.member(`) ou de toute l'unité. */
function unitSteps(lines: string[], member: string | null): number[] {
  if (!member) return bodyLines(lines, 0, lines.length);
  const start = lines.findIndex((l) =>
    new RegExp(String.raw`^\s*(PROCEDURE|FUNCTION)\s+${member}\b`, 'i').test(l),
  );
  if (start < 0) return [];
  const end = lines.findIndex(
    (l, i) => i > start && new RegExp(String.raw`^\s*END\s+${member}\b`, 'i').test(l),
  );
  return bodyLines(lines, start, end < 0 ? lines.length : end + 1);
}

interface DemoDebug {
  steps: Step[];
  at: number;
  breakpoints: DebugBreakpoint[];
  output: string[];
  args: Record<string, string>;
}

const debugs = new Map<string, DemoDebug>();

const frameOf = (step: Step): DebugFrame[] =>
  step.unit
    ? [
        { unit: step.unit, line: step.line },
        { unit: null, line: step.caller ?? 1 },
      ]
    : [{ unit: null, line: step.line }];

const sameUnit = (a: DebugUnit | null, b: DebugUnit | null) =>
  !!a && !!b && a.name.toUpperCase() === b.name.toUpperCase() && a.kind === b.kind;

function stateOf(debug: DemoDebug, reason: string): DebugState {
  const step = debug.steps[debug.at];
  if (!step) return { terminated: true, reason: 'exit', frames: [], output: debug.output };
  return { terminated: false, reason, frames: frameOf(step) };
}

/**
 * Lance la simulation : le bloc, et l'unité qu'il appelle quand une de ses lignes la cite
 * (`unit` : celle ouverte dans la feuille, `unitLines` : son code).
 */
export function demoDebugStart(
  block: string,
  breakpoints: DebugBreakpoint[],
  unit: DebugUnit | null,
  unitLines: string[],
): { id: string; state: DebugState } {
  const blockLines = block.split('\n');
  const steps: Step[] = [];
  const args: Record<string, string> = {};
  for (const m of block.matchAll(/(\w+)\s*=>\s*([^,\n)]+)/g))
    args[m[1].toUpperCase()] = m[2].replace(/\/\*.*?\*\//g, '').trim();
  for (const line of bodyLines(blockLines, 0, blockLines.length)) {
    steps.push({ unit: null, line });
    const text = blockLines[line - 1];
    if (unit && new RegExp(String.raw`\b${unit.name}\b`, 'i').test(text)) {
      const member = /BODY/i.test(unit.kind)
        ? (text.match(new RegExp(String.raw`${unit.name}\.(\w+)`, 'i'))?.[1] ?? null)
        : null;
      for (const l of unitSteps(unitLines, member)) steps.push({ unit, line: l, caller: line });
    }
  }
  const id = crypto.randomUUID();
  const debug: DemoDebug = { steps, at: -1, breakpoints: [...breakpoints], output: [], args };
  debugs.set(id, debug);
  return {
    id,
    state: { terminated: false, reason: 'starting', frames: [{ unit: null, line: 1 }] },
  };
}

/** Fait « exécuter » la ligne courante : sa sortie DBMS_OUTPUT éventuelle. */
function execute(debug: DemoDebug, unitLines: string[], blockLines: string[]) {
  const step = debug.steps[debug.at];
  if (!step) return;
  const text = (step.unit ? unitLines : blockLines)[step.line - 1] ?? '';
  const put = text.match(/PUT_LINE\s*\(\s*'([^']*)'/i);
  if (put) debug.output.push(put[1]);
}

export function demoDebugStep(
  id: string,
  action: DebugAction,
  unitLines: string[],
  blockLines: string[],
): DebugState {
  const debug = debugs.get(id);
  if (!debug) return { terminated: true, reason: 'exit', frames: [] };
  const current = debug.steps[debug.at];
  const advance = () => {
    execute(debug, unitLines, blockLines);
    debug.at++;
  };
  if (action === 'continue') {
    do advance();
    while (
      debug.at < debug.steps.length &&
      !debug.breakpoints.some(
        (b) =>
          sameUnit(b.unit, debug.steps[debug.at].unit) && b.line === debug.steps[debug.at].line,
      )
    );
  } else if (action === 'step-out' && current?.unit) {
    do advance();
    while (debug.at < debug.steps.length && debug.steps[debug.at].unit);
  } else if (action === 'step-over' && current && !current.unit) {
    do advance();
    while (debug.at < debug.steps.length && debug.steps[debug.at].unit);
  } else advance();
  const state = stateOf(debug, action === 'continue' ? 'breakpoint' : 'line');
  if (state.terminated) debugs.delete(id);
  return state;
}

/** Valeurs factices et stables : arguments du bloc, sinon un nombre tiré du nom. */
export function demoDebugValues(id: string, frame: number, names: string[]): DebugValue[] {
  const debug = debugs.get(id);
  return names.map((name) => {
    const arg = debug?.args[name.toUpperCase()];
    if (arg !== undefined)
      return arg.toUpperCase() === 'NULL'
        ? { name, value: null, status: 'null' }
        : { name, value: arg.replace(/^'|'$/g, ''), status: 'ok' };
    if (frame > 0 && !/^v_/i.test(name)) return { name, value: null, status: 'unknown' };
    const seed = [...name].reduce((n, c) => n + c.charCodeAt(0), (debug?.at ?? 0) * 3);
    return { name, value: String(1000 + (seed % 97) * 11), status: 'ok' };
  });
}

export function demoDebugBreakpoints(id: string, breakpoints: DebugBreakpoint[]) {
  debugs.get(id)?.breakpoints.push(...breakpoints);
  return [];
}

export function demoDebugStop(id: string): DebugState {
  const debug = debugs.get(id);
  debugs.delete(id);
  return { terminated: true, reason: 'abort', frames: [], output: debug?.output ?? [] };
}
