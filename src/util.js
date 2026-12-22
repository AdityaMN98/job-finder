import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const dataPath = (f) => path.join(ROOT, 'data', f);

export function loadEnv() {
  const p = path.join(ROOT, '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 1));
}

export async function getJson(url, { headers = {}, retries = 2, timeout = 25000, quiet = false } = {}) {
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'job-finder/1.0', Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) });
      if (r.status === 404) return null;
      if (r.status === 429 || r.status >= 500) throw new Error('HTTP ' + r.status);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (i === retries) { if (!quiet) console.warn(`  ! ${url.slice(0, 90)} -> ${e.message}`); return null; }
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
}

export async function getText(url, headers = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 job-finder', ...headers }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return r.text();
}

const SUFFIX = /\b(limited|ltd|llp|plc|inc|incorporated|corp|corporation|co|company|gmbh|bv|b\.v|nv|n\.v|pte|pty|llc|ab|oy|sa|sarl|group|holding|holdings|uk|europe|international|global)\b/g;
export function normName(s = '') {
  return s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
}

export function detectCountry(text, countries) {
  const t = ' ' + (text || '').toLowerCase() + ' ';
  for (const [name, c] of Object.entries(countries)) {
    for (const city of c.cities) if (t.includes(city.length <= 3 ? ` ${city} ` : city)) return name;
  }
  return null;
}

export function ageDays(date) {
  if (!date) return 0;
  const d = new Date(date);
  return isNaN(d) ? 0 : (Date.now() - d.getTime()) / 86400000;
}

export async function pool(items, n, fn) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}

export function job(o) {
  return { title: '', company: '', location: '', country: '', url: '', posted: '', source: '', direct: false, ...o };
}

export function stripHtml(s = '') {
  return String(s).replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&#x2F;/gi, '/').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

// Stable identity of a posting's link: host + path (+ id-like query params), ignoring tracking junk.
export function urlKey(u = '') {
  try {
    const x = new URL(u);
    const keep = ['jk', 'id', 'job', 'jobid', 'gh_jid', 'jid'].map((k) => [k, x.searchParams.get(k)]).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('&');
    return 'u:' + x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') + (keep ? '?' + keep : '');
  } catch { return 'u:' + u; }
}
