declare module '*/autopilot/game/prop.mjs' {
  type Design = Record<string, string | number>;
  export const defaultProp: Readonly<Design>;
  export function validateProp(input: unknown): Design;
  export function createProp(design?: Design): import('three').Group;
  export function glb(design?: Design): Promise<Uint8Array<ArrayBuffer>>;
}
