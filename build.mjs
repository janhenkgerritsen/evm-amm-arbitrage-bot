import path from 'node:path';

import { build } from 'esbuild';

const entryPoints = ['src/index.ts'];

await build({
  entryPoints,
  bundle: true,
  packages: 'external',

  platform: 'node',
  format: 'cjs',
  target: 'node22',

  outdir: 'dist',
  outbase: 'src',
  entryNames: '[name]',

  alias: { src: path.resolve('src') },
  banner: { js: "require('dotenv').config({quiet:true});" },
});
