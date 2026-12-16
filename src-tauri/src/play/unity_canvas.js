// Isolated game-side bridge. The host supplies a one-way frame sink. No
// native API, project paths or input forwarding are exposed to game code.
(() => {
  'use strict';
  const context = HTMLCanvasElement.prototype.getContext;
  const rendered = new WeakSet();
  HTMLCanvasElement.prototype.getContext = function (kind, options, ...rest) {
    if (!/^(webgl2?|experimental-webgl)$/.test(kind))
      return context.call(this, kind, options, ...rest);
    // Unity normally discards the drawing buffer after presentation. Keep the
    // last completed frame readable between Unity and the lab's render ticks.
    const gl = context.call(this, kind, {...options, preserveDrawingBuffer:true}, ...rest);
    if (gl) rendered.add(this);
    return gl;
  };
  const fit = () => {
    const style = document.createElement('style');
    style.textContent = 'html,body{margin:0!important;overflow:hidden!important;background:#10101b}'+
      '#unity-container,#unity-canvas{position:fixed!important;inset:0!important;transform:none!important;width:100%!important;height:100%!important}'+
      '#unity-footer,#unity-fullscreen-button{display:none!important}';
    document.head.appendChild(style);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fit, {once:true});
  else fit();
  function connect(e) {
    if (e.source!==parent || e.data!=='studio-unity-video' || e.ports.length!==1) return;
    window.removeEventListener('message', connect);
    const port=e.ports[0];
    let sent=0, busy=false, active=true;
    port.onmessage=()=>{busy=false};
    window.addEventListener('pagehide',()=>{active=false;port.close()},{once:true});
    const frame=async time=>{
      if (!active) return;
      requestAnimationFrame(frame);
      if (busy || time-sent<32 || document.hidden) return;
      const canvas=document.querySelector('#unity-canvas')||
        Array.from(document.querySelectorAll('canvas')).find(c=>rendered.has(c));
      if (!canvas || !rendered.has(canvas) || !canvas.width || !canvas.height) return;
      busy=true;
      sent=time;
      try {
        const scale=Math.min(1,1280/canvas.width,720/canvas.height);
        const options=scale===1?{}:{resizeWidth:Math.max(1,Math.floor(canvas.width*scale)),
          resizeHeight:Math.max(1,Math.floor(canvas.height*scale)),resizeQuality:'low'};
        const bitmap=await createImageBitmap(canvas,options);
        if (!active) {bitmap.close();return}
        port.postMessage(bitmap,[bitmap]);
      } catch {busy=false}
    };
    requestAnimationFrame(frame);
  }
  window.addEventListener('message',connect);
})();
