/** A sample sprite sheet drawn in code: an eight-frame walk cycle, 32x32 per
 *  frame. It exists so the sprite preview has real pixels to show without a
 *  generated asset, and every frame is deterministic. */

export const SPRITE = {
  name: 'hopper-walk',
  frameSize: 32,
  frames: 8,
  fps: 10,
};

const C = {
  shadow: 'rgba(0, 0, 0, 0.35)',
  body: '#6ea8ff',
  bodyDark: '#4c7fd6',
  head: '#e5e9f0',
  visor: '#1b2430',
  limb: '#4c566a',
  foot: '#2e3440',
  antenna: '#f0705f',
};

const px = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
};

/** Draws one frame with its top-left corner at (ox, oy), in pixel units. */
export function drawSpriteFrame(
  ctx: CanvasRenderingContext2D,
  frame: number,
  ox: number,
  oy: number
) {
  const phase = (frame / SPRITE.frames) * Math.PI * 2;
  const swing = Math.sin(phase);
  const bob = Math.round(Math.abs(Math.cos(phase)) * 1.4);
  const legA = Math.round(swing * 2);
  const legB = -legA;
  const armA = Math.round(swing * 2);

  // Ground shadow, then the far limbs so the body covers them.
  px(ctx, ox + 8, oy + 28, 16, 2, C.shadow);
  px(ctx, ox + 10, oy + 27, 12, 1, C.shadow);

  px(ctx, ox + 12, oy + 24 + legB, 3, 5, C.limb);
  px(ctx, ox + 11, oy + 28 + legB, 5, 2, C.foot);
  px(ctx, ox + 8, oy + 15 - bob + armA, 2, 6, C.limb);

  // Body.
  px(ctx, ox + 10, oy + 14 - bob, 12, 11, C.body);
  px(ctx, ox + 10, oy + 22 - bob, 12, 3, C.bodyDark);

  // Head, visor, antenna.
  px(ctx, ox + 9, oy + 4 - bob, 14, 10, C.head);
  px(ctx, ox + 11, oy + 7 - bob, 10, 3, C.visor);
  px(ctx, ox + 15, oy + 1 - bob, 2, 3, C.limb);
  px(ctx, ox + 14, oy + 0 - bob, 4, 2, C.antenna);

  // Near limbs, drawn last so they sit in front.
  px(ctx, ox + 17, oy + 24 + legA, 3, 5, C.limb);
  px(ctx, ox + 16, oy + 28 + legA, 5, 2, C.foot);
  px(ctx, ox + 22, oy + 15 - bob - armA, 2, 6, C.limb);
}

/** The whole sheet: frames left to right, one row. */
export function drawSpriteSheet(ctx: CanvasRenderingContext2D) {
  for (let i = 0; i < SPRITE.frames; i++) {
    drawSpriteFrame(ctx, i, i * SPRITE.frameSize, 0);
  }
}
