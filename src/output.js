import ExcelJS from 'exceljs';
import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { dataPath } from './util.js';
import { STATUSES, APPLIED } from './tracker.js';

const C = { navy: 'FF1F3864', white: 'FFFFFFFF', band: 'FFF2F6FC', line: 'FFD9E1F2', green: 'FFC6EFCE', yellow: 'FFFFF2CC', link: 'FF0563C1' };
const STATUS_COLORS = { 'To apply': 'FFDDEBF7', Applied: 'FFFFE699', Screening: 'FFFCE4D6', Interview: 'FFF4B183', Offer: 'FFA9D08E', Rejected: 'FFF8CBAD', Withdrawn: 'FFD9D9D9', 'Not interested': 'FFD9D9D9' };
const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const clean = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '').slice(0, 32000);

const OPEN_COLS = [
  ['Status', 'status', 15], ['New', 'isNew', 7], ['Fit %', 'fit', 7], ['Title', 'title', 42], ['Company', 'company', 26], ['Location', 'location', 20],
  ['Posted', 'posted', 11], ['Apply link', 'url', 11], ['Job description', 'description', 90], ['Matched skills', 'matchedText', 30],
  ['Visa sponsor / relocation', 'visa', 28], ['Exp. req (yrs)', 'reqYears', 9], ['Date applied', 'dateApplied', 13], ['Notes', 'notes', 30],
  ['Source', 'source', 20], ['First listed', 'firstSeen', 11], ['Country', 'country', 12], ['ID', 'id', 10],
];
const APPLIED_COLS = [
  ['Status', 'status', 15], ['Date applied', 'dateApplied', 13], ['Company', 'company', 26], ['Title', 'title', 42], ['Country', 'country', 12],
  ['Next step / follow-up', 'nextStep', 28], ['Notes', 'notes', 40], ['Last updated', 'updated', 12], ['Apply link', 'url', 11],
  ['Fit %', 'fit', 7], ['Job description', 'description', 90], ['ID', 'id', 10],
];

const view = (e, date) => ({
  ...e,
  isNew: e.firstSeen === date ? 'NEW' : '',
  fit: e.fit ?? '', reqYears: e.reqYears ?? '',
  visa: [e.sponsor, e.visaText].filter(Boolean).join(' | '),
  matchedText: (e.matched || []).join(', '),
});

function sheet(wb, name, cols, rows, date, tabColor) {
  const ws = wb.addWorksheet(name, { properties: { tabColor: { argb: tabColor } } });
  ws.columns = cols.map(([header, key, width]) => ({ header, key, width }));
  const head = ws.getRow(1);
  head.height = 28;
  head.eachCell((c) => { c.fill = fill(C.navy); c.font = { bold: true, color: { argb: C.white } }; c.alignment = { vertical: 'middle', wrapText: true }; });
  rows.forEach((e, i) => {
    const v = view(e, date);
    const row = ws.addRow(Object.fromEntries(cols.map(([, k]) => [k, typeof v[k] === 'string' ? clean(v[k]) : v[k]])));
    row.height = 62;
    row.eachCell({ includeEmpty: true }, (c, n) => {
      c.alignment = { vertical: 'top', wrapText: true };
      c.border = { bottom: { style: 'thin', color: { argb: C.line } } };
      if (i % 2) c.fill = fill(C.band);
      if (cols[n - 1]?.[1] === 'description') c.font = { size: 9 };
    });
    const at = (k) => (cols.some((c) => c[1] === k) ? row.getCell(k) : null);
    at('status').dataValidation = { type: 'list', allowBlank: false, formulae: [`"${STATUSES.join(',')}"`] };
    if (e.url) { at('url').value = { text: 'Apply →', hyperlink: e.url }; at('url').font = { color: { argb: C.link }, underline: true, bold: true }; }
    if (at('isNew') && v.isNew) { at('isNew').fill = fill(C.green); at('isNew').font = { bold: true }; }
    if (at('visa') && e.sponsor) at('visa').fill = fill(C.green);
    if (at('fit') && e.fit >= 60) { at('fit').fill = fill(C.green); at('fit').font = { bold: true }; }
    else if (at('fit') && e.fit >= 35) at('fit').fill = fill(C.yellow);
  });
  ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 4 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: cols.length - 1 } };
  ws.getColumn('id').hidden = true;
  // Status colours change as soon as you pick a value
  ws.addConditionalFormatting({
    ref: `A2:A${rows.length + 200}`,
    rules: STATUSES.map((s, i) => ({ type: 'expression', priority: i + 1, formulae: [`$A2="${s}"`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: STATUS_COLORS[s] } } } })),
  });
  return ws;
}

function dashboard(wb, tabs, applied, date, sourceStats) {
  const ws = wb.addWorksheet('Dashboard', { properties: { tabColor: { argb: C.navy } }, views: [{ showGridLines: false }] });
  ws.columns = [{ width: 34 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 60 }];
  ws.addRow(['Job tracker']).font = { size: 20, bold: true, color: { argb: C.navy } };
  ws.addRow([`Updated ${date}`]).font = { italic: true };
  const header = (cells) => { ws.addRow([]); const r = ws.addRow(cells); r.eachCell((c) => { c.fill = fill(C.navy); c.font = { bold: true, color: { argb: C.white } }; }); };
  header(['My applications', 'Count']);
  for (const s of APPLIED) {
    const r = ws.addRow([s, { formula: `COUNTIF(Applications!A:A,"${s}")`, result: applied.filter((e) => e.status === s).length }]);
    r.getCell(1).fill = fill(STATUS_COLORS[s]);
  }
  header(['Still to apply', 'Jobs', 'New today']);
  for (const [name, rows] of Object.entries(tabs)) ws.addRow([name, rows.length, rows.filter((e) => e.firstSeen === date).length]);
  header(['How to use']);
  for (const t of ['In the daily file (daily folder) change Status to "Applied" - at the next run the job appears here on Applications.',
    'On Applications, change Status to Screening / Interview / Offer / Rejected as things happen.',
    'Jobs you have not applied to are repeated in the next daily file (30 days). "Not interested" removes a job for good.',
    'Keep this file as .xlsx (do not convert it to a Google Sheet) and close it before 8:30 PM.']) ws.addRow([t]);
  header(['Source', 'Jobs found', 'New kept', 'Errors', 'Note']);
  for (const s of sourceStats) ws.addRow([s.name, s.raw, s.kept, s.errors, s.note || '']);
}

export async function writeTracker(file, { tabs, applied, sourceStats }, date) {
  const wb = new ExcelJS.Workbook();
  dashboard(wb, tabs, applied, date, sourceStats);
  sheet(wb, 'Applications', APPLIED_COLS, applied, date, 'FFFFC000');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, dataPath('tracker-backup.xlsx'));
  try { await wb.xlsx.writeFile(file); return { file, warning: '' }; } catch (e) {
    // Usually the file is open in Excel: keep the new data in a second file instead of failing
    const alt = file.replace(/\.xlsx$/, ` (new ${date}).xlsx`);
    await wb.xlsx.writeFile(alt);
    return { file: alt, warning: `The tracker was open or locked (${e.code || e.message}), so it was saved as "${path.basename(alt)}".` };
  }
}

const csvCell = (v) => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

// The day's file: every job you have not applied to yet (new ones marked NEW), one tab per country
export async function writeDaily(dir, tabs, date) {
  fs.mkdirSync(dir, { recursive: true });
  const wb = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(tabs)) sheet(wb, name, OPEN_COLS, rows, date, name === 'Maybe' ? 'FFA6A6A6' : 'FF4472C4');
  let xlsx = path.join(dir, 'Jobs ' + date + '.xlsx');
  try { await wb.xlsx.writeFile(xlsx); } catch { xlsx = path.join(dir, 'Jobs ' + date + ' (new).xlsx'); await wb.xlsx.writeFile(xlsx); }
  const cols = OPEN_COLS.filter((c) => c[1] !== 'id');
  const lines = [cols.map((c) => csvCell(c[0])).join(',')];
  for (const e of Object.values(tabs).flat()) { const v = view(e, date); lines.push(cols.map((c) => csvCell(clean(v[c[1]]))).join(',')); }
  const csv = path.join(dir, 'Jobs ' + date + '.csv');
  fs.writeFileSync(csv, '\uFEFF' + lines.join('\r\n'));
  return { xlsx, csv };
}

// Plain-language health report for the email: what did not work today, and why.
export function sourceReport(stats) {
  const why = (s) => (/blocked/i.test(s.note) ? 'the site blocked the automated browser' : s.note || 'returned no jobs') +
    (/indeed/i.test(s.name) && /blocked/i.test(s.note) ? ' - run "npm run setup-browser" and pass the check' : '');
  const skipped = stats.filter((s) => /^skipped/.test(s.note || ''));
  const ran = stats.filter((s) => !skipped.includes(s));
  const failed = ran.filter((s) => !s.raw);
  const partial = ran.filter((s) => s.raw && s.errors);
  const block = (title, list, line) => (list.length ? `${title}\n${list.map((s) => `- ${line(s)}`).join('\n')}` : '');
  const text = [
    failed.length || partial.length ? '' : 'All sources that ran worked today.',
    block('DID NOT WORK today (check these sites yourself):', failed, (s) => `${s.name}: ${why(s)}`),
    block('Only partly worked (some results may be missing):', partial, (s) => `${s.name}: ${s.raw} jobs, ${s.errors} failed requests`),
    block('Not set up (no key):', skipped, (s) => `${s.name}: ${s.note.replace('skipped: ', '')}`),
    'Not covered at all: LinkedIn directly (only what JSearch returns for UAE, Luxembourg and Finland, plus other boards).',
  ].filter(Boolean).join('\n\n');
  return { failed, partial, skipped, text };
}

export async function sendMail({ files, tabs, applied, newCount, sourceStats, warning, location }, date) {
  const { SMTP_USER, SMTP_PASS, MAIL_TO } = process.env;
  if (!SMTP_USER || !SMTP_PASS) { console.warn('SMTP_USER/SMTP_PASS not set - email skipped.'); return false; }
  const t = nodemailer.createTransport({ service: 'gmail', auth: { user: SMTP_USER, pass: SMTP_PASS } });
  const status = sourceReport(sourceStats);
  const failed = status.failed.length ? ` - FAILED: ${status.failed.map((s) => s.name.split(' (')[0]).join(', ')}` : '';
  const lines = Object.entries(tabs).map(([c, j]) => `${c}: ${j.length} to apply (${j.filter((e) => e.firstSeen === date).length} new)`);
  await t.sendMail({
    from: SMTP_USER, to: MAIL_TO || SMTP_USER, subject: `Job tracker ${date}: ${newCount} new jobs${failed}`,
    text: `${warning ? warning + '\n\n' : ''}${newCount} new jobs today.\nApplications tracked: ${applied.length}\n\n${lines.join('\n')}\n\n${status.text}\n\nMark Applied in the daily file inside ${location}\\daily. Your applications are tracked in Job Tracker.xlsx. Changes to email attachments are not read back.`,
    attachments: files.filter((f) => fs.existsSync(f)).map((f) => ({ filename: path.basename(f), path: f })),
  });
  return true;
}
