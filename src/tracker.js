// The tracker's memory (data/tracker.json) + reading back what you changed in the Excel file.
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { dataPath, readJson, writeJson, normName } from './util.js';

export const STATUSES = ['To apply', 'Applied', 'Screening', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Not interested'];
export const APPLIED = STATUSES.slice(1, 7);   // these live on the Applications sheet

const FILE = () => dataPath('tracker.json');
export const loadState = () => readJson(FILE(), {});
export const saveState = (s) => writeJson(FILE(), s);

const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '').trim().slice(0, 10));
const canon = (v) => STATUSES.find((s) => s.toLowerCase() === String(v ?? '').trim().toLowerCase());

export function addJob(state, j, date) {
  if (state[j._key]) return;
  state[j._key] = {
    id: j._key, title: j.title, company: j.company, country: j.country, location: j.location || '', url: j.url,
    posted: j.posted ? String(j.posted).slice(0, 10) : '', firstSeen: date, source: j.source || '', sponsor: j.sponsor || '',
    visaText: j.visaText || '', fit: j.fit ?? null, tier: j.tier, reqYears: j.reqYears ?? null, expMin: j.expMin ?? null,
    matched: j.matched || [], direct: !!j.direct, description: j.description || '',
    status: 'To apply', dateApplied: '', notes: '', nextStep: '', updated: '',
  };
}

// Copies your edits (status, date applied, notes, next step) from the Excel file into the state.
// Throws if the file exists but cannot be read, so it is never overwritten with your edits lost.
export async function importEdits(file, state, date, { dayFile = false } = {}) {
  if (!fs.existsSync(file)) return 0;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  let changed = 0;
  wb.eachSheet((ws) => {
    if (ws.name === 'Dashboard') return;
    const col = {};
    ws.getRow(1).eachCell((c, i) => { col[c.text.trim()] = i; });
    if (!col.Status) return;
    ws.eachRow((row, n) => {
      if (n === 1) return;
      const text = (h) => (col[h] ? row.getCell(col[h]).text.trim() : '');
      let id = text('ID');
      let e = state[id];
      if (!e) {                                  // a row you typed yourself (applied somewhere else)
        const company = text('Company'), title = text('Title');
        if (!company || !title) return;
        const country = text('Country') || ws.name;
        id = [normName(company), normName(title), country].join('|');
        e = state[id] || (state[id] = { id, title, company, country, url: '', firstSeen: date, source: 'Added by you', matched: [], description: '', status: 'To apply', dateApplied: '', notes: '', nextStep: '', updated: '' });
      }
      const status = canon(text('Status')) || e.status;
      // An older day file must not undo what is already in the tracker.
      if (dayFile && (e.status !== 'To apply' || (status === 'To apply' && !text('Notes') && !text('Date applied')))) return;
      const next = {
        status,
        dateApplied: col['Date applied'] ? day(row.getCell(col['Date applied']).value) : e.dateApplied,
        notes: col.Notes ? text('Notes') : e.notes,
        nextStep: col['Next step / follow-up'] ? text('Next step / follow-up') : e.nextStep,
      };
      if (APPLIED.includes(status) && !next.dateApplied) next.dateApplied = e.dateApplied || date;
      if (Object.keys(next).some((k) => (next[k] || '') !== (e[k] || ''))) { Object.assign(e, next, { updated: date }); changed++; }
    });
  });
  return changed;
}

export const openJobs = (state, keepDays) => Object.values(state).filter((e) =>
  e.status === 'To apply' && !e.filtered && (Date.now() - new Date(e.firstSeen)) / 86400000 <= keepDays);
export const applications = (state) => Object.values(state).filter((e) => APPLIED.includes(e.status));

// Reads your changes from the tracker and from every day file you saved since the last run.
export async function importAll(trackerFile, dayDir, state, date) {
  let n = await importEdits(trackerFile, state, date);
  const memoFile = dataPath('imported.json');
  const memo = readJson(memoFile, {});
  const files = fs.existsSync(dayDir) ? fs.readdirSync(dayDir).filter((f) => /^Jobs .*\.xlsx$/.test(f)).sort() : [];
  for (const f of files) {
    const full = path.join(dayDir, f), m = fs.statSync(full).mtimeMs;
    if (memo[f] === m) continue;                     // not touched since we last read or wrote it
    n += await importEdits(full, state, date, { dayFile: true });
    memo[f] = m;
  }
  writeJson(memoFile, memo);
  return n;
}
