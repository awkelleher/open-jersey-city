# evidence/

Dated evidence that corrections cite. A correction says *what* changed. Evidence shows *why we believe it*.

## Photos

- File name: `YYYY-MM-DD-short-place-description.jpg`, e.g. `2027-01-15-1842-beacon-st-facade.jpg`.
- Use only photos you took yourself, or have permission to share. By adding one you license it under CC BY 4.0 unless you state otherwise in a sidecar record.
- Keep each photo under ~1 MB (long edge ≈ 1600 px).
- Avoid identifiable people and licence plates. Crop or blur if necessary.
- Do not use images from Google Street View or other commercial imagery. Their terms forbid it.

## Evidence records (JSON)

For documents, permits, atlases, or to add context to a photo, add a small JSON record:

```json
{
  "id": "ev-YYYYMMDD-slug",
  "supports": ["c-YYYYMMDD-slug"],
  "feature": "bldg-xxxxxxxx",
  "kind": "photo | documentary | permit | measurement | field-observation",
  "title": "What the source is",
  "url": "https://…",
  "consulted": "YYYY-MM-DD",
  "summary": "What the source says, in your own words",
  "photo": "evidence/YYYY-MM-DD-….jpg or null",
  "license": "CC BY 4.0 / facts only / …"
}
```

Then point to it from the correction with `"evidence": "evidence/<file>.json"` (or `"photo": "evidence/<file>.jpg"`). `npm run verify` checks that referenced evidence files exist.

[`2026-12-26-jfk-birthplace-nps.json`](2026-12-26-jfk-birthplace-nps.json) is a documentary example supporting correction `c-20261226-jfk-birthplace-note`. It deliberately has no photo: Open Brookline never fabricates imagery.
