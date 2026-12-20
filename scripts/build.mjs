// Bundles the app with esbuild into dist/. Usage: node scripts/build.mjs [--watch] [--base=/sub/path/]
import { build, context } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const watch = process.argv.includes('--watch');
const out = 'dist';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const opts = {
  entryPoints: ['src/main.tsx'], bundle: true, outfile: `${out}/app.js`, format: 'iife', target: 'es2020',
  minify: !watch, sourcemap: watch ? 'inline' : false, jsx: 'automatic', logLevel: 'info',
  define: {
    'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production'),
    'process.env.FAP_SUPABASE_URL': JSON.stringify(process.env.FAP_SUPABASE_URL || ''),
    'process.env.FAP_SUPABASE_ANON_KEY': JSON.stringify(process.env.FAP_SUPABASE_ANON_KEY || ''),
  },
};
await cp('public', out, { recursive: true });
// SPA fallback for GitHub Pages (the app is state-driven, so index.html is the only page) + stamp the service worker
await cp(`${out}/index.html`, `${out}/404.html`);
if (!watch) { const sw = await readFile(`${out}/sw.js`, 'utf8'); await writeFile(`${out}/sw.js`, sw.replace("'__BUILD__'", "'" + Date.now().toString(36) + "'")); }
if (watch) { const ctx = await context(opts); await ctx.watch(); console.log('watching…'); } else { await build(opts); console.log('Built to dist/'); }
