// Browser sources: open real pages in Chrome and read the jobs out of them.
// An entry in sources.json with "type":"browser" names an extractor below + url templates. New site = new extractor.
import { openUrl } from '../browser.js';
import { fill } from './generic.js';
import { stripHtml, normName, detectCountry } from '../util.js';
import { sleep } from '../http.js';

const enc = encodeURIComponent;

// Each extractor runs inside the page and returns plain objects; normalization happens in Node.
export const EXTRACTORS = {
  // Indeed embeds its result cards as JSON in the page.
  async indeed(page) {
    const origin = new URL(page.url()).origin;
    const rows = await page.evaluate(() => {
      const r = window.mosaic?.providerData?.['mosaic-provider-jobcards']?.metaData?.mosaicProviderJobCardsModel?.results || [];
      return r.map((x) => ({ title: x.displayTitle || x.title, company: x.company || x.truncatedCompany, location: x.formattedLocation, jk: x.jobkey, snippet: x.snippet, pub: x.pubDate }));
    });
    return rows.map((r) => ({ title: r.title, company: r.company, location: r.location, url: `${origin}/viewjob?jk=${r.jk}`, posted: r.pub ? new Date(r.pub).toISOString() : '', description: stripHtml(r.snippet || '') }));
  },

  // Wellfound is a Next.js app: jobs + startups live in the Apollo cache inside __NEXT_DATA__.
  async wellfound(page) {
    const rows = await page.evaluate(() => {
      const el = document.getElementById('__NEXT_DATA__'); if (!el) return [];
      const data = JSON.parse(el.textContent)?.props?.pageProps?.apolloState?.data || {};
      const vals = Object.values(data);
      const byJob = new Map();
      for (const s of vals.filter((v) => v.__typename === 'StartupResult'))
        for (const ref of s.highlightedJobListings || []) byJob.set(ref.__ref, s);
      return vals.filter((v) => v.__typename === 'JobListingSearchResult').map((j) => {
        const s = byJob.get(`JobListingSearchResult:${j.id}`) || {};
        return { title: j.title, company: s.name || '', location: [...(j.locationNames || []), ...(j.remote ? ['Remote'] : [])].join(', '), id: j.id, slug: j.slug, live: j.liveStartAt, expMin: j.yearsExperienceMin, expMax: j.yearsExperienceMax, about: [s.highConcept, j.compensation, j.jobType].filter(Boolean).join(' | ') };
      });
    });
    return rows.map((r) => ({ title: r.title, company: r.company, location: r.location, url: `https://wellfound.com/jobs/${r.id}-${r.slug}`, posted: r.live ? new Date(r.live * 1000).toISOString() : '', expMin: r.expMin, expMax: r.expMax, description: r.about || '' }));
  },

  // Instahyre category pages (works logged out).
  async instahyre(page) {
    const rows = await page.evaluate(() => [...document.querySelectorAll('.employer-block')].map((el) => {
      const a = el.querySelector('a[href*="/job-"]');
      const name = el.querySelector('.employer-job-name')?.getAttribute('title') || '';
      const text = el.innerText.replace(/\s+/g, ' ');
      const after = text.split(name)[1] || text;
      const loc = (after.match(/^\s*(.*?)\s*(?:Founded|\d[\d+-]*\s*employees|View job)/) || [])[1] || '';
      return { name, url: a?.href || '', loc, desc: (text.split('View job »')[1] || '').trim() };
    }));
    return rows.filter((r) => r.url && r.name).map((r) => {
      const i = r.name.indexOf(' - ');
      return { company: i > 0 ? r.name.slice(0, i) : '', title: i > 0 ? r.name.slice(i + 3) : r.name, location: r.loc, url: r.url, posted: '', description: r.desc };
    });
  },
};

export function makeBrowserSource(d) {
  return {
    name: d.name, kind: 'jobs', browser: true, scope: d.scope || 'country-keyword', keywordsFrom: d.keywordsFrom,
    countries: d.countries, requireCountryKey: d.requireCountryKey, delayMs: 0, missingEnv: () => [], note: d.note,

    async run({ keyword = '', countryName = '', c = {}, cfg, stat, isSeen }) {
      const out = [];
      const urls = d.urls || [d.url];
      for (const tpl of urls) {
        for (let page = 1; page <= (d.pages || 1); page++) {
          const scope = { q: enc(keyword), qraw: keyword, kslug: keyword.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), country: enc(countryName), c, page, start: (page - 1) * (d.pageSize || 10) };
          stat.requests++;
          const { page: p, blocked, title } = await openUrl(fill(tpl, scope));
          if (blocked) { stat.errors++; stat.lastError = `blocked by site ("${title}")`; stat.blocks = (stat.blocks || 0) + 1; break; }
          let rows = [];
          try { rows = await EXTRACTORS[d.extractor](p); } catch (e) { stat.errors++; stat.lastError = 'extract failed: ' + e.message.slice(0, 80); }
          if (!rows.length) { if (page === 1) { stat.empty = (stat.empty || 0) + 1; } break; }
          const jobs = rows.map((r) => ({
            ...r, description: (r.description || '').slice(0, 8000), source: d.source || d.name, direct: false,
            country: d.country === 'query' || !d.country ? countryName : (d.country === 'detect' ? (detectCountry(r.location, cfg.countries) || (/remote/i.test(r.location) ? 'Remote' : '')) : d.country),
          })).filter((j) => j.country && j.title);
          out.push(...jobs);
          // Results are newest first: if everything on this page was already sent before, deeper pages hold nothing new.
          if (jobs.length && isSeen && jobs.every((j) => isSeen(j))) break;
          await sleep(1500 + Math.random() * 2500);
        }
        if ((stat.blocks || 0) >= 3) break;
      }
      return out;
    },
  };
}
