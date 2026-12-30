import type { Mesh } from 'three';

const EDGE = 1e-4;

// Index the actual draped triangles once. Lane paint, crossings and bridges
// sit at different heights, and terrain alone misses the slope across a road.
export function riderSurface(ribbons: Mesh[], terrain: (x: number, y: number) => number) {
  const cell = (x: number) => Math.floor(x / 16);
  const layers = ribbons.map(mesh => {
    const all = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
    // corner i of the triangles, whether or not they share their points
    const p = index ? { count: index.count, getX: (i: number) => all.getX(index.getX(i)), getY: (i: number) => all.getY(index.getX(i)), getZ: (i: number) => all.getZ(index.getX(i)) } : all;
    const grid = new Map<number, number[]>();
    for (let i = 0; i < p.count; i += 3) {
      const a = p.getX(i), b = p.getX(i + 1), c = p.getX(i + 2);
      const d = p.getZ(i), e = p.getZ(i + 1), f = p.getZ(i + 2);
      if ((b - a) * (f - d) === (c - a) * (e - d)) continue;
      for (let u = cell(Math.min(a, b, c)); u <= cell(Math.max(a, b, c)); u++) {
        for (let v = cell(Math.min(d, e, f)); v <= cell(Math.max(d, e, f)); v++) {
          const key = u * 100000 + v;
          let faces = grid.get(key);
          if (!faces) grid.set(key, faces = []);
          faces.push(i);
        }
      }
    }
    return { mesh, p, grid };
  });
  return (x: number, y: number, minLift = 0) => {
    const z = -y, key = cell(x) * 100000 + cell(z);
    // Keep wheel height continuous through unpaved gaps between track ribbons.
    let top = terrain(x, y) + minLift;
    for (const { mesh, p, grid } of layers) {
      if (!mesh.visible) continue;
      const faces = grid.get(key);
      if (!faces) continue;
      for (const i of faces) {
        const a = p.getX(i), b = p.getZ(i);
        const dx = p.getX(i + 1) - a, dz = p.getZ(i + 1) - b;
        const ex = p.getX(i + 2) - a, ez = p.getZ(i + 2) - b;
        const det = dx * ez - ex * dz;
        const u = ((x - a) * ez - (z - b) * ex) / det;
        const v = ((z - b) * dx - (x - a) * dz) / det;
        // Rounding can put a point on a shared edge just outside both faces: allow for it, or the ground drops away there.
        if (u >= -EDGE && v >= -EDGE && u + v <= 1 + EDGE)
          top = Math.max(top, p.getY(i) * (1 - u - v) + p.getY(i + 1) * u + p.getY(i + 2) * v);
      }
    }
    return top;
  };
}
