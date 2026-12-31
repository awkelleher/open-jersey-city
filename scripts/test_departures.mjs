#!/usr/bin/env node
// The helper behind the departure sign: how often it reads the feed, and what it does when the feed fails.
//   npm run test:signs            (no internet needed)
//   npm run test:signs -- --live  also reads the real feed once
import assert from 'node:assert/strict';
import { Board, FEED, HOLD, read } from '../helper/board.js';
import worker, { Departures } from '../helper/worker.js';

const start = Date.parse('2026-12-30T19:00:00-05:00'), stamp = (t) => new Date(t).toISOString();
const feed = (t) => ({ results: [{ consideredStation: 'EXP', destinations: [
  { label: 'ToNY', messages: [{ secondsToArrival: '120', lineColor: 'D93A30', headSign: 'World Trade Center', lastUpdated: stamp(t) }] },
  { label: 'ToNJ', messages: [{ secondsToArrival: '40', lineColor: '4D92FB,FF9900', headSign: 'Journal Square via Hoboken', lastUpdated: stamp(t) }, { secondsToArrival: 'x', headSign: 'Broken', lastUpdated: stamp(t) }, { secondsToArrival: '9', headSign: '<b>', lastUpdated: 'never' }] }] }] });

let now = start, calls = 0, down = false;
const get = async (url) => { assert.equal(url, FEED); calls++; await new Promise((r) => setTimeout(r, 5)); if (down) throw new Error('down'); return { ok: true, json: async () => feed(now) }; };
const trains = read(feed(start));
assert.deepEqual(trains.map((t) => [t.side, t.to, t.at - start, t.colours.length]), [['NJ', 'Journal Square via Hoboken', 40_000, 2], ['NY', 'World Trade Center', 120_000, 1]]);
assert.throws(() => read({ results: [] })); assert.throws(() => read(null));

const board = new Board(get, () => now);
const crowd = await Promise.all(Array.from({ length: 10_000 }, () => board.answer()));
assert.equal(calls, 1); assert(crowd.every((a) => a.ok && a.trains.length === 2));
calls = 0; const from = now;
for (; now < from + 3_600_000; now += 1000) await Promise.all([board.answer(), board.answer(), board.answer()]);
const hour = calls; assert(hour <= 3_600_000 / HOLD, `${hour} readings in an hour`);
down = true; calls = 0; now += HOLD;
const kept = await board.answer(); assert(!kept.ok && kept.trains.length === 2, 'the last good times are kept, with their age');
for (let i = 0; i < 500; i++) await board.answer();
assert.equal(calls, 1, 'a feed that is down is not asked again and again');

// the front door: which sites and questions are answered
const real = globalThis.fetch, clock = Date.now; let read1 = 0;
globalThis.fetch = async () => { read1++; return Response.json(feed(clock())); };
const shared = new Departures(), env = { SITES: 'https://awkelleher.github.io http://127.0.0.1:5173', BOARD: { idFromName: (n) => n, get: () => shared } };
const ask = (path, site, method = 'GET') => worker.fetch(new Request(`https://signs.test${path}`, { method, headers: site ? { Origin: site } : {} }), env);
const good = await ask('/exchange-place', 'https://awkelleher.github.io');
assert.equal(good.status, 200); assert.equal(good.headers.get('Access-Control-Allow-Origin'), 'https://awkelleher.github.io');
const said = await good.json(); assert(said.trains.length === 2 && Math.abs(said.now - clock()) < 2000);
for (const [path, site, method, status] of [['/exchange-place', 'https://other.example', 'GET', 403], ['/exchange-place', null, 'GET', 403], ['/exchange-place?x=1', 'https://awkelleher.github.io', 'GET', 404], ['/', 'https://awkelleher.github.io', 'GET', 404], ['/exchange-place', 'https://awkelleher.github.io', 'POST', 405]]) assert.equal((await ask(path, site, method)).status, status, `${method} ${path} from ${site}`);
await Promise.all(Array.from({ length: 2000 }, () => ask('/exchange-place', 'https://awkelleher.github.io')));
assert.equal(read1, 1);
globalThis.fetch = real;
console.log(`departures helper passed: 10,000 people at once cost 1 reading, an hour of asking cost ${hour}; other sites and questions are turned away`);
if (process.argv.includes('--live')) { const b = new Board(), a = await b.answer(); assert(a.ok, 'the real feed answers'); console.log(`real feed: ${a.trains.map((t) => `${t.to} ${Math.round((t.at - Date.now()) / 1000)} s`).join(', ')}`); }
