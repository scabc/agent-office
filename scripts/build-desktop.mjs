import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

fs.mkdirSync(path.join(ROOT_DIR, 'dist/server'), { recursive: true });
fs.mkdirSync(path.join(ROOT_DIR, 'dist/desktop'), { recursive: true });

await esbuild.build({
  entryPoints: [path.join(ROOT_DIR, 'server/index.ts')],
  outfile: path.join(ROOT_DIR, 'dist/server/index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  external: ['express', 'cors', 'ws', 'node:*'],
  banner: {
    js: `import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);`,
  },
});

await esbuild.build({
  entryPoints: [path.join(ROOT_DIR, 'desktop/main.ts')],
  outfile: path.join(ROOT_DIR, 'dist/desktop/main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  external: ['electron', '../server/index.mjs', 'node:*'],
  plugins: [
    {
      name: 'externalize-bundled-server',
      setup(build) {
        build.onResolve({ filter: /^\.\.\/server\/index\.ts$/ }, () => ({
          path: '../server/index.mjs',
          external: true,
        }));
      },
    },
  ],
});

await esbuild.build({
  entryPoints: [path.join(ROOT_DIR, 'desktop/preload.ts')],
  outfile: path.join(ROOT_DIR, 'dist/desktop/preload.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  external: ['electron'],
});

console.log('[desktop:build] Bundled dist/server/index.mjs, dist/desktop/main.mjs, and dist/desktop/preload.cjs');
