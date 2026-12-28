// Keep hardware and virtual presses independent, even when both hold W.
export const touchKeys = new Set<string>();
export class MovementKeys extends Set<string> {
  override has(code: string) { return super.has(code) || touchKeys.has(code); }
}

// Each surface owns at most one pointer. Other fingers can operate other surfaces.
export function trackPointer(el: HTMLElement, enabled: () => boolean,
  move: (event: PointerEvent, dx: number, dy: number) => void, end: () => void) {
  let last: PointerEvent | undefined;
  function reset() {
    if (last) end();
    last = undefined;
  }
  el.addEventListener('pointerdown', e => {
    if (last || !enabled()) return;
    el.setPointerCapture(e.pointerId);
    last = e;
    move(e, 0, 0);
  });
  el.addEventListener('pointermove', e => {
    if (last?.pointerId !== e.pointerId) return;
    if (!enabled()) return reset();
    move(e, e.clientX - last.clientX, e.clientY - last.clientY);
    last = e;
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    el.addEventListener(name, e => { if (last?.pointerId === e.pointerId) reset(); });
  window.addEventListener('blur', reset);
  window.addEventListener('pagehide', reset);
  document.addEventListener('visibilitychange', reset);
  return reset;
}
