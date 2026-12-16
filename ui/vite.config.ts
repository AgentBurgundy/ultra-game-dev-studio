import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const root = fileURLToPath(new URL('.', import.meta.url));
const game = resolve(root, '../autopilot/game');
const quickjs = '@jitl/quickjs-singlefile-cjs-release-sync';
const entries = new Map([
  ['virtual:night-relay', 'game.mjs'],
  ['virtual:ultra-creation', 'player.mjs'],
]);

// An extra lazy chunk contains the whole game as a classic script. Downloaded
// copies can run directly from file:// without a module server or a CDN.
function offlineGame(): Plugin {
  return {
    name: 'offline-game-export',
    resolveId(id) {
      if (entries.has(id)) return '\0' + id;
    },
    async load(id) {
      const entry = id.startsWith('\0') && entries.get(id.slice(1));
      if (!entry) return;
      const files = ['../LICENSE', 'node_modules/three/LICENSE'];
      // The singlefile variant's license includes both QuickJS and its JS bindings.
      if (entry === 'player.mjs') files.push('node_modules/' + quickjs + '/LICENSE');
      const licenses = await Promise.all(files.map(file => {
        const path = resolve(root, file);
        this.addWatchFile(path);
        return readFile(path, 'utf8');
      }));
      const result = await build({
        absWorkingDir: root,
        entryPoints: [resolve(game, entry)],
        alias: {
          three: resolve(root, 'node_modules/three/build/three.module.js'),
          [quickjs]: resolve(root, 'node_modules', quickjs, 'dist/index.js'),
          'quickjs-emscripten-core': resolve(root, 'node_modules/quickjs-emscripten-core/dist/index.mjs'),
          // The universal WASM loader has a require('fs') in its Node-only branch.
          fs: 'data:text/javascript,export default {}',
        },
        define: { 'globalThis.process': 'undefined' },
        banner: { js: '/*!\n' + licenses.join('\n') + '\n*/' },
        bundle: true, write: false, metafile: true, minify: true,
        format: 'iife', globalName: 'UltraGame', target: 'es2020',
      });
      for (const path of Object.keys(result.metafile.inputs)) {
        if (!path.startsWith('<')) this.addWatchFile(resolve(root, path));
      }
      return 'export default ' + JSON.stringify(result.outputFiles[0].text);
    },
  };
}

export default defineConfig({
  plugins: [react(), offlineGame()],
  resolve: { dedupe: ['three', quickjs, 'quickjs-emscripten-core'] },
  build: { outDir: 'dist', emptyOutDir: true },
  server: { port: 5173, strictPort: true, fs: { allow: [root, game] } },
});
