// Declarative JSON-API source engine: a new job API is added by writing an entry in sources.json - no code.
// Entry fields: name, scope (country-keyword | keyword | global), countries, requireCountryKey, requireEnv, keywordsFrom,
// pages, pageSize, delayMs, request {method,url,headers,body,basicAuthEnv}, results (path), map {field: spec},
// country (query | detect | <fixed name>), remote (empty location = worldwide remote).
import { httpJson } from '../http.js';
import { detectCountry, stripHtml } from '../util.js';

const enc = encodeURIComponent;

export function get(obj, path) {
  if (path === '' || path == null) return obj;
  let cur = [obj];
  for (const seg of path.split('.')) {
    const arr = seg.endsWith('[]');
    const key = arr ? seg.slice(0, -2) : seg;
    cur = cur.flatMap((o) => {
      const v = o == null ? undefined : (key === '' ? o : o[key]);
      return arr ? (Array.isArray(v) ? v : []) : [v];
    });
    if (arr) cur = cur.map((x) => x);
  }
  const flat = cur.filter((v) => v != null && v !== '');
  if (!flat.length) return '';
  return flat.length === 1 && !path.includes('[]') ? flat[0] : flat.map((x) => (typeof x === 'object' ? (x.name ?? x.label ?? JSON.stringify(x)) : x)).join(', ');
}

// {a.b} placeholders. strict: return '' if any placeholder resolves empty.
export function fill(tpl, scope, strict = false) {
  let empty = false;
  const out = String(tpl).replace(/\{([A-Za-z0-9_.\[\]]+)\}/g, (_, p) => {
    const v = get(scope, p);
    if (v === '' || v == null) empty = true;
    return v == null ? '' : String(v);
  });
  return strict && empty ? '' : out;
}

function deepFill(x, scope) {
  if (typeof x === 'string') return fill(x, scope);
  if (Array.isArray(x)) return x.map((v) => deepFill(v, scope));
  if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deepFill(v, scope)]));
  return x;
}

// spec: "a.b|c.d|{x} {y}|=literal"  (first non-empty alternative wins); booleans/numbers are literals
function resolve(spec, item) {
  if (typeof spec !== 'string') return spec;
  if (spec === '') return '';
  for (const alt of spec.split('|')) {
    let v;
    if (alt.startsWith('=')) v = alt.slice(1);
    else if (alt.includes('{')) v = fill(alt, item, true);
    else v = get(item, alt.trim());
    if (v !== '' && v != null) return v;
  }
  return '';
}

export function normDate(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number' || /^\d{9,13}$/.test(String(v))) {
    const n = Number(v); return new Date(n > 1e11 ? n : n * 1000).toISOString();
  }
  const s = String(v);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(s);
  return isNaN(d) ? '' : d.toISOString();
}

const REMOTE_RE = /worldwide|anywhere|global|remote|europe|emea|\beu\b/i;

export function makeGeneric(d) {
  return {
    name: d.name, kind: 'jobs', scope: d.scope || 'country-keyword', keywordsFrom: d.keywordsFrom, delayMs: d.delayMs || 0,
    countries: d.countries, requireCountryKey: d.requireCountryKey, note: d.note,
    missingEnv: () => (d.requireEnv || []).filter((e) => !process.env[e]),

    async run({ keyword = '', countryName = '', c = {}, cfg, stat }) {
      const out = [];
      const pages = d.pages || 1;
      for (let page = 1; page <= pages; page++) {
        const pageSize = d.pageSize || 0;
        const scope = {
          q: enc(keyword), qraw: keyword, country: enc(countryName), countryraw: countryName, cc: c.code, c, env: process.env,
          page, page0: page - 1, offset: (page - 1) * pageSize, days: cfg.maxAgeDays,
        };
        const r = d.request;
        const headers = deepFill(r.headers || {}, scope);
        if (r.basicAuthEnv) headers.Authorization = 'Basic ' + Buffer.from(process.env[r.basicAuthEnv] + ':').toString('base64');
        stat.requests++;
        let json;
        try {
          json = await httpJson(fill(r.url, scope), { method: r.method || 'GET', headers, body: r.body ? deepFill(r.body, { ...scope, q: keyword, country: countryName }) : undefined });
        } catch (e) { stat.errors++; stat.lastError = e.message; break; }
        if (json === null) { stat.errors++; stat.lastError = 'HTTP 404 (endpoint or board not found)'; break; }
        const items = d.results ? get(json, d.results) : json;
        const list = Array.isArray(items) ? items : [];
        if (!list.length) break;
        for (const it of list) {
          const row = {};
          for (const [k, spec] of Object.entries(d.map)) row[k] = resolve(spec, it);
          if (!row.title || !row.url) continue;
          row.posted = normDate(row.posted);
          row.description = stripHtml(row.description || '').slice(0, 8000);
          if (row.expMinMonths) row.expMin = Math.round((Number(row.expMinMonths) / 12) * 10) / 10;
          for (const k of ['expMin', 'expMax']) row[k] = row[k] === '' || row[k] == null ? null : Number(row[k]);
          const mode = d.country || (d.scope === 'country-keyword' || !d.scope ? 'query' : 'detect');
          if (mode === 'query') row.country = countryName;
          else if (mode === 'detect') {
            row.country = detectCountry(`${row.location} ${row.title}`, cfg.countries) || ((!row.location || REMOTE_RE.test(row.location)) && d.remote !== false ? 'Remote' : '');
          } else row.country = mode;
          if (!row.country) continue;
          row.direct = !!row.direct;
          out.push(row);
        }
        if (list.length < (d.minPageFill || 1)) break;
      }
      return out;
    },
  };
}
