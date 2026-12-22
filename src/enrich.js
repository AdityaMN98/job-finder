// Gets the full job description for listings that only came with a title or a snippet, by opening the job page.
import { openUrl } from './browser.js';
import { stripHtml } from './util.js';
import { sleep } from './http.js';

const FULL = 600;   // a description shorter than this is treated as a snippet

export const needsDescription = (e) => (e.description || '').length < FULL && e.url && (e.tries || 0) < 2;

async function readPage(page) {
  return page.evaluate(() => {
    const walk = (x) => {
      if (!x || typeof x !== 'object') return null;
      if ([].concat(x['@type'] || []).includes('JobPosting')) return x;
      for (const v of Object.values(x)) { const hit = walk(v); if (hit) return hit; }
      return null;
    };
    // Most job sites publish a machine-readable JobPosting block (that is what Google Jobs reads).
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { const j = walk(JSON.parse(s.textContent)); if (j?.description) return { html: j.description, posted: j.datePosted || '' }; } catch {}
    }
    const nodes = document.querySelectorAll('#jobDescriptionText, [id*="job-description" i], [class*="job-description" i], [class*="jobdescription" i], [itemprop="description"], [class*="description" i]');
    let best = '';
    for (const n of nodes) if (n.innerText.length > best.length) best = n.innerText;
    return { html: best, posted: '' };
  });
}

export async function enrich(jobs, budget) {
  const blocks = {};
  const stat = { tried: 0, got: 0, blocked: 0 };
  for (const e of jobs.filter(needsDescription).slice(0, budget)) {
    try {
      const host = new URL(e.url).hostname;
      if ((blocks[host] || 0) >= 3) continue;
      const { page, blocked } = await openUrl(e.url, 1500);
      if (blocked) { blocks[host] = (blocks[host] || 0) + 1; stat.blocked++; continue; }
      stat.tried++; e.tries = (e.tries || 0) + 1;
      const r = await readPage(page);
      const text = stripHtml(stripHtml(r.html || '')).slice(0, 12000);
      if (text.length > Math.max(200, (e.description || '').length)) { e.description = text; e.enriched = true; stat.got++; }
      if (r.posted && !e.posted) e.posted = String(r.posted).slice(0, 10);
      if (stat.tried % 25 === 0) console.log(`  descriptions: ${stat.got}/${stat.tried}`);
    } catch { /* one bad page must not stop the run */ }
    await sleep(800 + Math.random() * 1200);
  }
  return stat;
}
