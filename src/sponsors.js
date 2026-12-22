// Government-published licensed-sponsor registers: UK Home Office + Netherlands IND.
// (Australia, Singapore, Sweden, Finland, Luxembourg, UAE do not publish a sponsor list.)
import { getText, normName, dataPath, readJson, writeJson } from './util.js';

const UK_PAGE = 'https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers';
const NL_PAGE = 'https://ind.nl/en/public-register-recognised-sponsors/public-register-work';

function parseCsvLine(line) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur); return out;
}

async function fetchUK() {
  const html = await getText(UK_PAGE);
  const m = html.match(/https:\/\/assets\.publishing\.service\.gov\.uk\/[^"']+\.csv/);
  if (!m) throw new Error('UK register CSV link not found');
  const lines = (await getText(m[0])).split(/\r?\n/);
  const names = new Set();
  for (const l of lines.slice(1)) {
    if (!l) continue;
    const f = parseCsvLine(l);              // Name, Town, County, Type&Rating, Route
    if (/skilled worker/i.test(f[4] || '') && /\ba rating\b/i.test(f[3] || '')) names.add(f[0]);
  }
  return [...names];
}

async function fetchNL() {
  const html = await getText(NL_PAGE);
  const names = [...html.matchAll(/<tr><th scope="row">([^<]+)<\/th>/g)].map((m) => m[1].replace(/&amp;/g, '&').trim());
  return [...new Set(names)];
}

// Cached for 7 days. Returns { gb: Map(norm -> original), nl: Map }
export async function loadSponsors() {
  const cacheFile = dataPath('sponsors-cache.json');
  let cache = readJson(cacheFile, null);
  if (!cache || Date.now() - cache.at > 7 * 86400000) {
    console.log('Refreshing government sponsor registers...');
    const next = { at: Date.now(), gb: cache?.gb || [], nl: cache?.nl || [] };
    try { next.gb = await fetchUK(); console.log(`  UK Skilled Worker sponsors (A-rated): ${next.gb.length}`); } catch (e) { console.warn('  UK register failed:', e.message); }
    try { next.nl = await fetchNL(); console.log(`  NL IND recognised sponsors: ${next.nl.length}`); } catch (e) { console.warn('  NL register failed:', e.message); }
    writeJson(cacheFile, next); cache = next;
  }
  const toMap = (arr) => { const m = new Map(); for (const n of arr) { const k = normName(n); if (k.length >= 3 && !m.has(k)) m.set(k, n); } return m; };
  return { gb: toMap(cache.gb), nl: toMap(cache.nl) };
}

// Exact normalized match only (avoids false positives such as "Apple" -> "Apple Pie Bakery").
// A match in the job's own country is a direct signal; otherwise it only shows the company sponsors visas elsewhere.
export function sponsorNote(company, sponsors, country = '') {
  const k = normName(company);
  if (!k) return '';
  const gb = sponsors.gb.has(k), nl = sponsors.nl.has(k);
  if (country === 'UK' && gb) return 'UK Home Office licensed sponsor';
  if (country === 'Netherlands' && nl) return 'NL IND recognised sponsor';
  const other = [gb && 'UK', nl && 'NL'].filter(Boolean);
  return other.length ? 'Sponsors visas in ' + other.join(' + ') + ' (not this country)' : '';
}
