// Rewrites today's daily file and the tracker from saved data - no searching. Use after editing, to apply changes now.
import path from 'node:path';
import { loadEnv, readJson, ROOT } from './util.js';
import { loadState, saveState, importAll, openJobs, applications } from './tracker.js';
import { writeTracker, writeDaily, sendMail } from './output.js';

loadEnv();
const cfg = readJson(path.join(ROOT, 'config.json'));
const date = new Date().toISOString().slice(0, 10);
const dir = path.resolve(ROOT, cfg.trackerDir);
const trackerFile = path.join(dir, 'Job Tracker.xlsx');
const state = loadState();
await importAll(trackerFile, path.join(dir, 'daily'), state, date);

const order = (a, b) => String(b.firstSeen).localeCompare(a.firstSeen) || (!!b.sponsor - !!a.sponsor) || ((b.fit ?? 50) - (a.fit ?? 50));
const open = openJobs(state, cfg.keepOpenDays);
const tabs = {};
for (const c of [...Object.keys(cfg.countries), 'Remote']) tabs[c] = open.filter((e) => e.country === c && e.tier !== 'maybe').sort(order);
tabs.Maybe = open.filter((e) => e.tier === 'maybe').sort(order);
const applied = applications(state).sort((a, b) => String(b.dateApplied).localeCompare(a.dateApplied));

const written = await writeTracker(trackerFile, { tabs, applied, sourceStats: [] }, date);
const daily = await writeDaily(path.join(dir, 'daily'), tabs, date);
saveState(state);
console.log('Written:', daily.xlsx, '|', written.file, written.warning);
console.log('To apply:', open.length, '| applications:', applied.length);
if (process.argv.includes('--email')) {
  await sendMail({ files: [daily.xlsx, written.file, daily.csv], tabs, applied, newCount: open.filter((e) => e.firstSeen === date).length, sourceStats: [], warning: written.warning, location: dir }, date);
  console.log('Email sent.');
}
