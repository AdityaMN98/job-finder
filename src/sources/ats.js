// Layer 3: company career pages via public ATS feeds (Greenhouse, Lever, Ashby) - jobs come straight from the employer.
import { getJson, job, normName, stripHtml } from '../util.js';

const fetchers = {
  async greenhouse(slug, o = { retries: 0, timeout: 15000 }) {
    const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs${o.full ? '?content=true' : ''}`, o);
    return j && (j.jobs || []).map((d) => ({ title: d.title, location: d.location?.name, url: d.absolute_url, posted: d.updated_at, description: stripHtml(stripHtml(d.content || '')).slice(0, 12000) }));
  },
  async lever(slug, o = { retries: 0, timeout: 15000 }) {
    const j = await getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`, o);
    return Array.isArray(j) ? j.map((d) => ({ title: d.text, location: d.categories?.location || (d.categories?.allLocations || []).join(', '), url: d.hostedUrl, posted: d.createdAt ? new Date(d.createdAt).toISOString() : '', description: [d.descriptionPlain, ...(d.lists || []).map((l) => l.text + '\n' + stripHtml(l.content || '')), d.additionalPlain].filter(Boolean).join('\n').slice(0, 12000) })) : null;
  },
  async ashby(slug, o = { retries: 0, timeout: 15000 }) {
    const j = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`, o);
    return j && (j.jobs || []).map((d) => ({ title: d.title, location: [d.location, ...(d.secondaryLocations || []).map((s) => s.location)].filter(Boolean).join(', '), url: d.jobUrl, posted: d.publishedAt, description: (d.descriptionPlain || '').slice(0, 12000) }));
  },
};

// Returns null when the board does not exist, [] when it exists but is empty.
export async function fetchBoard(co) {
  const f = fetchers[co.ats]; if (!f) return null;
  const rows = await f(co.slug, { retries: 1, timeout: 30000, full: true });
  if (rows == null) return null;
  return rows.map((r) => job({ ...r, company: co.name, source: `Company site (${co.ats})`, direct: true }));
}

// Try to find a company's ATS board from its name (used to grow the watchlist from verified sponsors).
export async function discoverBoard(name) {
  const base = normName(name);
  const slugs = [...new Set([base.replace(/ /g, ''), base.replace(/ /g, '-')])].filter((s) => s.length >= 3);
  const o = { retries: 0, timeout: 7000, quiet: true };
  for (const slug of slugs) for (const ats of ['greenhouse', 'lever', 'ashby']) {
    const rows = await fetchers[ats](slug, o);
    if (rows && rows.length) return { name, ats, slug };
  }
  return null;
}
