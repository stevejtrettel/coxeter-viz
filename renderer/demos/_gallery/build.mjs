// Build one gallery demo as a portable folder: node demos/_gallery/build.mjs <demo>
// → dist-gallery/<demo>/ (relative asset paths; open index.html from any subpath).
import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const name = process.argv[2];
if (!name) throw new Error('usage: node demos/_gallery/build.mjs <demo>');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
await build({
  configFile: false,
  root: path.join(root, 'demos', name),
  base: './',
  logLevel: 'info',
  resolve: { alias: { '@': path.join(root, 'src') } },
  build: { outDir: path.join(root, 'dist-gallery', name), emptyOutDir: true, assetsDir: 'assets' },
});
