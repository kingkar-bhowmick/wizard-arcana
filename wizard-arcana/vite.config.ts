import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const manifest = JSON.parse(readFileSync(new URL('./cards-manifest.json', import.meta.url), 'utf8')) as {
  cards: { asset: string }[];
};
const publicAssets = ['/art/observatory.jpg', ...manifest.cards.map(card => card.asset)];

export default defineConfig({
  plugins: [react(), {
    name: 'wizard-offline-cache',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const worker = readFileSync(new URL('./src/client/sw.js', import.meta.url), 'utf8');
        const buildAssets = Object.keys(bundle).sort();
        const hash = createHash('sha256').update(worker);
        for (const path of buildAssets) {
          const output = bundle[path];
          hash.update(path).update(output.type === 'chunk' ? output.code : output.source);
        }
        for (const url of publicAssets) {
          hash.update(url).update(readFileSync(new URL(`./public${url}`, import.meta.url)));
        }
        const version = '2-' + hash.digest('hex').slice(0, 16);
        const precache = [...buildAssets.map(path => '/' + path), ...publicAssets];
        this.emitFile({
          type: 'asset', fileName: 'sw.js',
          source: `const version = ${JSON.stringify(version)};\nconst precache = ${JSON.stringify(precache)};\n${worker}`,
        });
      },
    },
  }],
  build: { outDir: 'dist/client', emptyOutDir: true },
  server: { proxy: { '/socket.io': { target: 'http://localhost:3000', ws: true } } },
});
