import path from 'node:path';
import { loadEnv, readJson, writeJson, dataPath, ROOT, normName, detectCountry, ageDays, pool, urlKey } from './util.js';
import { sleep } from './http.js';
import { loadSponsors, sponsorNote } from './sponsors.js';
import { loadSources, expandTasks } from './sources/registry.js';
import { fetchBoard, discoverBoard } from './sources/ats.js';
import { loadCompanies, discoverFromSponsors } from './companies.js';
import { compileProfile, evaluate } from './match.js';
import { writeTracker, writeDaily, sendMail, sourceReport } from './output.js';
import fs from 'node:fs';
import { loadState, saveState, addJob, importAll, openJobs, applications } from './tracker.js';
import { enrich } from './enrich.js';
import { closeBrowser } from './browser.js';

loadEnv();
const args = process.argv.slice(2);
const flag = (n) => (args.find((a) => a.startsWith(`--${n}=`)) || '').split('=')[1];
const noEmail = args.includes('--no-email');
const discoverN = Number(flag('discover') || 0);
const only = (flag('only') || '').toLowerCase();
const cfg = readJson(path.join(ROOT, 'config.json'));
const P = compileProfile(readJson(path.join(ROOT, 'profile.json')));
const date = new Date().toISOString().slice(0, 10);

const sponsors = await loadSponsors();
const { sources, skipped } = await loadSources();
for (const s of skipped) console.log('  (skipped) ' + s);

// ---- 1. Job sources (every entry of sources.json + plugins)
const all = [];
const stats = new Map();
const noBrowser = args.includes('--no-browser');
const seenFile = dataPath('seen-jobs.json');
const seen = readJson(seenFile, {});
const jobKey = (j) => [normName(j.company), normName(j.title), j.country].join('|');
// A job counts as already sent if EITHER its company+title+country OR its link was sent before.
const isSeen = (j) => !!(seen[jobKey(j)] || (j.url && seen[urlKey(j.url)]));
const active = sources.filter((s) => s.kind === 'jobs' && (!only || s.name.toLowerCase().includes(only)) && !(noBrowser && s.browser));
console.log(`Running ${active.length} job sources (${active.filter((s) => s.browser).length} use the browser)...`);
const runSource = async (src) => {
  const stat = { name: src.name, requests: 0, raw: 0, kept: 0, errors: 0, note: '' };
  stats.set(src.name, stat);
  const missing = src.missingEnv();
  if (missing.length) { stat.note = 'skipped: missing ' + missing.join(', '); return; }
  for (const t of expandTasks(src, cfg)) {
    if ((stat.blocks || 0) >= 3) { stat.note = 'stopped early: site kept blocking'; break; }
    let rows = [];
    try { rows = await src.run({ ...t, cfg, stat, isSeen }); } catch (e) { stat.errors++; stat.lastError = e.message; }
    for (const r of rows) { r._src = src.name; r.source ||= src.name; }
    stat.raw += rows.length; all.push(...rows);
    if (src.delayMs) await sleep(src.delayMs);
  }
  if (stat.errors) stat.note = `errors: ${stat.errors} (${stat.lastError})${stat.note ? '; ' + stat.note : ''}`;
  if (stat.empty && !stat.raw) stat.note += ' EMPTY: page loaded but no jobs read - layout may have changed';
  console.log(`  ${src.name}: ${stat.raw} jobs, ${stat.requests} requests${stat.errors ? ', ' + stat.errors + ' errors' : ''}${stat.note ? ' - ' + stat.note : ''}`);
};
await pool(active.filter((s) => !s.browser), 6, runSource);
for (const src of active.filter((s) => s.browser)) await runSource(src);   // one real Chrome window, one site at a time
await closeBrowser();

// ---- 2. Company-list sources (e.g. Y Combinator) -> discover their public career pages
for (const src of sources.filter((s) => s.kind === 'companies' && (!only || s.name.toLowerCase().includes(only)))) {
  const stat = { name: src.name, requests: 0, raw: 0, kept: 0, errors: 0, note: 'company list' };
  stats.set(src.name, stat);
  const names = (await src.run({ cfg, stat })).map((c) => c.name);
  stat.raw = names.length;
  const n = await discoverFromSponsors(names, cfg.maxYcPerRun || 40);
  stat.note = `${names.length} companies listed, ${n} new career feeds found`;
  console.log(`  ${src.name}: ${stat.note}`);
}
if (discoverN) {
  const both = [...sponsors.gb].filter(([k]) => sponsors.nl.has(k)).map(([, v]) => v);
  const n = await discoverFromSponsors([...both, ...sponsors.gb.values(), ...sponsors.nl.values()], discoverN);
  console.log(`Sponsor discovery added ${n} company career-page feeds.`);
}

// ---- 3. Company career pages (watchlist: seed + learned)
const companies = loadCompanies();
console.log(`Checking ${companies.length} company career-page feeds...`);
const watched = new Set(companies.map((c) => normName(c.name)));
const atsStat = { name: 'Company career pages', requests: companies.length, raw: 0, kept: 0, errors: 0, note: '' };
stats.set(atsStat.name, atsStat);
await pool(companies, 8, async (co) => {
  const rows = await fetchBoard(co);
  if (!rows) { atsStat.errors++; return; }
  for (const r of rows) { r.country = detectCountry(r.location, cfg.countries) || ''; r._src = atsStat.name; }
  const ok = rows.filter((r) => r.country); atsStat.raw += ok.length; all.push(...ok);
});

// ---- 4. Learn: verified-sponsor companies seen in results that have a public careers feed -> watchlist
const learnedFile = dataPath('companies-learned.json');
const miss = new Set(readJson(dataPath('discover-miss.json'), []));
const candidates = [...new Set(all
  .filter((j) => j.company && sponsorNote(j.company, sponsors) && !watched.has(normName(j.company)) && !miss.has(normName(j.company)))
  .map((j) => j.company))].slice(0, cfg.maxLearnPerRun);
if (candidates.length) {
  const learned = readJson(learnedFile, []);
  await pool(candidates, 6, async (name) => {
    const hit = await discoverBoard(name);
    if (!hit) { miss.add(normName(name)); return; }
    learned.push(hit);
    for (const r of (await fetchBoard(hit)) || []) { r.country = detectCountry(r.location, cfg.countries) || ''; r._src = atsStat.name; if (r.country) { atsStat.raw++; all.push(r); } }
    console.log(`  learned careers feed: ${name} (${hit.ats})`);
  });
  writeJson(learnedFile, learned); writeJson(dataPath('discover-miss.json'), [...miss]);
}

// ---- 5. Filter + match against your profile
const titleRes = cfg.titleMatch.map((p) => new RegExp(p, 'i'));
const exclRes = cfg.titleExclude.map((w) => new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i'));
const coreSkills = P.skills.filter((s) => s.w >= 3);
const byKey = new Map();
const dropped = {};
const drop = (why) => { dropped[why] = (dropped[why] || 0) + 1; };
for (const j of all) {
  if (!j.title || !j.company || !j.url || !j.country) continue;
  if (exclRes.some((r) => r.test(j.title))) continue;
  const text = `${j.title}\n${j.description || ''}`;
  const titleOK = titleRes.some((r) => r.test(j.title));
  if (!titleOK) {
    const aiHits = coreSkills.filter((s) => s.re.test(text)).length;
    if (!(aiHits >= 3 && /engineer|scientist|developer|researcher|specialist|consultant|architect/i.test(j.title))) continue;
  }
  if (j.posted && ageDays(j.posted) > (j.maxAge || cfg.maxAgeDays)) { drop('too old'); continue; }
  j.sponsor = sponsorNote(j.company, sponsors, j.country);
  const ev = evaluate(j, P);
  if (ev.tier === 'drop') { drop(ev.reason); continue; }
  Object.assign(j, ev);
  const key = [normName(j.company), normName(j.title), j.country].join('|');
  const prev = byKey.get(key);
  if (!prev || (!prev.direct && j.direct) || ((prev.fit ?? -1) < (j.fit ?? -1) && prev.direct === j.direct)) byKey.set(key, { ...j, _key: key });
}
const kept = [...byKey.values()];

// ---- 6. Tracker: add new jobs, get full descriptions, re-check them, apply your edits, write the Excel
const trackerDir = path.resolve(ROOT, cfg.trackerDir);
const trackerFile = path.join(trackerDir, 'Job Tracker.xlsx');
const state = loadState();
await importAll(trackerFile, path.join(trackerDir, 'daily'), state, date);          // your changes first, so applied jobs are not re-processed

const fresh = kept.filter((j) => !isSeen(j) && !state[j._key]);
for (const j of fresh) { addJob(state, j, date); const s = stats.get(j._src); if (s) s.kept++; }
console.log(`Matching jobs: ${kept.length}, new: ${fresh.length}. Dropped by rules: ${JSON.stringify(dropped)}`);
saveState(state);

// Full job descriptions for listings that only had a snippet (newest and best first), then re-check your rules on them
const rank = (a, b) => String(b.firstSeen).localeCompare(a.firstSeen) || (a.tier === b.tier ? (b.fit ?? 50) - (a.fit ?? 50) : a.tier === 'main' ? -1 : 1);
if (!args.includes('--no-browser') && !args.includes('--no-details')) {
  const s = await enrich(openJobs(state, cfg.keepOpenDays).sort(rank), cfg.maxDetailPages);
  await closeBrowser();
  console.log(`Descriptions fetched: ${s.got}/${s.tried}${s.blocked ? ', blocked pages: ' + s.blocked : ''}`);
}
let filtered = 0;
for (const e of openJobs(state, cfg.keepOpenDays)) {
  if (!e.enriched) continue;
  const ev = evaluate(e, P);
  const old = e.posted && ageDays(e.posted) > cfg.keepOpenDays;
  if (ev.tier === 'drop' || old) { e.filtered = old ? 'too old' : ev.reason; filtered++; continue; }
  Object.assign(e, { fit: ev.fit, tier: ev.tier, matched: ev.matched, reqYears: ev.reqYears, visaText: ev.visaText });
}
if (filtered) console.log(`Removed ${filtered} jobs after reading the full description.`);

await importAll(trackerFile, path.join(trackerDir, 'daily'), state, date);          // again: anything you changed while the run was going
const order = (a, b) => (String(b.firstSeen).localeCompare(a.firstSeen)) || (!!b.sponsor - !!a.sponsor) || ((b.fit ?? 50) - (a.fit ?? 50)) || String(b.posted).localeCompare(String(a.posted));
const open = openJobs(state, cfg.keepOpenDays);
const tabs = {};
for (const cname of [...Object.keys(cfg.countries), 'Remote']) tabs[cname] = open.filter((e) => e.country === cname && e.tier !== 'maybe').sort(order);
tabs.Maybe = open.filter((e) => e.tier === 'maybe').sort(order);
const applied = applications(state).sort((a, b) => String(b.dateApplied).localeCompare(a.dateApplied));
const newToday = open.filter((e) => e.firstSeen === date);

const sourceStats = [...stats.values()];
const written = await writeTracker(trackerFile, { tabs, applied, sourceStats }, date);
const daily = await writeDaily(path.join(trackerDir, 'daily'), tabs, date);
saveState(state);
console.log('Tracker written:', written.file, written.warning);
console.log('Open per tab:', JSON.stringify(Object.fromEntries(Object.entries(tabs).map(([k, v]) => [k, v.length]))), 'new today:', newToday.length);

// The tracker is the delivery: once saved, these jobs count as seen.
for (const j of fresh) { seen[j._key] = date; seen[urlKey(j.url)] = date; }
for (const k of Object.keys(seen)) if (Date.now() - new Date(seen[k]) > 90 * 86400000) delete seen[k];
writeJson(seenFile, seen);
// Health note in the Drive folder, so you can see at a glance if a site did not work
fs.writeFileSync(path.join(trackerDir, 'Run status.txt'), ['Last run: ' + new Date().toLocaleString(), 'New jobs today: ' + newToday.length, 'File: daily/' + path.basename(daily.xlsx), written.warning, '', sourceReport(sourceStats).text].join('\r\n').replace(/(?<!\r)\n/g, '\r\n'));
if (!noEmail && cfg.sendEmail !== false) {
  const ok = await sendMail({ files: [daily.xlsx, written.file, daily.csv], tabs, applied, newCount: newToday.length, sourceStats, warning: written.warning, location: trackerDir }, date)
    .catch((e) => { console.error('Email failed:', e.message); return false; });
  console.log(ok ? 'Email sent.' : 'Email not sent - the files are in ' + trackerDir);
}
