import type { Build, GameBuild } from './autopilotClient';

export function downloadBlob(file: Blob, filename: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}

export async function downloadProp(design: Build['prop']) {
  const { glb } = await import('../../autopilot/game/prop.mjs');
  const bytes = new Uint8Array(await glb(design));
  downloadBlob(new Blob([bytes], { type: 'model/gltf-binary' }), 'night-relay-prop.glb');
}

export async function downloadGame({ revision, tuning, prop }: Build) {
  const { default: game } = await import('virtual:night-relay');
  saveGame(game, 'Night Relay', [tuning, 42, prop], `night-relay-r${revision}.html`, false);
}

export async function downloadCreation({ revision, title, goal, controls, theme, code }: GameBuild) {
  const { default: game } = await import('virtual:ultra-creation');
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-|-$/g, '') || 'game';
  saveGame(game, title, [{ title, goal, controls, theme, code }], `${slug}-r${revision}.html`, true);
}

function saveGame(game: string, title: string, args: unknown[], filename: string, wasm: boolean) {
  // Model output stays in inert JSON until the player passes it to QuickJS.
  // Exclude the original prompt, server address, history and other private data.
  const settings = JSON.stringify({ title, args }).replace(/</g, '\\u003c');
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18))));
  const script = game.replace(/<\/(?=script\b)/gi, '<\\/');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; form-action 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'${wasm ? " 'wasm-unsafe-eval'" : ''}">
<title>Ultra Game Dev Studio</title>
<style>html,body,main{height:100%;margin:0}body{background:#080b1b;color:#fff;font:16px system-ui}</style>
</head><body>
<main id="game"></main>
<script type="application/json" id="settings">${settings}</script>
<script nonce="${nonce}">
${script}
const root = document.getElementById('game');
const { title, args } = JSON.parse(document.getElementById('settings').textContent);
document.title = title;
Promise.resolve().then(() => UltraGame.mount(root, ...args)).catch(error => {
  root.textContent = 'Couldn’t start this game. ' + error.message;
});
</script>
</body></html>`;
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), filename);
}
