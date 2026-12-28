import * as THREE from 'three';
import type { CoarseBuildings } from './data';

const palette: Record<string, string> = {
  BLDG: '#e6cfad', OUTBLDG: '#b9b6aa', FOUNDATION: '#bba995',
  'OVHD-WALKWAY': '#9baeba', CONSTRUCT: '#cf957b', MOBILE: '#adbdba',
};

export function buildBlocks({ types, data }: CoarseBuildings) {
  const colors = types.map(type => new THREE.Color(palette[type] ?? '#ded8ce'));
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial(), data.length / 8);
  mesh.name = 'coarse-buildings';
  mesh.castShadow = mesh.receiveShadow = true;
  const box = new THREE.Object3D();
  for (let i = 0; i < data.length; i += 8) {
    const h = data[i + 6];
    box.position.set(data[i], data[i + 5] + h / 2, -data[i + 1]);
    box.rotation.y = data[i + 4];
    box.scale.set(data[i + 2], h, data[i + 3]);
    box.updateMatrix();
    mesh.setMatrixAt(i / 8, box.matrix);
    mesh.setColorAt(i / 8, colors[data[i + 7]]);
  }
  return mesh;
}

export function buildRoadSketch(lines: number[][], ground: (x: number, y: number) => number) {
  const vertices: number[] = [];
  for (const line of lines) {
    for (let i = 3; i < line.length; i += 2) {
      const x = line[i - 2], y = line[i - 1], dx = line[i] - x, dy = line[i + 1] - y;
      const length = Math.hypot(dx, dy), steps = Math.ceil(length / 8);
      const a = -dy * line[0] / (2 * length), b = dx * line[0] / (2 * length);
      const point = (j: number, side: number) => {
        const u = x + dx * j / steps + side * a, v = y + dy * j / steps + side * b;
        vertices.push(u, ground(u, v) + .35, -v);
      };
      for (let j = 0; j < steps; j++) {
        point(j, -1); point(j + 1, -1); point(j, 1);
        point(j, 1); point(j + 1, -1); point(j + 1, 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#86837c' }));
  mesh.name = 'coarse-roads';
  return mesh;
}
