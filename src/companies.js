// Watchlist = seed list (data/companies-seed.json) + boards learned from government sponsor registers (data/companies-learned.json).
import { dataPath, readJson, writeJson, normName, pool } from './util.js';
import { discoverBoard } from './sources/ats.js';

export function loadCompanies() {
  const seed = readJson(dataPath('companies-seed.json'), []);
  const learned = readJson(dataPath('companies-learned.json'), []);
  const seen = new Set(); const out = [];
  for (const c of [...seed, ...learned]) { const k = c.ats + ':' + c.slug; if (!seen.has(k)) { seen.add(k); out.push(c); } }
  return out;
}

// Probe sponsor names for public ATS boards. Misses are remembered so they are not retried.
export async function discoverFromSponsors(names, limit) {
  const learnedFile = dataPath('companies-learned.json');
  const missFile = dataPath('discover-miss.json');
  const learned = readJson(learnedFile, []);
  const miss = new Set(readJson(missFile, []));
  const known = new Set([...learned, ...readJson(dataPath('companies-seed.json'), [])].map((c) => normName(c.name)));
  const todo = names.filter((n) => { const k = normName(n); return k && !miss.has(k) && !known.has(k); }).slice(0, limit);
  if (!todo.length) return 0;
  console.log(`Probing ${todo.length} sponsors for public career-page feeds...`);
  let found = 0;
  await pool(todo, 8, async (name) => {
    const hit = await discoverBoard(name);
    if (hit) { learned.push(hit); found++; console.log(`  + ${name} -> ${hit.ats}/${hit.slug}`); } else miss.add(normName(name));
  });
  writeJson(learnedFile, learned); writeJson(missFile, [...miss]);
  return found;
}
