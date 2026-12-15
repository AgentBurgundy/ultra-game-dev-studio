// Included only in the Playtest URL. Sample the game canvas, never the desktop.
(() => {
  let due = performance.now() + 1600, remaining = 16;
  // Reserve two contact/recovery pairs, even when ordinary input bursts
  // arrive first. Copy immediately, then encode and post in capture order.
  let reserved = 4, pending = 0, uploads = Promise.resolve(), contactAt = null, stopped = false;
  // Take short sequences around play as well as periodic samples. Only the
  // game canvas leaves this page. No keys, pointer positions or text are saved.
  let burst = 0, nextBurst = 0;
  function action(event) {
    const now = performance.now();
    if (event.repeat || now < nextBurst || remaining <= 5 || document.hidden) return;
    nextBurst = now + 5000;
    burst = 3;
    due = now;
  }
  for (const name of ['keydown', 'pointerdown']) addEventListener(name, action, true);
  addEventListener('studio:contact', () => {
    const now = performance.now();
    if (contactAt !== null && now - contactAt < 450) return;
    if (remaining >= 2 && sample(true)) contactAt = now;
  });
  addEventListener('studio:recovery', () => {
    if (contactAt !== null && sample(true)) contactAt = null;
  });
  function sample(marked = false) {
    if (stopped || document.hidden || !remaining || pending >= 5) return;
    if (!marked && (pending || remaining <= reserved || performance.now() < due)) return;
    const canvas = Array.from(document.querySelectorAll('canvas'))
      .filter(c => c.width >= 128 && c.height >= 72 && c.getClientRects().length)
      .sort((a,b) => b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
    if (!canvas) return;
    due = performance.now() + 20000;
    try {
      const copy = document.createElement('canvas');
      const scale = Math.min(1, 1280/canvas.width, 900/canvas.height);
      copy.width = Math.round(canvas.width * scale);
      copy.height = Math.round(canvas.height * scale);
      const ctx = copy.getContext('2d');
      ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
      const data = ctx.getImageData(0,0,copy.width,copy.height).data;
      let visible = false;
      for(let i=0; i<data.length; i+=256) {
        if (data[i+3] && (data[i] || data[i+1] || data[i+2])) { visible=true; break; }
      }
      if(!visible){due=performance.now()+300;return}
      if (marked) {
        reserved = Math.max(0, reserved - 1);
        burst = 0;
      } else if (burst && --burst) due = performance.now() + (burst === 2 ? 140 : 260);
      --remaining;
      ++pending;
      uploads = uploads.then(async () => {
        try {
          if (stopped) return;
          const blob = await new Promise(resolve => copy.toBlob(resolve,'image/png'));
          if(!blob)return;
          const response = await fetch('/__studio_frame', {
            method:'POST',headers:{'X-Studio-Frame':'STUDIO_TOKEN'},body:blob
          });
          if(!response.ok)stopped=true;
        }catch{stopped=true}finally{--pending}
      });
      return true;
    }catch {stopped=true}
  }
  const raf = window.requestAnimationFrame.bind(window);
  // A WebGL drawing buffer may be discarded as soon as the callback returns.
  window.requestAnimationFrame = fn => raf(t => {fn(t);sample()});
  setInterval(sample, 1000);
})();
