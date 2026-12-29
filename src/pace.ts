// Steps the drawing quality down when the graphics chip cannot keep up.
//
// Frame rate alone hides the problem: a browser can queue a second or more of
// unfinished frames before it freezes to catch up. A fence shows how long the
// chip really takes to finish each frame.

const LATE = 60; // ms from asking for a frame to the chip finishing it: over three screen refreshes
const SLOW = 34; // ms between frames: under 30 a second
const PATIENCE = 16; // late frames in a row before anything changes
const SETTLE = 2500; // ms to leave alone after a change, while shaders and textures load

export class Pace {
  private gl: WebGL2RenderingContext;
  private fence: { sync: WebGLSync; at: number } | null = null;
  private late = 0;
  private quietUntil = 0;
  private last = 0;
  /** `slower` lowers the quality one step and returns false when there is nothing left to lower. */
  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext, private slower: () => boolean) { this.gl = gl as WebGL2RenderingContext; }

  /** Call when the view changes suddenly, so one-off loading is not mistaken for a slow chip. */
  settle(now = performance.now()) { this.late = 0; this.quietUntil = now + SETTLE; }

  /** Call once after each frame is drawn. */
  frame(now: number) {
    const gap = now - this.last;
    this.last = now;
    if (gap > 1000 && document.hidden) { this.settle(now); return; }
    let took = 0;
    if (this.fence) {
      const done = this.gl.getSyncParameter(this.fence.sync, this.gl.SYNC_STATUS) === this.gl.SIGNALED;
      took = now - this.fence.at;
      if (done || took > 4000) { this.gl.deleteSync(this.fence.sync); this.fence = null; }
    }
    if (!this.fence) {
      const sync = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) this.fence = { sync, at: now };
    }
    if (now < this.quietUntil) return;
    // Recover slowly, so a chip that alternates between bursts and freezes still counts as late.
    this.late = took > LATE || gap > SLOW ? this.late + 1 : Math.max(0, this.late - .2);
    if (this.late < PATIENCE) return;
    if (this.slower()) this.settle(now); else this.quietUntil = Infinity;
  }
}
