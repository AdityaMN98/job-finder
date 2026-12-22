// One-time (and occasional) helper: opens the job sites in the job finder's own Chrome profile so YOU can
// pass any "are you human" check or log in. The nightly run then reuses those cookies. Close the window when done.
import { getPage, closeBrowser } from './browser.js';

const sites = ['https://in.indeed.com/jobs?q=machine+learning+engineer', 'https://wellfound.com/role/l/machine-learning-engineer/india', 'https://www.instahyre.com/machine-learning-jobs/'];
const page = await getPage();
for (const [i, url] of sites.entries()) {
  const p = i === 0 ? page : await page.context().newPage();
  await p.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
}
console.log('Chrome is open with Indeed, Wellfound and Instahyre in separate tabs.');
console.log('Complete any "verify you are human" check on Indeed (and log in anywhere you like), then CLOSE the Chrome window.');
await new Promise((resolve) => page.context().on('close', resolve));
await closeBrowser();
console.log('Done - the nightly run will reuse this browser profile.');
