import { useEffect, useMemo, useRef, useState } from 'react';
import { Segmented } from './kit';
import { drawSpriteSheet, SPRITE } from './spritesample';

const FRAME = SPRITE.frameSize;

const drawChecker = (ctx: CanvasRenderingContext2D, w: number, h: number, size: number) => {
  for (let y = 0; y < h; y += size) {
    for (let x = 0; x < w; x += size) {
      ctx.fillStyle = (x / size + y / size) % 2 === 0 ? '#12151c' : '#191d27';
      ctx.fillRect(x, y, size, size);
    }
  }
};

/** The sheet is drawn once at native size and then scaled with smoothing off,
 *  which is what keeps pixel art crisp instead of blurry. */
export function SpritePreview() {
  const sheetRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<HTMLCanvasElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [fps, setFps] = useState(SPRITE.fps);
  const [zoom, setZoom] = useState(4);
  const [grid, setGrid] = useState(true);
  const [ready, setReady] = useState(false);

  const offsheet = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = SPRITE.frames * FRAME;
    canvas.height = FRAME;
    const ctx = canvas.getContext('2d');
    if (ctx) drawSpriteSheet(ctx);
    return canvas;
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setFrame((f) => (f + 1) % SPRITE.frames);
    }, Math.round(1000 / fps));
    return () => window.clearInterval(id);
  }, [playing, fps]);

  useEffect(() => {
    const canvas = animRef.current;
    if (!canvas) return;
    const size = FRAME * zoom;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    drawChecker(ctx, size, size, Math.max(4, zoom * 2));
    ctx.drawImage(offsheet, frame * FRAME, 0, FRAME, FRAME, 0, 0, size, size);
    if (grid && zoom >= 4) {
      ctx.strokeStyle = 'rgba(110, 168, 255, 0.14)';
      ctx.lineWidth = 1;
      for (let i = 1; i < FRAME; i++) {
        ctx.beginPath();
        ctx.moveTo(i * zoom + 0.5, 0);
        ctx.lineTo(i * zoom + 0.5, size);
        ctx.moveTo(0, i * zoom + 0.5);
        ctx.lineTo(size, i * zoom + 0.5);
        ctx.stroke();
      }
    }
  }, [offsheet, frame, zoom, grid]);

  useEffect(() => {
    const canvas = sheetRef.current;
    if (!canvas) return;
    const scale = 2;
    const cell = FRAME * scale;
    const w = SPRITE.frames * cell;
    const h = cell + 16;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < SPRITE.frames; i++) {
      const x = i * cell;
      ctx.save();
      ctx.translate(x, 16);
      drawChecker(ctx, cell, cell, 4);
      ctx.restore();
      ctx.drawImage(offsheet, i * FRAME, 0, FRAME, FRAME, x, 16, cell, cell);
      ctx.fillStyle = i === frame ? '#6ea8ff' : '#6c7486';
      ctx.font = '10px ui-monospace, Consolas, monospace';
      ctx.fillText(String(i), x + 4, 11);
      if (grid) {
        ctx.strokeStyle = 'rgba(110, 168, 255, 0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, 16.5, cell - 1, cell - 1);
      }
      if (i === frame) {
        ctx.strokeStyle = '#6ea8ff';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 1, 17, cell - 2, cell - 2);
        ctx.lineWidth = 1;
      }
    }
    setReady(true);
  }, [offsheet, frame, grid]);

  return (
    <div
      className="spritepv"
      data-frames={SPRITE.frames}
      data-frame={frame}
      data-zoom={zoom}
      data-ready={ready ? '1' : '0'}
    >
      <div className="spritepvmain">
        <div className="spritepane">
          <span className="flabel">playing · {fps} fps</span>
          <canvas className="spritecanvas" ref={animRef} />
        </div>
        <div className="spritepane">
          <span className="flabel">
            sheet · {SPRITE.frames} frames of {FRAME}px
          </span>
          <canvas className="spritesheet" ref={sheetRef} />
        </div>
      </div>

      <aside className="view3dside">
        <span className="flabel">sample sprite</span>
        <dl className="meta">
          <div>
            <dt>name</dt>
            <dd>{SPRITE.name}</dd>
          </div>
          <div>
            <dt>frame</dt>
            <dd>
              {FRAME} x {FRAME}
            </dd>
          </div>
          <div>
            <dt>sheet</dt>
            <dd>
              {SPRITE.frames * FRAME} x {FRAME}
            </dd>
          </div>
          <div>
            <dt>frames</dt>
            <dd>{SPRITE.frames}</dd>
          </div>
        </dl>

        <span className="flabel">frame</span>
        <input
          className="scrub"
          type="range"
          min="0"
          max={SPRITE.frames - 1}
          step="1"
          value={frame}
          onChange={(e) => {
            setPlaying(false);
            setFrame(Number(e.target.value));
          }}
        />
        <div className="row">
          <button className="btn subtle" onClick={() => setPlaying((v) => !v)}>
            {playing ? 'Pause' : 'Play'}
          </button>
        </div>
        <Segmented
          label="rate"
          value={String(fps)}
          options={[
            { id: '4', label: '4' },
            { id: '10', label: '10' },
            { id: '24', label: '24' },
          ]}
          onPick={(v) => setFps(Number(v))}
        />
        <Segmented
          label="zoom"
          value={String(zoom)}
          options={[
            { id: '2', label: '2x' },
            { id: '4', label: '4x' },
            { id: '8', label: '8x' },
          ]}
          onPick={(v) => setZoom(Number(v))}
        />
        <label className="checkrow">
          <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} />
          <span>Frame grid</span>
        </label>
        <p className="footnote">Drawn in code at native size, then scaled without smoothing.</p>
      </aside>
    </div>
  );
}
