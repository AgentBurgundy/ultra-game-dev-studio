// Included only in the Playtest URL. Sample the game canvas, never the desktop.
(() => {
  let due = performance.now() + 1600, remaining = 16, busy = false;
  function sample() {
    if (busy || !remaining || performance.now() < due) return;
    const canvas = Array.from(document.querySelectorAll('canvas'))
      .filter(c => c.width >= 128 && c.height >= 72 && c.getClientRects().length)
      .sort((a,b) => b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0];
    if (!canvas) return;
    busy = true;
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
      if(!visible){busy=false;due=performance.now()+300;return}
      copy.toBlob(async blob => {
        try {
          if(!blob)return;
          --remaining;
          const response = await fetch('/__studio_frame', {
            method:'POST',headers:{'X-Studio-Frame':'STUDIO_TOKEN'},body:blob
          });
          if(!response.ok)remaining=0;
        }catch{remaining=0}finally{busy=false}
      },'image/png');
    }catch {remaining=0}
  }
  const raf = window.requestAnimationFrame.bind(window);
  // A WebGL drawing buffer may be discarded as soon as the callback returns.
  window.requestAnimationFrame = fn => raf(t => {fn(t);sample()});
  setInterval(sample, 1000);
})();
