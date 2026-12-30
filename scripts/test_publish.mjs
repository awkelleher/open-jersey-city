#!/usr/bin/env node
// Rehearses the published site on this computer, without publishing anything.
//   npm run build && npm run test:publish            (-- --share also retakes public/share.jpg)
//
// Serves dist/ as GitHub Pages would: under /<repository>/, compressed, and strict about
// capital letters, which Windows and macOS forgive and GitHub does not.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

process.env.PLAYWRIGHT_BROWSERS_PATH ??= '0';
const { chromium, devices } = await import('playwright');
const [, repoUrl, name] = fs.readFileSync('src/config.ts', 'utf8').match(/repoUrl: '(https:\/\/github\.com\/[\w-]+\/([\w.-]+))'/);
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', txt: 'text/plain; charset=utf-8' };
const files = new Map();
(function add(dir) { for (const e of fs.readdirSync(path.join('dist', dir), { withFileTypes: true })) e.isDirectory() ? add(`${dir}${e.name}/`) : files.set(`/${name}/${dir}${e.name}`, path.join('dist', dir, e.name)); })('');
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = files.get(p.endsWith('/') ? `${p}index.html` : p);
  if (!file) return res.writeHead(404).end();
  const ext = file.split('.').at(-1), zip = /^(html|js|css|json|txt)$/.test(ext), body = fs.readFileSync(file);
  res.writeHead(200, { 'Content-Type': TYPES[ext] ?? 'application/octet-stream', ...(zip && { 'Content-Encoding': 'gzip' }) }).end(zip ? gzipSync(body) : body);
}).listen(4182, '127.0.0.1');
const site = `http://127.0.0.1:4182/${name}/`;
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const problems = [], outside = new Set();
let sent = 0;
async function visit(label, options, hash = '') {
  const context = await browser.newContext(options), page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${label}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${label}: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${label}: ${r.status()} ${r.url()}`); });
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(site) && !/^(data|blob):/.test(u)) outside.add(u); });
  page.on('requestfinished', async (r) => { try { sent += (await r.sizes()).responseBodySize; } catch { /* page closed */ } });
  await page.goto(site + hash);
  await page.waitForFunction(() => window.ob?.fullReady, null, { timeout: 60000 });
  return page;
}
try {
  const page = await visit('computer', { viewport: { width: 1200, height: 630 } });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2500);
  const download = sent;
  if (process.argv.includes('--share')) {
    await page.addStyleTag({ content: '#app > :not(#scene) { visibility: hidden !important } #share-note { position: fixed; right: 14px; bottom: 10px; font: 600 15px system-ui; color: #fff; text-shadow: 0 1px 3px #000 }' });
    await page.evaluate(() => { const n = document.createElement('div'); n.id = 'share-note'; n.textContent = 'Open Jersey City · map data © OpenStreetMap contributors'; document.body.append(n); });
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'public/share.jpg', type: 'jpeg', quality: 84 });
    console.log(`  public/share.jpg, ${Math.round(fs.statSync('public/share.jpg').size / 1024)} kB. Build again to include it.`);
    await page.reload();
    await page.waitForFunction(() => window.ob?.fullReady, null, { timeout: 60000 });
  }
  // The credits, the way to the code, and a correction that ends up in the right place.
  await page.click('#about-link');
  await page.waitForSelector(`#modal-body a[href="${repoUrl}"]`, { timeout: 10000 }); // About links to the repository
  const notices = await page.locator('#modal-body a[href*="THIRD-PARTY"]').getAttribute('href');
  assert.equal((await page.request.get(new URL(notices, site).href)).status(), 200, 'the notices open');
  await page.keyboard.press('Escape');
  const other = await visit('shared link', { viewport: { width: 1200, height: 800 } }, '#select=bldg-lot-14501-1');
  await other.click('[data-act="correct"]');
  const issue = await other.locator('a[href*="/issues/new"]').first().getAttribute('href');
  assert.ok(issue.startsWith(`${repoUrl}/issues/new?`) && issue.includes('bldg-lot-14501-1') && issue.length < 8000, `a correction opens an issue (${issue.length} characters)`);
  // Pages that make link previews read the plain HTML.
  const html = fs.readFileSync('dist/index.html', 'utf8');
  for (const k of ['og:title', 'og:description', 'og:url', 'og:image']) assert.match(html, new RegExp(`property="${k}" content="[^"]+"`), k);
  assert.ok(files.has(`/${name}/share.jpg`), 'the preview picture is in the build');
  const phone = await visit('phone', { ...devices['iPhone 14'] }, '#mode=walk');
  await phone.waitForLoadState('networkidle');
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out on a phone');
  assert.deepEqual([...outside], [], 'only the site\'s own files are requested');
  assert.deepEqual(problems, []);
  console.log(`Published as /${name}/ it works: ${files.size} files, ${(download / 1e6).toFixed(1)} MB to open on a computer. No outside requests, missing files or errors.`);
} finally { await browser.close(); server.close(); }
