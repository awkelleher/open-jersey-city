# The helper behind the departure sign

The sign at the Exchange Place PATH station shows real trains. A web page may not read the Port Authority's feed itself, so this small program does, and hands the times to the site. **The site works without it:** until `departures` in `src/config.ts` holds its address, no sign is drawn and nothing is asked for.

## What keeps it small
- **One reading for everybody.** The feed is read at most twice a minute, however many people are looking, and not at all when nobody is near the sign.
- **One question.** It answers `/exchange-place` and nothing else, and only for the sites listed in `wrangler.jsonc`. Anyone can write a program that pretends to be such a site, so this keeps out other web pages, not a determined person.
- **No key, no records.** The PATH feed needs no key. The helper reads nothing about who asks and keeps nothing. Cloudflare, like any host, sees the visitor's address.
- **No bill.** On Cloudflare's free plan with no card on file, going over the limit (100,000 requests a day in December 2026) stops the helper until midnight UTC. The sign then says "No live times", and the rest of the site is unaffected.

## The feed
`https://www.panynj.gov/bin/portauthority/ridepath.json` is what the Port Authority's own PATH pages use. It is open but not documented, and no terms for its reuse were found on 30 December 2026. It may change or stop. If the Port Authority objects, empty `departures` and publish.

## Try it on this computer
```bash
npm run signs      # then open http://127.0.0.1:5173/?departures=local and go to Exchange Place
```

## Put it online
1. Make a free Cloudflare account. Do not add a card. Keep it apart from accounts that run anything you care about, since limits are shared across an account.
2. `cd helper`, then `npx wrangler login` and allow it in the browser.
3. `npx wrangler deploy` prints an address ending in `workers.dev`.
4. Put that address, followed by `/exchange-place`, in `departures` in `src/config.ts`. Then build, test and publish as usual.

To take it down: empty `departures`, publish, then `npx wrangler delete`.
