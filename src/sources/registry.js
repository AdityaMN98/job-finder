// Loads every source: declarative entries from sources.json + code plugins in src/sources/plugins/*.js.
// To add a source: add an entry to sources.json (any JSON API) or drop a plugin file in plugins/.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, readJson } from '../util.js';
import { makeGeneric } from './generic.js';
import { makeBrowserSource } from './browser-source.js';

export async function loadSources() {
  const defs = readJson(path.join(ROOT, 'sources.json'), { sources: [] }).sources;
  const out = []; const skipped = [];
  for (const d of defs) {
    if (d.enabled === false) { skipped.push(`${d.name}: disabled${d.note ? ' - ' + d.note : ''}`); continue; }
    if (d.type === 'browser') { out.push(makeBrowserSource(d)); continue; }
    out.push(makeGeneric(d));
  }
  const dir = path.join(ROOT, 'src', 'sources', 'plugins');
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const m = (await import(pathToFileURL(path.join(dir, f)).href)).default;
    out.push({ kind: 'jobs', scope: 'global', delayMs: 0, missingEnv: () => [], ...m });
  }
  return { sources: out, skipped };
}

// Expand a source into the calls it needs: [{keyword, countryName, c}]
export function expandTasks(src, cfg) {
  const kws = src.keywordsFrom ? cfg[src.keywordsFrom] : cfg.keywords;
  const countries = Object.entries(cfg.countries).filter(([n, c]) =>
    (!src.countries || src.countries.includes(n)) && (!src.requireCountryKey || c[src.requireCountryKey]));
  if (src.scope === 'global') return [{ keyword: '', countryName: '', c: {} }];
  if (src.scope === 'keyword') return kws.map((keyword) => ({ keyword, countryName: '', c: {} }));
  return countries.flatMap(([countryName, c]) => kws.map((keyword) => ({ keyword, countryName, c })));
}
