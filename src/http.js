// Small HTTP helper used by every source. Throws on failure so callers can count errors per source.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function httpJson(url, { method = 'GET', headers = {}, body, timeout = 25000, retries = 1 } = {}) {
  let last;
  for (let i = 0; i <= retries; i++) {
    try {
      const r = await fetch(url, {
        method,
        headers: { 'User-Agent': 'Mozilla/5.0 job-finder', Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
        signal: AbortSignal.timeout(timeout),
      });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) { last = e; if (i < retries) await sleep(1000 * (i + 1)); }
  }
  throw last;
}
