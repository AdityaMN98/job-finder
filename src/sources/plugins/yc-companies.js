// Company-list source: Y Combinator companies that are hiring (public yc-oss dataset).
// kind "companies" -> names go to career-page discovery (Greenhouse/Lever/Ashby/...), not straight into the job list.
import { httpJson } from '../../http.js';
import { detectCountry } from '../../util.js';

const AI_RE = /\bai\b|machine learning|\bllm|generative|artificial intelligence|\bml\b|computer vision|\bnlp\b|data/i;

export default {
  name: 'Y Combinator (hiring)',
  kind: 'companies',
  scope: 'global',
  async run({ cfg, stat }) {
    stat.requests++;
    const list = await httpJson('https://yc-oss.github.io/api/companies/hiring.json', { timeout: 60000 }).catch((e) => { stat.errors++; stat.lastError = e.message; return []; });
    return (list || [])
      .filter((c) => AI_RE.test([c.industry, c.subindustry, c.one_liner, (c.tags || []).join(' ')].join(' ')))
      .filter((c) => detectCountry(c.all_locations, cfg.countries) || /remote/i.test(c.all_locations || ''))
      .sort((a, b) => (b.team_size || 0) - (a.team_size || 0))
      .map((c) => ({ name: c.name, website: c.website, tag: 'Y Combinator' }));
  },
};
