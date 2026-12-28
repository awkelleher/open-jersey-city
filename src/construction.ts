import { ProjectionCache } from './labels';
// Construction, permit and planning signs from public Brookline records
// (public/data/construction.json, baked from data/construction/). Each sign is a
// billboard sprite on a pole, sized to stay readable from street level to the atlas
// overview, with a matching focusable button so signs work from the keyboard.
//
// Wording rules (from the research notes): "Under construction" only where a dated
// public source reports work underway; issued permits say "Building permit issued";
// cleared or proposed sites say plainly that construction has not been confirmed.
import * as THREE from 'three';
import type { ConstructionData, ConstructionSite } from './data';

type Ground = (x: number, y: number) => number;
type Top = (x: number, y: number) => number;

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Style { band: string; bandText: string; heading: string; stripe?: string }
function styleFor(s: ConstructionSite): Style {
  if (s.status === 'under construction') return { band: '#e8772e', bandText: '#1d1d1f', heading: 'UNDER CONSTRUCTION', stripe: '#1d1d1f' };
  if (s.status === 'active permit') return { band: '#f2c230', bandText: '#1d1d1f', heading: 'BUILDING PERMIT ISSUED' };
  if (s.id === 'cons-waldo-durgin') return { band: '#3b6f96', bandText: '#ffffff', heading: 'CLEARED SITE · PLANS ONLY' };
  return { band: '#3b6f96', bandText: '#ffffff', heading: s.status === 'approved not started' ? 'APPROVED · NOT STARTED' : 'PROPOSED · NOT STARTED' };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    let last = lines[maxLines - 1];
    while (ctx.measureText(last + '…').width > maxW && last.length > 1) last = last.slice(0, -1);
    lines[maxLines - 1] = last.replace(/[\s,.;:]+$/, '') + '…';
  }
  return lines;
}

/** Sign face drawn to a canvas: status band, name, a short plain-English line, checked date. */
function signTexture(s: ConstructionSite, big: boolean) {
  const W = big ? 1024 : 512, H = big ? 560 : 200;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  const st = styleFor(s);
  const r = big ? 26 : 14;
  ctx.fillStyle = '#fbf8f2';
  ctx.strokeStyle = '#1d1d1f';
  ctx.lineWidth = big ? 10 : 6;
  ctx.beginPath(); ctx.roundRect(5, 5, W - 10, H - 10, r); ctx.fill(); ctx.stroke();
  const bandH = big ? 128 : 70;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(5, 5, W - 10, bandH, [r, r, 0, 0]); ctx.clip();
  ctx.fillStyle = st.band; ctx.fillRect(0, 0, W, bandH + 5);
  if (st.stripe) {
    ctx.fillStyle = st.stripe; ctx.globalAlpha = 0.85;
    for (let x = -bandH; x < W; x += 56) { ctx.beginPath(); ctx.moveTo(x, bandH + 5); ctx.lineTo(x + 26, bandH + 5); ctx.lineTo(x + 26 + bandH, 0); ctx.lineTo(x + bandH, 0); ctx.fill(); }
    ctx.globalAlpha = 1;
    // a light plate behind the heading so it reads over the stripes
    ctx.fillStyle = st.band; ctx.fillRect(big ? 40 : 18, big ? 26 : 14, W - (big ? 80 : 36), bandH - (big ? 50 : 26));
  }
  ctx.restore();
  ctx.fillStyle = st.bandText;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `800 ${big ? 60 : 30}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
  ctx.fillText(st.heading, W / 2, 5 + bandH / 2 + 2, W - 60);
  ctx.fillStyle = '#1d1d1f';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  if (big) {
    ctx.font = "700 54px system-ui, -apple-system, 'Segoe UI', sans-serif";
    const title = s.title ? `${s.name}` : s.name;
    ctx.fillText(wrap(ctx, title, W - 90, 1)[0], 45, bandH + 78);
    ctx.font = "400 38px system-ui, -apple-system, 'Segoe UI', sans-serif";
    const line = s.headline || s.description;
    const lines = wrap(ctx, line, W - 90, s.headline ? 5 : 4);
    lines.forEach((l, i) => ctx.fillText(l, 45, bandH + 138 + i * 48));
    ctx.font = "500 28px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillStyle = '#5b5a55';
    ctx.fillText(`Checked ${s.checked} · public records · click for sources`, 45, H - 34);
  } else {
    ctx.font = "600 30px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillText(wrap(ctx, s.address, W - 50, 1)[0], 25, bandH + 52);
    ctx.font = "400 22px system-ui, -apple-system, 'Segoe UI', sans-serif";
    ctx.fillStyle = '#5b5a55';
    ctx.fillText(`Checked ${s.checked}`, 25, bandH + 92);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, aspect: W / H };
}

interface Sign { site: ConstructionSite; sprite: THREE.Sprite; pole: THREE.Mesh; ring: THREE.Mesh | null; h: number; w: number; top: number; base: number; big: boolean; btn: HTMLButtonElement }

export type ConsLayer = 'construction' | 'planning' | 'permits';

export class ConstructionLayer {
  group = new THREE.Group();
  signs: Sign[] = [];
  /** which tiers are shown */
  show: Record<ConsLayer, boolean> = { construction: true, planning: false, permits: false };
  onOpen: ((s: ConstructionSite, btn: HTMLButtonElement) => void) | null = null;
  private cache = new ProjectionCache();
  private v = new THREE.Vector3();

  constructor(public data: ConstructionData | null, ground: Ground, overlay: HTMLElement) {
    this.group.name = 'construction';
    if (!data) return;
    const poleMat = new THREE.MeshStandardMaterial({ color: '#3a3a3c', roughness: 0.6, metalness: 0.4 });
    const poleGeo = new THREE.CylinderGeometry(1, 1, 1, 8); poleGeo.translate(0, 0.5, 0);
    for (const site of data.sites) {
      const big = site.tier !== 'permit';
      const { tex, aspect } = signTexture(site, big);
      const mat = new THREE.SpriteMaterial({ map: tex, toneMapped: false, fog: false, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.center.set(0.5, 0);
      const g = ground(site.x, site.y);
      const base = g + (big ? 14 : 6);
      const h = big ? 13 : 3.2;
      const w = h * aspect;
      sprite.position.set(site.x, base, -site.y);
      sprite.scale.set(w, h, 1);
      sprite.renderOrder = big ? 6 : 5;
      sprite.userData = { layer: 'construction', id: site.id };
      const pole = new THREE.Mesh(poleGeo, poleMat);
      const pr = big ? 0.35 : 0.12;
      pole.position.set(site.x, g, -site.y);
      pole.scale.set(pr, base - g, pr);
      pole.castShadow = big;
      let ring: THREE.Mesh | null = null;
      if (big) {
        const col = styleFor(site).band;
        ring = new THREE.Mesh(new THREE.RingGeometry(9, 11, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(site.x, g + 0.6, -site.y);
        ring.renderOrder = 4;
      }
      const btn = document.createElement('button');
      btn.className = `cons-btn ${big ? 'big' : 'small'}`;
      btn.type = 'button';
      btn.setAttribute('aria-label', `${site.label}: ${site.name}, ${site.address}. Open details and sources.`);
      btn.title = `${site.label}: ${site.name}`;
      btn.dataset.cons = site.id;
      btn.addEventListener('click', () => this.onOpen?.(site, btn));
      overlay.appendChild(btn);
      this.group.add(sprite, pole);
      if (ring) this.group.add(ring);
      this.signs.push({ site, sprite, pole, ring, h, w, top: base + h, base, big, btn });
    }
    this.apply();
  }

  alignRoofs(top: Top) {
    this.cache.invalidate();
    for (const sign of this.signs) {
      const { site, big, pole, sprite } = sign;
      const g = pole.position.y;
      // Clear the highest roof within ~12 m of the anchor once detailed roofs exist.
      let roof = g;
      for (const [dx, dy] of [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8], [12, 12], [-12, 12], [12, -12], [-12, -12]])
        roof = Math.max(roof, top(site.x + dx, site.y + dy));
      sign.base = big ? Math.max(g + 14, roof + 8) : Math.max(g + 6, roof + 4);
      sign.top = sign.base + sign.h;
      sprite.position.y = sign.base;
      pole.scale.y = sign.base - g;
    }
  }

  private tierOn(s: ConstructionSite) {
    if (s.tier === 'sign') return this.show.construction;
    if (s.tier === 'planning') return s.defaultOn ? this.show.construction : this.show.planning;
    return this.show.permits;
  }

  apply() {
    this.cache.invalidate();
    for (const s of this.signs) {
      const on = this.tierOn(s.site);
      s.sprite.visible = s.pole.visible = on;
      if (s.ring) s.ring.visible = on;
      s.btn.hidden = !on;
    }
  }

  get pickables() { return this.signs.filter((s) => s.sprite.visible && s.sprite.material.opacity > 0).map((s) => s.sprite); }
  byId(id: string) { return this.signs.find((s) => s.site.id === id) || null; }
  count(tier: ConstructionSite['tier'] | 'default') {
    return this.signs.filter((s) => (tier === 'default' ? s.site.defaultOn : s.site.tier === tier && !(tier === 'planning' && s.site.defaultOn))).length;
  }

  /** Per frame: keep signs readable (screen-size clamp) and move the focusable buttons over them. */
  update(camera: THREE.PerspectiveCamera, W: number, H: number, visible: boolean, close = false) {
    if (this.cache.unchanged(camera, `${W}:${H}:${visible}:${close}`)) return;
    this.group.visible = visible;
    const tanHalf = Math.tan(((camera.fov * Math.PI) / 180) / 2);
    for (const s of this.signs) {
      if (!s.sprite.visible || !visible) { if (s.btn.style.display !== 'none') s.btn.style.display = 'none'; continue; }
      const d = camera.position.distanceTo(s.sprite.position);
      // fraction of screen height the sign would fill at its world size; clamp to a readable range
      const frac = s.h / (2 * d * tanHalf);
      // Keep major construction signs readable in every mode, at a smaller size when viewed from far down the street.
      const distant = close && s.big && d > 55;
      const minF = s.big ? (distant ? 0.045 : 0.085) : 0.03, maxF = s.big ? (distant ? 0.06 : 0.26) : 0.07;
      const k = frac < minF ? minF / frac : frac > maxF ? maxF / frac : 1;
      // small permit markers fade out far away so the overview is not cluttered
      const hide = close ? !s.big && d > 55 : !s.big && d > 2600;
      s.pole.visible = !hide;
      s.sprite.scale.set(s.w * k, s.h * k, 1);
      s.pole.scale.y = Math.max(0.1, s.base - s.pole.position.y);
      if (hide) { if (s.btn.style.display !== 'none') s.btn.style.display = 'none'; s.sprite.material.opacity = 0; continue; }
      s.sprite.material.opacity = 1;
      // button over the sign face
      this.v.set(s.sprite.position.x, s.sprite.position.y + (s.h * k) / 2, s.sprite.position.z).project(camera);
      if (this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) { if (s.btn.style.display !== 'none') s.btn.style.display = 'none'; continue; }
      const px = (this.v.x * 0.5 + 0.5) * W, py = (-this.v.y * 0.5 + 0.5) * H;
      const hPx = Math.max(16, (frac * k) * H), wPx = hPx * (s.w / s.h);
      if (s.btn.style.display) s.btn.style.display = '';
      const transform = `translate(${(px - wPx / 2).toFixed(0)}px, ${(py - hPx / 2).toFixed(0)}px)`;
      if (s.btn.style.transform !== transform) s.btn.style.transform = transform;
      const width = `${wPx.toFixed(0)}px`;
      if (s.btn.style.width !== width) s.btn.style.width = width;
      const height = `${hPx.toFixed(0)}px`;
      if (s.btn.style.height !== height) s.btn.style.height = height;
    }
  }
}

/** Card for the inspector panel: plain English first, then status, caveat, date and sources. */
export function constructionCard(s: ConstructionSite, data: ConstructionData) {
  const st = styleFor(s);
  const src = (x: ConstructionSite['source']) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.name)}</a>${x.date ? ` · ${esc(x.date)}` : ''}${x.record ? `<br><span class="fine">Record <span class="id-chip">${esc(x.record)}</span> <button class="linkbtn" data-copy="${esc(x.record)}" aria-label="Copy record number ${esc(x.record)}">copy</button>${x.recordType ? ` · ${esc(x.recordType)}` : ''}${x.recordStatus ? ` · status “${esc(x.recordStatus)}”` : ''}${x.recordCreated ? ` · filed ${esc(x.recordCreated)}` : ''}</span>` : ''}</li>`;
  const accela = [s.source, ...s.more].some((x) => /accela/.test(x.url));
  return `<div class="insp-kind">Construction sign · ${esc(s.tier === 'permit' ? 'routine permit' : s.tier === 'planning' ? 'planning' : 'site')}</div>
    <h2 class="insp-title">${esc(s.name)}</h2>
    <p class="fine" style="margin-top:0">${esc(s.address)}${s.near ? ` · ${esc(s.near)}` : ''}</p>
    <p><span class="cons-status" style="background:${st.band};color:${st.bandText}">${esc(s.label)}</span></p>
    ${s.headline ? `<p><b>${esc(s.headline)}</b></p>` : ''}
    <p>${esc(s.description || 'Details not found in public data')}</p>
    ${s.notes ? `<p class="src-note"><b>Caveat:</b> ${esc(s.notes)}</p>` : ''}
    <p class="src-note">${esc(data.caveat)}</p>
    <dl class="kv"><dt>Status</dt><dd>${esc(s.label)} (research status “${esc(s.status)}”)</dd>
      <dt>Checked</dt><dd>${esc(s.checked)}</dd>
      ${s.source.record ? `<dt>Record</dt><dd><span class="id-chip">${esc(s.source.record)}</span></dd>` : ''}
      ${s.parcel ? `<dt>Town parcel</dt><dd>${esc(s.parcel)}</dd>` : ''}
      <dt>Located by</dt><dd>${esc(s.locatedBy || 'Details not found in public data')}</dd>
      <dt>Confidence</dt><dd>${esc(s.confidence || 'not stated')} (of the status, not the survey position)</dd></dl>
    <h3>Sources</h3>
    <ul class="cons-sources">${src(s.source)}${s.more.map(src).join('')}</ul>
    ${accela ? '<p class="fine">Town permit links can ask for a browser check. If one fails, open the <a href="https://aca-prod.accela.com/BROOKLINE/Cap/CapHome.aspx?module=Building&amp;TabName=Building" target="_blank" rel="noopener noreferrer">Town Building search</a> and paste the record number.</p>' : ''}
    <p class="fine">No applicant, contractor or unit details are shown. Snapshot ${esc(data.snapshot)}; see data/construction/SOURCES.md.</p>`;
}
