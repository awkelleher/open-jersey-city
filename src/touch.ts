import type { World } from './data';
import { touchKeys, trackPointer } from './input';

const byId = (id: string) => document.getElementById(id)!;

/**
 * iOS zooms the page when a small form field takes focus and can leave it zoomed, with the controls
 * off screen. Briefly capping the viewport scale returns it to 1; pinch zoom is available again after.
 */
function releaseZoom() {
  const meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
  if (!meta || (window.visualViewport?.scale ?? 1) <= 1.01 || meta.dataset.free) return;
  const free = meta.dataset.free = meta.content;
  meta.content = free + ', maximum-scale=1.0';
  setTimeout(() => { meta.content = free; delete meta.dataset.free; }, 350);
}

function preventDoubleTapZoom() {
  let lastTap: Touch | undefined, lastTime = 0, multi = false;
  document.addEventListener('touchstart', e => {
    multi = e.touches.length > 1;
    if (multi) lastTap = undefined;
  }, { passive: true, capture: true });
  document.addEventListener('touchend', e => {
    const target = e.target as Element;
    if (multi || e.touches.length || e.changedTouches.length !== 1 || target.closest('input, textarea, select')) {
      lastTap = undefined;
      return;
    }
    const tap = e.changedTouches[0];
    if (lastTap && e.timeStamp - lastTime <= 350 &&
        Math.hypot(tap.clientX - lastTap.clientX, tap.clientY - lastTap.clientY) <= 40 && e.cancelable) {
      e.preventDefault();
      // A cancelled touchend suppresses the native click. Preserve button activation.
      target.closest<HTMLElement>('button, a, summary, label')?.click();
    }
    lastTap = tap;
    lastTime = e.timeStamp;
  }, { passive: false, capture: true });
  for (const id of ['scene', 'touch-controls', 'topbar']) {
    byId(id).addEventListener('dblclick', e => e.preventDefault());
    // Safari only: a pinch that starts on the map or a control belongs to the map, not the page
    byId(id).addEventListener('gesturestart', e => e.preventDefault());
  }
  document.addEventListener('focusout', () => setTimeout(releaseZoom, 60));
}

export function setupTouch(world: World, focus: () => [number, number, number]) {
  preventDoubleTapZoom();
  const body = document.body, toggle = byId('layers-toggle');
  const stick = byId('stick'), knob = byId('knob'), hint = byId('look-hint');
  const media = matchMedia('(pointer: coarse), (max-width: 820px)');
  let detected = new URLSearchParams(location.search).get('touch') === '1';
  const sidebar = byId('sidebar'), railButtons = document.querySelectorAll<HTMLElement>('#rail button');
  let street = false, timer = 0;
  function layers(open: boolean) {
    if (open) reset();
    body.classList.toggle('layers-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    for (const b of railButtons) b.setAttribute('aria-expanded', String(open && b.dataset.panel === sidebar.dataset.show));
  }
  // Desktop atlas: each rail button opens one panel beside the rail; the same button closes it.
  for (const b of railButtons) b.onclick = () => {
    const same = body.classList.contains('layers-open') && sidebar.dataset.show === b.dataset.panel;
    sidebar.dataset.show = b.dataset.panel;
    layers(!same);
  };
  toggle.onclick = () => layers(!body.classList.contains('layers-open'));
  document.addEventListener('pointerdown', e => {
    // the desktop atlas drawer stays open while you orbit; everywhere else the view comes first
    if (!street && !body.classList.contains('touch')) return;
    if (!(e.target as Element).closest('#sidebar, #layers-toggle, #rail')) layers(false);
  });
  byId('tour-list').addEventListener('click', () => { if (body.classList.contains('touch')) layers(false); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') layers(false); });

  const directions = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  const resets = [trackPointer(stick, () => street, e => {
    const r = stick.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const scale = Math.min(1, r.width * 0.29 / Math.hypot(x, y));
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    // Per-axis dead zone keeps small lateral drift from steering.
    [-y, y, -x, x].forEach((v, i) => {
      if (v * scale > r.width * 0.085) touchKeys.add(directions[i]);
      else touchKeys.delete(directions[i]);
    });
  }, () => {
    knob.style.transform = '';
    directions.forEach(code => touchKeys.delete(code));
  })];
  for (const button of document.querySelectorAll<HTMLElement>('#lift button[data-key]')) {
    const key = button.dataset.key!;
    resets.push(trackPointer(button, () => body.dataset.travel === button.dataset.action,
      () => touchKeys.add(key), () => touchKeys.delete(key)));
  }
  function reset() { resets.forEach(fn => fn()); }
  function showHint() {
    clearTimeout(timer);
    hint.classList.toggle('shown', street);
    timer = window.setTimeout(() => hint.classList.remove('shown'), 4200);
  }
  byId('scene').addEventListener('pointermove', e => {
    if (e.buttons) hint.classList.remove('shown');
  });
  const desktopPlaceholder = (byId('search-input') as HTMLInputElement).placeholder;
  function layout() {
    const visible = detected || media.matches;
    body.classList.toggle('touch', visible);
    (byId('search-input') as HTMLInputElement).placeholder = visible ? 'Search Brookline' : desktopPlaceholder;
    if (visible && street) showHint();
    layers(false);
    reset();
  }
  media.addEventListener('change', layout);
  window.addEventListener('pointerdown', e => {
    if (!detected && e.pointerType === 'touch') {
      detected = true;
      if (!media.matches) layout();
    }
  }, true);
  layout();
  const map = localMap(world);
  let next = 0;
  return {
    sync(mode: string, active: boolean) {
      reset();
      layers(false);
      body.dataset.travel = mode;
      const entering = active && !street;
      street = active;
      releaseZoom();
      if (entering && body.classList.contains('touch')) showHint();
      next = 0;
      for (const button of document.querySelectorAll<HTMLElement>('#travel button'))
        button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    },
    draw(now: number) {
      if (!street || now < next || !body.classList.contains('touch')) return;
      next = now + 80;
      map(...focus());
    }
  };
}

// Cache a neighbourhood at two pixels per metre. Only rebuild after moving
// beyond its margin. The small viewport pans over it and north stays up.
function localMap(world: World) {
  const canvas = byId('mini') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const tile = document.createElement('canvas');
  let cx = Infinity, cy = Infinity;
  function rebuild(x: number, y: number) {
    cx = x; cy = y;
    tile.width = tile.height = 640;
    const g = tile.getContext('2d')!;
    g.fillStyle = '#242124';
    g.fillRect(0, 0, 640, 640);
    g.setTransform(2, 0, 0, -2, 320 - x * 2, 320 + y * 2);
    function path(c: number[]) {
      g.beginPath();
      for (let i = 0; i < c.length; i += 2) g.lineTo(c[i], c[i + 1]);
    }
    g.fillStyle = '#4d484c';
    for (const b of world.buildings) {
      const c = b.rings[0];
      if (Math.abs(c[0]-x) > 300 || Math.abs(c[1]-y) > 300) continue;
      path(c);
      g.fill();
    }
    g.lineCap = g.lineJoin = 'round';
    for (const r of world.roads) {
      if (r.kind !== 'road' && r.kind !== 'pedestrian') continue;
      const c = r.c;
      for (let i = 2; i < c.length; i += 2) {
        if (Math.min(c[i-2], c[i]) > x+160 || Math.max(c[i-2], c[i]) < x-160 ||
            Math.min(c[i-1], c[i+1]) > y+160 || Math.max(c[i-1], c[i+1]) < y-160) continue;
        path(c);
        g.lineWidth = Math.max(3, r.w);
        g.strokeStyle = '#b9bdb4';
        g.stroke();
        break;
      }
    }
  }
  const arrow = new Path2D('M0 -18 L13 13 L0 7 L-13 13 Z');
  return (x: number, y: number, heading: number) => {
    if (Math.abs(x-cx) > 90 || Math.abs(y-cy) > 90) rebuild(x, y);
    ctx.drawImage(tile, 2*(x-cx)+192, 216-2*(y-cy), 256, 208, 0, 0, 256, 208);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('N', 20, 32);
    ctx.save();
    ctx.translate(128, 104);
    ctx.rotate(heading * Math.PI / 180);
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#a8442a';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fill(arrow);
    ctx.restore();
  };
}
