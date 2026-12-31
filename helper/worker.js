// The helper behind the departure sign, for Cloudflare Workers (free plan). See README.md here.
//
// One `Departures` object serves the whole world, so the feed is read at most twice a minute in all.
// Only the sites listed in wrangler.jsonc are answered, and only for this one question.
import { Board } from './board.js';

export class Departures {
  board = new Board();
  async fetch() { return Response.json(await this.board.answer()); }
}

let last = null; // saves asking the shared object again before it has anything new

export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url), site = request.headers.get('Origin');
    if (pathname !== '/exchange-place' || search) return new Response('Not found', { status: 404 });
    if (!site || !env.SITES.split(' ').includes(site)) return new Response('Not for this site', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': site, Vary: 'Origin', 'Cache-Control': 'no-store' };
    if (request.method !== 'GET') return new Response('Only GET', { status: 405, headers });
    try {
      if (!last || Date.now() >= last.next) last = await (await env.BOARD.get(env.BOARD.idFromName('exchange-place')).fetch('https://board/')).json();
      return Response.json({ ...last, now: Date.now() }, { headers });
    } catch { return Response.json({ ok: false, trains: [], now: Date.now() }, { status: 503, headers }); }
  },
};
