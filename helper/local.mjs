// The helper on this computer, to try the sign before it is online:
//   npm run signs        then open http://127.0.0.1:5173/?departures=local
import http from 'node:http';
import { Board } from './board.js';

const board = new Board();
http.createServer(async (q, r) => {
  const site = q.headers.origin;
  if (q.url !== '/exchange-place' || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(site ?? '')) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': site, 'Cache-Control': 'no-store' });
  r.end(JSON.stringify({ ...await board.answer(), now: Date.now() }));
}).listen(8788, '127.0.0.1', () => console.log('Live PATH times on http://127.0.0.1:8788/exchange-place'));
