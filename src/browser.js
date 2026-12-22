// Shared real-Chrome session for browser sources (headed: headless Chrome is blocked by Indeed/Instahyre).
// Uses its own profile folder (data/chrome-profile), so it never touches your everyday Chrome.
import { chromium } from 'playwright-core';
import { dataPath } from './util.js';
import { sleep } from './http.js';

let ctx = null;
let page = null;

export async function getPage() {
  if (!ctx) {
    ctx = await chromium.launchPersistentContext(dataPath('chrome-profile'), {
      channel: 'chrome', headless: false, viewport: { width: 1200, height: 850 },
      args: ['--disable-blink-features=AutomationControlled', '--window-position=40,40', '--window-size=1200,850'],
    });
    page = ctx.pages()[0] || (await ctx.newPage());
  }
  return page;
}

export async function closeBrowser() { if (ctx) { await ctx.close().catch(() => {}); ctx = null; page = null; } }

const BLOCK_RE = /just a moment|blocked|verify you are human|captcha|access denied|attention required/i;

// Opens a URL, waits for any bot-check page to clear (up to 25 s). Returns { page, blocked }.
export async function openUrl(url, settleMs = 3500) {
  const p = await getPage();
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  for (let i = 0; i < 12; i++) {
    const title = await p.title().catch(() => '');
    if (!BLOCK_RE.test(title)) break;
    await sleep(2000);
  }
  await sleep(settleMs + Math.random() * 1500);
  const title = await p.title().catch(() => '');
  return { page: p, blocked: BLOCK_RE.test(title), title };
}
