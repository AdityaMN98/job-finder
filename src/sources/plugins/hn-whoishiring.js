// Hacker News monthly "Ask HN: Who is hiring?" thread (Algolia public API). Code plugin example.
import { httpJson } from '../../http.js';
import { detectCountry, stripHtml } from '../../util.js';

let storyId = null;

export default {
  name: 'HN Who is hiring',
  scope: 'keyword',
  keywordsFrom: 'coreKeywords',
  async run({ keyword, cfg, stat }) {
    stat.requests++;
    if (!storyId) {
      const s = await httpJson('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6').catch((e) => { stat.errors++; stat.lastError = e.message; return null; });
      storyId = (s?.hits || []).find((h) => /who is hiring/i.test(h.title))?.objectID || 'none';
    }
    if (storyId === 'none') return [];
    const r = await httpJson(`https://hn.algolia.com/api/v1/search?tags=comment,story_${storyId}&query=${encodeURIComponent(keyword)}&hitsPerPage=100`).catch((e) => { stat.errors++; stat.lastError = e.message; return null; });
    const out = [];
    for (const h of r?.hits || []) {
      const text = stripHtml(h.comment_text || '');
      const first = text.split('\n')[0];
      const parts = first.split('|').map((p) => p.trim()).filter(Boolean);
      if (parts.length < 3) continue;
      const titlePart = parts.find((p, i) => i > 0 && /engineer|scientist|developer|researcher|\bml\b|\bai\b|machine learning|analyst|architect|lead/i.test(p)) || parts[1];
      const country = detectCountry(first + ' ' + text.slice(0, 400), cfg.countries) || (/remote/i.test(first) ? 'Remote' : '');
      if (!country) continue;
      out.push({
        title: titlePart.slice(0, 120), company: parts[0].slice(0, 80), location: parts.slice(1).join(' | ').slice(0, 120), country,
        url: `https://news.ycombinator.com/item?id=${h.objectID}`, posted: h.created_at, description: text.slice(0, 6000),
        source: 'Hacker News (who is hiring)', direct: true, maxAge: 35,
      });
    }
    return out;
  },
};
