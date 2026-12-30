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

export function setupTouch() {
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
  byId('panel-tour').addEventListener('click', e => { if ((e.target as Element).closest('li') && (street || body.classList.contains('touch'))) layers(false); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') layers(false); });

  // Pushing the stick past its rim is a phone's Shift key. The bike has its own Sprint button.
  const directions = ['KeyW', 'KeyS', 'KeyA', 'KeyD'];
  const resets = [trackPointer(stick, () => street, e => {
    const r = stick.getBoundingClientRect();
    const x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    const scale = Math.min(1, r.width * 0.29 / Math.hypot(x, y));
    knob.style.transform = `translate(${x * scale}px, ${y * scale}px)`;
    if (body.dataset.travel !== 'bike') touchKeys[Math.hypot(x, y) > r.width * 0.5 ? 'add' : 'delete']('ShiftLeft');
    // Per-axis dead zone keeps small lateral drift from steering.
    [-y, y, -x, x].forEach((v, i) => {
      if (v * scale > r.width * 0.085) touchKeys.add(directions[i]);
      else touchKeys.delete(directions[i]);
    });
  }, () => {
    knob.style.transform = '';
    directions.forEach(code => touchKeys.delete(code));
    if (body.dataset.travel !== 'bike') touchKeys.delete('ShiftLeft');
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
    (byId('search-input') as HTMLInputElement).placeholder = visible ? 'Search' : desktopPlaceholder;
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
  return {
    sync(mode: string, active: boolean) {
      reset();
      layers(false);
      body.dataset.travel = mode;
      const entering = active && !street;
      street = active;
      releaseZoom();
      if (entering && body.classList.contains('touch')) showHint();
      for (const button of document.querySelectorAll<HTMLElement>('#travel button'))
        button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
  };
}
