// Adapted from Jetpack City (c) 2026 dannomayernotabot, MIT. See public/THIRD-PARTY-LICENSES.txt.
import * as THREE from 'three';
import { BIKE } from './bicycle';
import { world } from './materials';

// The rider is in every picture, and often the darkest thing in it: at night between two lamps, or before a low sun. A film crew would
// not let that happen either. They put a soft light beside the camera, and let the sun draw a bright line along the edge of a jacket.
const least = { value: 1 }, tint = { value: new THREE.Color(1, 1, 1) }, edge = { value: 0 }, below = { value: 0 }, tail = { value: new THREE.Vector4(0, -1e4, 0, 0) }, rear_ = { value: new THREE.Vector3() };
/** At least so much light by day and by night, how much of the sun the edge catches and how much of the lamps the sides, how strong the rear light is, and what comes up from snow by day and by night. */
export const look = { day: 0.9, night: 0.26, edge: 0.4, tail: 0.3, snow: 1.6, moon: 0.3 };
export const READABLE = { uLeast: least, uTint: tint, uEdge: edge, uBelow: below, uTail: tail, uRear: rear_ };
const grey = (c: THREE.Color) => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;

/** Sets all of it for the time of day. The colour is half that of the sky, or the light would look like a lamp of its own. body: where the rider is, rear: how much of the bicycle with its rear light is there. */
export function readable(body: THREE.Matrix4, rear: number, flood = 0, lamp = BIKE.tail) {
  least.value = THREE.MathUtils.lerp(look.day, look.night, world.night.value); edge.value = look.edge;
  below.value = world.snow.value ? THREE.MathUtils.lerp(look.snow, look.moon, world.night.value) : 0;
  least.value += 1.35 * flood; below.value += 1.6 * flood;
  at.set(0, lamp[0], lamp[1]).applyMatrix4(body); tail.value.set(at.x, at.y, at.z, look.tail * world.night.value * rear); rear_.value.set(0, 0, 1).transformDirection(body);
  const low = world.low.value; tint.value.copy(low).multiplyScalar(1 / Math.max(grey(low), 1e-3)).lerp(WHITE, 0.5);
}
const WHITE = new THREE.Color(1, 1, 1), at = new THREE.Vector3();

/** For the last part of patch(): goes in where all light that comes from the surroundings has been added up. */
export const lights = (s: string) => s
  .replace('#include <common>', '#include <common>\nuniform float uLeast, uEdge, uBelow; uniform vec3 uTint, uRear; uniform vec4 uTail;')
  .replace('#include <lights_fragment_maps>', /* glsl */ `#include <lights_fragment_maps>
#if defined( RE_IndirectDiffuse )
  {

    vec3 litTurn = inverseTransformDirection(geometryNormal, viewMatrix);
    vec3 litAt = cameraPosition - (vec4(vViewPosition, 0.) * viewMatrix).xyz;
    // It shines backwards: on the wheel and the mudguard, not on the jacket in front of it.
    if (uTail.w > 0.) { vec3 to = uTail.xyz - litAt; float d2 = dot(to, to); irradiance += vec3(1., .035, .012) * uTail.w * (.25 + .75 * max(dot(litTurn, to) / sqrt(d2 + 1e-5), 0.)) * (1. - smoothstep(.3, 1.2, sqrt(d2))) * smoothstep(.05, .17, -dot(to, uRear)) / (d2 + .02); }
    irradiance += uTint * uBelow * max(.35 - litTurn.y, 0.) * .74;
    // Only what is missing: in the sun or under a lamp nothing changes.
    float got = grey(irradiance + reflectedLight.directDiffuse * PI / max(diffuseColor.rgb, vec3(.03))), lack = max(1. - got / max(uLeast, .001), 0.);
    irradiance += uTint * uLeast * lack * (.4 + .75 * max(dot(geometryNormal, vec3(-.5, .6, .62)), 0.));
    #if NUM_DIR_LIGHTS > 0

      float graze = 1. - abs(dot(geometryNormal, geometryViewDir));
      float rim = smoothstep(.45, 1., graze), backlight = max(dot(-geometryViewDir, directionalLights[0].direction), 0.);
      irradiance += directionalLights[0].color * rim * rim * backlight * backlight * uEdge;
    #endif
  }
#endif`);
