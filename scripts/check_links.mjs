#!/usr/bin/env node
// Looks for dead restaurant links. Needs the internet, so it is not part of `npm run verify`.
//
//   npm run links
//
// Opens every page in config/food_links.json and reports sites that are gone, moved to
// another domain, or taken over (lapsed names are often bought by gambling spam).
// Many sites turn away automated visits. Those are listed for a person to open.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { places } = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'food_links.json'), 'utf8'));
const jobs = new Map();
for (const l of Object.values(places)) for (const url of [l.website, l.menu]) if (url) jobs.set(url.split('#')[0], l.name);
const SPAM = /\bslot (gacor|online)\b|\bslot777\b|\btogel\b|\bcasino\b|domain (is )?for sale|buy this domain|this domain (is|isn't|may be)|recently registered/i;
const base = (u) => new URL(u).hostname.split('.').slice(-2).join('.');
const found = { ok: [], gone: [], taken: [], moved: [], refused: [] };

async function check([url, name]) {
  const line = `${name}: ${url}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; link-check)', accept: 'text/html' }, signal: AbortSignal.timeout(12000) });
      const page = (await res.text()).slice(0, 400000);
      if ([404, 410].includes(res.status)) return found.gone.push(`${line} (${res.status})`);
      if (!res.ok) return found.refused.push(`${line} (${res.status})`);
      if (SPAM.test(page.replace(/<script[\s\S]*?<\/script>/gi, ' '))) return found.taken.push(line);
      if (base(res.url) !== base(url)) return found.moved.push(`${line} -> ${res.url}`);
      return found.ok.push(line);
    } catch (e) {
      const code = e.cause?.code ?? e.name;
      if (/ENOTFOUND|CERT|SSL|ERR_TLS/.test(code)) return found.gone.push(`${line} (${code})`);
      if (attempt) return found.refused.push(`${line} (${code})`);
    }
  }
}
const queue = [...jobs];
await Promise.all(Array.from({ length: 12 }, async () => { while (queue.length) await check(queue.shift()); }));

console.log(`${found.ok.length} of ${jobs.size} pages open.`);
for (const [key, title] of [['gone', 'Gone'], ['taken', 'Looks taken over'], ['moved', 'Now on another domain'], ['refused', 'Could not check, open by hand']]) if (found[key].length) console.log(`\n${title}:\n  ${found[key].sort().join('\n  ')}`);
process.exitCode = found.gone.length + found.taken.length ? 1 : 0;
