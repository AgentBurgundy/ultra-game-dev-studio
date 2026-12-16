declare module '*/autopilot/game/game.mjs' {
  export function mount(
    el: HTMLElement,
    tuning: Record<string, number>,
    seed?: number,
    design?: Record<string, string | number>
  ): () => void;
}

declare module '*/autopilot/game/sim.mjs' {
  export const defaults: Record<string, number>;
  export function validTuning(tuning: unknown): boolean;
}

declare module '*/autopilot/game/player.mjs' {
  export function mount(el: HTMLElement, build: import('./autopilotClient').GameBuild): Promise<() => void>;
}
