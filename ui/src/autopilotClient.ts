import { call } from './game';
import { validTuning } from '../../autopilot/game/sim.mjs';
import { validateProp } from '../../autopilot/game/prop.mjs';

export type GamePlan = {
  genre: string; title: string; theme: string; hero: string; heroColor: string; good: string; goodColor: string;
  bad: string; badColor: string; difficulty: string; length: string;
};
export type Action = 'status' | 'start' | 'pause' | 'step' | 'rollback' | 'design' | 'adopt';
export type Design = Record<string, string | number>;
export type GameBuild = {
  id: string; title: string; goal: string; controls: string; theme: string;
  code: string; prompt: string; revision: number; program?: unknown; plan?: GamePlan;
};
export type Creation = {
  phase: 'idle' | 'writing' | 'testing' | 'repairing' | 'failed' | 'ready';
  message: string; model: string; attempt: number; build: GameBuild | null;
  continuous: boolean; canUndo: boolean; library: {id: string; title: string}[];
};
type CreationAction = 'create_status' | 'create' | 'revise' | 'cancel_creation' | 'undo_creation' | 'load_creation' | 'iterate_creation';
export async function createRequest(target: string, action: CreationAction, prompt?: string, expectedId?: string): Promise<Creation> {
  if (window.__TAURI__?.preview) throw Error('Open the desktop app to connect your worker.');
  const result = await call<Creation | {error: string}>('autopilot_request', {
    target: target.trim(), request: { action, prompt, expectedId },
  });
  if ('error' in result) throw Error(result.error);
  const build = result.build;
  if (!['idle','writing','testing','repairing','failed','ready'].includes(result.phase)
    || typeof result.model !== 'string' || typeof result.message !== 'string'
    || !Array.isArray(result.library) || !result.library.every(g => typeof g?.title === 'string' && typeof g.id === 'string')
    || (build !== null && (!build || !Number.isSafeInteger(build.revision) || build.code?.length > 12000
      || ![build.id,build.title,build.goal,build.prompt,build.theme,build.controls,build.code].every(v => typeof v === 'string'))))
    throw Error('Update the server worker to enable game creation.');
  localStorage.setItem(key, target.trim());
  return result;
}
export type Build = {
  score: number;
  metrics: Record<string, number>;
  tuning: Record<string, number>;
  revision: number;
  prop: Design;
};
export type Experiment = {
  id: number;
  at: number;
  outcome: 'kept' | 'rejected' | 'rollback' | 'error' | 'played' | 'draft';
  summary: string;
  score: number | null;
};
export type PilotStatus = {
  running: boolean;
  phase: 'paused' | 'waiting' | 'thinking' | 'testing' | 'retrying' | 'resting' | 'queued';
  message: string;
  nextAt: number | null;
  model: string;
  iterations: number;
  accepted: number;
  canRollback: boolean;
  best: Build;
  original: Build;
  history: Experiment[];
  draft: Design | null;
};

const key = 'ultra.autopilot.target';
function validBuild(build: Build): boolean {
  return Number.isSafeInteger(build?.revision) && Number.isFinite(build.score)
    && validTuning(build.tuning) && !!validateProp(build.prop);
}
function validReport(report: PilotStatus): boolean {
  try {
    return validBuild(report.best) && validBuild(report.original)
      && (report.draft === null || !!validateProp(report.draft))
      && typeof report.running === 'boolean' && typeof report.model === 'string'
      && typeof report.message === 'string' && typeof report.canRollback === 'boolean'
      && ['paused','waiting','thinking','testing','retrying','resting','queued'].includes(report.phase)
      && Number.isSafeInteger(report.iterations) && Number.isSafeInteger(report.accepted)
      && Array.isArray(report.history) && report.history.every(item =>
        Number.isSafeInteger(item.id) && Number.isFinite(item.at) && typeof item.summary === 'string'
        && typeof item.outcome === 'string' && (item.score === null || Number.isFinite(item.score)));
  } catch { return false; }
}
export async function getTarget(): Promise<string> {
  if (window.__TAURI__?.preview) return '';
  return localStorage.getItem(key) || await call<string>('autopilot_target', {});
}
export async function send(target: string, action: Action): Promise<PilotStatus> {
  if (window.__TAURI__?.preview) throw Error('Open the desktop app to connect to your worker.');
  const result = await call<PilotStatus | { error: string }>('autopilot_request', {
    target: target.trim(), request: { action },
  });
  if ('error' in result) throw Error(result.error);
  if (!validReport(result))
    throw Error('The server returned an incompatible Autopilot report. Update the worker.');
  localStorage.setItem(key, target.trim());
  return result;
}
