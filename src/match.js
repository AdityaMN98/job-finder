// Matches a job against profile.json: hard rules (drop), then a skill-based fit score. No AI, no cost.
const rx = (p) => new RegExp(p, 'i');

export function compileProfile(p) {
  return {
    ...p,
    seniorDrop: p.seniorTitleDrop.map((w) => rx('\\b' + w + '\\b')),
    seniorSoft: p.seniorTitleSoft.map((w) => rx('\\b' + w + '\\b')),
    strong: p.strongTitle.map(rx),
    noSponsor: p.noSponsorPatterns.map(rx),
    yesSponsor: p.yesSponsorPatterns.map(rx),
    skills: p.skills.map((s) => ({ ...s, re: rx(s.re) })),
    maxScore: Math.min(24, p.skills.reduce((a, s) => a + s.w, 0)),
  };
}

// Years of experience the posting asks for (lowest number of the highest "N+ years ... experience" mention), or null.
export function requiredYears(text) {
  const t = text.toLowerCase();
  const found = [];
  const add = (n) => { n = Number(n); if (n >= 0 && n <= 20) found.push(n); };
  const a = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b[^.\n]{0,60}?(?:experience|exp\b)/g;
  const b = /(?:experience|exp\b)[^.\n]{0,40}?(\d{1,2})\s*\+?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?(?:years?|yrs?)\b/g;
  const c = /(?:minimum|at least|min\.?)\s*(?:of\s*)?(\d{1,2})\s*\+?\s*(?:years?|yrs?)/g;
  for (const re of [a, b, c]) for (const m of t.matchAll(re)) add(m[1]);
  return found.length ? Math.max(...found) : null;
}

export function evaluate(job, P) {
  const title = job.title || '';
  const desc = job.description || '';
  const text = `${title}\n${desc}`;
  const res = { tier: 'main', fit: null, matched: [], reqYears: null, visaText: '', reason: '' };

  if (P.seniorDrop.some((r) => r.test(title))) return { ...res, tier: 'drop', reason: 'seniority' };

  res.reqYears = job.expMin ?? requiredYears(desc);
  if (res.reqYears != null && res.reqYears > P.maxYearsRequired) return { ...res, tier: 'drop', reason: 'experience' };

  const domestic = P.domesticCountries.includes(job.country);
  if (!domestic && desc.length > 80 && P.noSponsor.some((r) => r.test(desc))) return { ...res, tier: 'drop', reason: 'no-sponsorship' };
  if (P.dropIfPhDRequired && /ph\.?d\.?[^.\n]{0,40}(required|must|mandatory)|(requires?|must (have|hold)|need)[^.\n]{0,30}ph\.?d/i.test(desc)) return { ...res, tier: 'drop', reason: 'phd-required' };
  if (P.yesSponsor.some((r) => r.test(desc))) res.visaText = 'Visa/relocation mentioned';

  const strongTitle = P.strong.some((r) => r.test(title));
  if (desc.length < 150) {
    res.tier = strongTitle ? 'main' : 'maybe';     // no description to judge from
    res.reason = 'no description';
    return res;
  }

  let sum = 0;
  for (const s of P.skills) if (s.re.test(text)) { sum += s.w; res.matched.push(s.name); }
  let fit = Math.round((100 * Math.min(sum, P.maxScore)) / P.maxScore);
  if (strongTitle) fit += 15;
  if (P.seniorSoft.some((r) => r.test(title))) fit -= 8;
  if (res.reqYears != null && res.reqYears > P.yearsExperience + 2) fit -= 8;
  if (res.visaText) fit += 5;
  res.fit = Math.max(0, Math.min(100, fit));
  res.tier = res.fit >= P.minScoreMain ? 'main' : res.fit >= P.minScoreMaybe ? 'maybe' : 'drop';
  if (res.tier === 'drop') res.reason = 'low-fit';
  return res;
}
