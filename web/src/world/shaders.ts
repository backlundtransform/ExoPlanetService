// GLSL shared by the globe, the landscape and the sky.

/** Hash, value noise and fractal noise in 3D, plus colours shared by every shader. */
export const COMMON = /* glsl */ `
precision highp float;
uniform int uStyle; // 0 natural, 1 temperature map, 2 poster

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
/** About -1 to 1. */
float fbm(vec3 p, int octaves) {
  float sum = 0.0, a = 0.5;
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    sum += a * (noise(p) * 2.0 - 1.0);
    p = TURN * p * 2.03;
    a *= 0.5;
  }
  return sum;
}
float ridged(vec3 p, int octaves) {
  float sum = 0.0, a = 0.5;
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    sum += a * n * n;
    p = TURN * p * 2.03;
    a *= 0.5;
  }
  return sum;
}
/** Distance to the nearest crack between random cells (0 in the crack). */
float cracks(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d1 = 9.0, d2 = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z);
    vec3 r = g + hash33(i + g) - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
/** Glow of hot rock or gas, next to daylight; nothing below about 900 K. */
vec3 glow(float kelvin) {
  float x = smoothstep(900.0, 3300.0, kelvin);
  vec3 c = mix(vec3(1.0, 0.07, 0.01), vec3(1.0, 0.36, 0.06), smoothstep(0.05, 0.45, x));
  c = mix(c, vec3(1.0, 0.8, 0.5), smoothstep(0.55, 1.0, x));
  return c * x * 2.2;
}
vec3 heatMap(float kelvin) {
  vec3 c = mix(vec3(0.02, 0.01, 0.12), vec3(0.06, 0.16, 0.62), smoothstep(40.0, 180.0, kelvin));
  c = mix(c, vec3(0.5, 0.82, 0.95), smoothstep(180.0, 268.0, kelvin));
  c = mix(c, vec3(0.08, 0.5, 0.18), smoothstep(268.0, 285.0, kelvin));
  c = mix(c, vec3(0.95, 0.75, 0.1), smoothstep(300.0, 373.0, kelvin));
  c = mix(c, vec3(0.8, 0.08, 0.02), smoothstep(373.0, 900.0, kelvin));
  return mix(c, vec3(1.0, 0.85, 0.75), smoothstep(900.0, 2600.0, kelvin));
}
/** Poster: few flat tones and strong colour. */
vec3 stylise(vec3 c) {
  if (uStyle != 2) return c;
  float l = max(dot(c, vec3(0.3, 0.55, 0.15)), 1e-4);
  float steps = pow(l, 0.45) * 6.0;
  float flatTone = pow((floor(steps) + smoothstep(0.42, 0.58, fract(steps))) / 6.0, 2.2);
  return max(mix(vec3(l), c, 1.35), 0.0) / l * (flatTone + 0.004);
}
`

/** Large-scale temperature; the same formula as temperatureAt() in physics.ts. */
export const TEMPERATURE = /* glsl */ `
uniform bool uLocked;
uniform float uTempMean, uTempMin, uTempMax, uTempPower, uTempWrap, uGradient;
float temperature(float cosStar, float sinLat) {
  if (uLocked) {
    float x = max(0.0, mix(cosStar, cosStar * 0.5 + 0.5, uTempWrap));
    return uTempMin + (uTempMax - uTempMin) * pow(x, uTempPower);
  }
  return uTempMean + uGradient * (1.0 / 3.0 - sinLat * sinLat);
}
`

const OUTPUT = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`

// ---------- Globe ----------
// Everything is in the planet's own frame: +Y is the north pole and, when the planet is locked,
// +X is the point that always faces the star.

export const GLOBE_VERTEX = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const SOLID_FRAGMENT = COMMON + TEMPERATURE + /* glsl */ `
varying vec3 vPos;
uniform vec3 uSun, uCamera, uSeed, uDark, uMid, uLight, uSky, uStar;
uniform float uWater, uClouds, uPressure, uCraters, uRelief, uTime;
uniform bool uLife;

/** Bowl and bright rim; x = height, y = fresh ejecta. */
vec2 craterField(vec3 p, float density) {
  vec3 i = floor(p), f = fract(p);
  vec2 sum = vec2(0.0);
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z);
    vec3 h = hash33(i + g + 7.0);
    if (h.x > density) continue;
    float size = 0.16 + 0.34 * h.y * h.y;
    float d = length(g + 0.25 + 0.5 * hash33(i + g) - f) / size;
    float bowl = smoothstep(1.0, 0.2, d) * -0.9 + exp(-pow((d - 1.0) * 5.0, 2.0)) * 0.6;
    sum += vec2(bowl * size, smoothstep(1.9, 0.9, d) * step(0.82, h.z));
  }
  return sum;
}

void main() {
  vec3 p = normalize(vPos);
  vec3 view = normalize(uCamera - p);
  float cosSun = dot(p, uSun);
  float t = temperature(p.x, p.y);

  if (uStyle == 1) {
    float shade = 0.55 + 0.45 * max(dot(p, view), 0.0);
    float line = 1.0 - smoothstep(0.0, 0.06, abs(fract(t / 50.0) - 0.5) - 0.44);
    gl_FragColor = vec4(heatMap(t) * shade * (0.75 + 0.25 * line), 1.0);
    ${OUTPUT}
    return;
  }

  // --- Terrain ---
  vec3 q = p * 1.7 + uSeed;
  vec3 warp = vec3(fbm(q + 11.0, 3), fbm(q + 23.0, 3), fbm(q + 37.0, 3));
  float continents = fbm(q + warp * 0.6, 7);
  float mountains = ridged(p * 5.0 + uSeed + warp, 6) - 0.35;
  float h = continents + mountains * 0.22 * uRelief;
  vec2 crater = vec2(0.0);
  if (uCraters > 0.01) {
    crater = craterField(p * 3.5 + uSeed, 0.5) + craterField(p * 8.0 + uSeed, 0.6) * 0.5 + craterField(p * 19.0 + uSeed, 0.6) * 0.22;
    h += crater.x * uCraters * 1.1;
  }
  float sea = uWater <= 0.01 ? -9.0 : mix(-0.42, 0.36, uWater);
  if (uWater > 0.97) sea = 2.0;
  float above = h - sea;
  float local = t - max(above, 0.0) * (uWater > 0.01 ? 45.0 : 20.0) * min(uPressure * 4.0, 1.0);

  // --- Ground ---
  float mottle = fbm(p * 9.0 + uSeed * 2.0, 5);
  vec3 ground = mix(uDark, uMid, smoothstep(-0.45, 0.25, h + mottle * 0.5));
  ground = mix(ground, uLight, smoothstep(0.1, 0.75, h + mottle * 0.6));
  ground = mix(ground, uLight * 1.25, clamp(crater.y, 0.0, 1.0) * uCraters * 0.55);
  if (uLife) {
    float moist = smoothstep(-0.25, 0.25, fbm(q * 2.0 + 51.0, 4) + 0.22 - 0.9 * abs(abs(p.y) - 0.42) * step(abs(p.y), 0.42) * 0.9);
    ground = mix(ground, vec3(0.035, 0.1, 0.022), moist * smoothstep(262.0, 276.0, local) * 0.9);
  }
  float frost = smoothstep(uWater > 0.01 ? 268.0 : 191.0, uWater > 0.01 ? 256.0 : 183.0, local + mottle * 10.0);
  if (uPressure < 0.0005 && uWater < 0.01) frost = 0.0;
  ground = mix(ground, vec3(0.78, 0.82, 0.86), frost);

  // --- Sea: open water, or ice where it is cold ---
  float bump = above;
  float wet = smoothstep(0.006, -0.006, above);
  float open = 0.0;
  if (wet > 0.0) {
    vec3 water = mix(vec3(0.012, 0.07, 0.12), vec3(0.004, 0.016, 0.05), smoothstep(0.0, -0.3, above));
    float floes = cracks(p * 14.0 + warp * 2.0 + uSeed);
    vec3 ice = mix(vec3(0.24, 0.36, 0.46), vec3(0.7, 0.78, 0.84), smoothstep(0.0, 0.14, floes));
    ice *= 0.86 + 0.22 * mottle;
    open = smoothstep(264.0, 271.0, t + mottle * 7.0) * wet;
    ground = mix(ground, mix(ice, water, smoothstep(264.0, 271.0, t + mottle * 7.0)), wet);
    bump = mix(bump, mix(smoothstep(0.0, 0.1, floes) * 0.02, 0.0, open), wet);
  }

  // --- Lava: molten where the rock melts, glowing cracks around it ---
  vec3 emit = vec3(0.0);
  float melt = smoothstep(1150.0, 1500.0, t + mottle * 220.0 - h * 160.0);
  float hot = smoothstep(900.0, 1300.0, t + mottle * 150.0);
  if (hot > 0.0) {
    float seam = cracks(p * 11.0 + warp * 2.5 + uSeed + uTime * 0.004);
    float fine = cracks(p * 27.0 - uSeed + warp);
    float crack = smoothstep(0.16, 0.0, seam) + 0.5 * smoothstep(0.14, 0.0, fine);
    float pulse = 0.75 + 0.35 * fbm(p * 6.0 + uTime * 0.05, 3);
    float bright = max(crack * hot, melt * (0.05 + 0.55 * smoothstep(-0.15, 0.5, mottle + continents * 0.5)));
    emit = glow(clamp(t, 1450.0, 2300.0)) * bright * pulse;
    ground = mix(ground, vec3(0.02, 0.014, 0.012), hot * 0.93);
  }

  // --- Light ---
  // The terrain's slope, from how its height changes between neighbouring pixels.
  vec3 dx = dFdx(p), dy = dFdy(p);
  vec3 r1 = cross(dy, p), r2 = cross(p, dx);
  float det = dot(dx, r1);
  vec3 slope = sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2);
  vec3 n = normalize(abs(det) * p - slope * 0.085 * (0.7 + uRelief));
  float soft = 0.03 + 0.16 * min(uPressure, 1.0);
  float day = smoothstep(-soft, 0.35, cosSun) * 0.25 + 0.95 * max(mix(cosSun, dot(n, uSun), smoothstep(-0.02, 0.1, cosSun)), 0.0);
  vec3 dusk = mix(vec3(1.0), vec3(1.0, 0.52, 0.28), smoothstep(0.35, 0.0, cosSun) * min(uPressure * 2.0, 1.0));
  vec3 light = mix(vec3(1.0), uStar, 0.6) * dusk * 1.75;
  vec3 col = ground * light * day + ground * 0.006;
  vec3 halfway = normalize(view + uSun);
  col += light * open * (pow(max(dot(p, halfway), 0.0), 220.0) * 0.9 + pow(max(dot(p, halfway), 0.0), 40.0) * 0.03) * smoothstep(0.0, 0.1, cosSun);

  // --- Clouds ---
  float cloud = 0.0;
  if (uClouds > 0.01) {
    vec3 c = p * vec3(2.3, 4.2, 2.3) + uSeed * 1.3;
    float drift = uTime * 0.006;
    c.xz = mat2(cos(drift), -sin(drift), sin(drift), cos(drift)) * c.xz;
    vec3 swirl = vec3(fbm(c * 0.9, 3), 0.0, fbm(c * 0.9 + 9.0, 3)) * 1.5;
    float cover = fbm(c + swirl, 6);
    // On a locked world with a sea, air rises under the star and builds one large, lasting cloud.
    float deck = uLocked && uWater > 0.05 ? smoothstep(0.72, 1.0, p.x) * 0.38 : 0.0;
    cloud = smoothstep(0.42 - uClouds * 0.62, 0.75 - uClouds * 0.5, cover + deck) * min(0.35 + uClouds, 0.96);
    vec3 cloudColor = vec3(0.9, 0.92, 0.95);
    if (uPressure > 10.0) {
      cloud = 0.97;
      float streak = fbm(vec3(p.x * 1.5, p.y * 5.0 + abs(p.y) * 2.0, p.z * 1.5) + swirl * 0.35 + uSeed, 5);
      cloudColor = mix(vec3(0.5, 0.31, 0.13), vec3(0.88, 0.72, 0.44), smoothstep(-0.35, 0.35, streak));
    }
    float lit = smoothstep(-soft, 0.9, cosSun) * 1.05;
    col = mix(col, cloudColor * light * lit * (0.8 + 0.4 * cover), cloud);
  }
  col += emit * (1.0 - cloud * 0.9);

  // --- Air: haze that thickens towards the limb ---
  float air = 1.0 - exp(-uPressure * 1.6);
  float limb = pow(1.0 - max(dot(p, view), 0.0), 3.0);
  col = mix(col, uSky * light * 0.55 * smoothstep(-soft * 1.5, 0.5, cosSun), air * (0.07 + 0.75 * limb));

  gl_FragColor = vec4(stylise(col), 1.0);
  ${OUTPUT}
}
`

export const GAS_FRAGMENT = COMMON + TEMPERATURE + /* glsl */ `
varying vec3 vPos;
uniform vec3 uSun, uCamera, uSeed, uDark, uMid, uLight, uSky, uStar;
uniform float uBands, uContrast, uStorms, uTime;
uniform vec2 uRing; // inner and outer radius, 0 without rings

void main() {
  vec3 p = normalize(vPos);
  vec3 view = normalize(uCamera - p);
  float cosSun = dot(p, uSun);

  // Winds blow the hottest spot of a locked giant east of the point under the star.
  float shift = uLocked ? 0.38 : 0.0;
  vec3 warm = vec3(cos(shift) * p.x - sin(shift) * p.z, p.y, 0.0);
  float t = temperature(warm.x, p.y);
  if (uStyle == 1) {
    float shade = 0.55 + 0.45 * max(dot(p, view), 0.0);
    gl_FragColor = vec4(heatMap(t) * shade, 1.0);
    ${OUTPUT}
    return;
  }

  // Each latitude drifts at its own speed.
  float jet = sin(p.y * uBands * 6.0 + uSeed.x);
  float turn = uTime * 0.006 * jet;
  vec3 q = vec3(p.x * cos(turn) - p.z * sin(turn), p.y, p.x * sin(turn) + p.z * cos(turn));

  // Oval storms bend the bands around them.
  float storm = 0.0, lat = p.y;
  for (int i = 0; i < 5; i++) {
    if (uStorms < 0.5) break;
    vec3 h = hash33(vec3(float(i) * 3.1, uSeed.x, uSeed.y));
    float size = i == 0 ? 0.2 : 0.05 + 0.05 * h.z;
    float y = i == 0 ? -0.36 : h.x * 1.3 - 0.65;
    float a = h.y * 6.283;
    vec3 c = vec3(cos(a) * sqrt(1.0 - y * y), y, sin(a) * sqrt(1.0 - y * y));
    vec3 d = q - c;
    float r = length(vec3(d.x, d.y * 1.9, d.z)) / size;
    float w = smoothstep(1.25, 0.3, r);
    storm = max(storm, w * (i == 0 ? 1.0 : 0.55));
    lat += d.y * smoothstep(2.2, 0.6, r) * 0.7;
  }

  vec3 stretched = vec3(q.x * 2.2, q.y * 9.0, q.z * 2.2) + uSeed;
  float curl = fbm(stretched, 5);
  float eddy = fbm(vec3(q.x * 6.0, q.y * 22.0, q.z * 6.0) + curl * 2.2 + uSeed, 5);
  float y = lat * uBands + curl * 0.3 + eddy * 0.1;
  float band = fbm(vec3(uSeed.x + 3.0, y * 1.9, uSeed.y), 4) * 1.7 + 0.35 * sin(y * 6.283 + uSeed.z);
  band = mix(band, eddy, 0.18) * uContrast;
  band += (eddy * 0.35 + curl * 0.15) * uContrast;

  vec3 col = mix(uMid, uLight, smoothstep(0.0, 0.62, band));
  col = mix(col, uDark, smoothstep(0.0, -0.75, band));
  col = mix(col, uMid * vec3(0.86, 0.94, 1.02), smoothstep(0.72, 1.0, abs(p.y)) * 0.6);
  vec3 stormColor = mix(uDark, uMid, 0.5) * vec3(1.3, 0.85, 0.7);
  col = mix(col, mix(stormColor, uLight, smoothstep(0.1, 0.4, eddy)), storm * 0.85 * min(1.0, 0.35 + uContrast));

  float mu = max(dot(p, view), 0.0);
  float day = smoothstep(-0.1, 0.95, cosSun) * 1.05;
  if (uRing.y > 0.0) {
    // Shadow of the rings on the planet.
    float s = -p.y / uSun.y;
    float r = length(p + uSun * s);
    if (s > 0.0 && r > uRing.x && r < uRing.y) day *= 0.45;
  }
  vec3 light = mix(vec3(1.0), uStar, 0.6) * 1.55;
  vec3 lit = col * light * day * (0.5 + 0.5 * pow(mu, 0.45)) + col * 0.004;
  float limb = pow(1.0 - mu, 3.5);
  lit = mix(lit, uSky * light * 0.5 * day, limb * 0.55);
  lit += glow(t - 350.0) * (0.3 + 0.55 * smoothstep(0.35, -0.5, band)) * (0.45 + 0.55 * mu);

  gl_FragColor = vec4(stylise(lit), 1.0);
  ${OUTPUT}
}
`

/** The glowing edge of the air, drawn on a slightly larger sphere seen from the inside. */
export const HALO_FRAGMENT = COMMON + /* glsl */ `
varying vec3 vPos;
uniform vec3 uSun, uCamera, uSky;
uniform float uHeight, uStrength;
void main() {
  vec3 p = normalize(vPos) * uHeight;
  vec3 ray = normalize(p - uCamera);
  float closest = length(uCamera - ray * dot(uCamera, ray));
  float edge = smoothstep(uHeight, 1.0, closest);
  float day = smoothstep(-0.35, 0.5, dot(normalize(uCamera - ray * dot(uCamera, ray)), uSun));
  gl_FragColor = vec4(uSky * edge * edge * day * uStrength, 1.0);
  ${OUTPUT}
}
`

export const RING_VERTEX = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
export const RING_FRAGMENT = COMMON + /* glsl */ `
varying vec3 vPos;
uniform vec3 uSun, uSeed, uColor;
uniform vec2 uRing;
void main() {
  float r = length(vPos.xy);
  float x = (r - uRing.x) / (uRing.y - uRing.x);
  float density = 0.55 + 0.9 * fbm(vec3(x * 14.0, uSeed.x, 1.0), 5);
  density *= smoothstep(0.0, 0.06, x) * smoothstep(1.0, 0.93, x);
  density *= 1.0 - 0.9 * smoothstep(0.03, 0.01, abs(x - 0.66));
  // The ring lies in the planet's equator: local x, y here are x, -z of the planet.
  vec3 p = vec3(vPos.x, 0.0, -vPos.y);
  float along = dot(p, uSun);
  float shadow = along < 0.0 ? smoothstep(0.97, 1.03, length(p - uSun * along)) : 1.0;
  vec3 c = uColor * (0.75 + 0.5 * noise(vec3(x * 40.0, uSeed.y, 2.0))) * (0.05 + 0.95 * shadow);
  gl_FragColor = vec4(stylise(c), clamp(density, 0.0, 0.92));
  ${OUTPUT}
}
`

/** Boiling surface, darker limb, and spots on cool stars. */
export const STAR_FRAGMENT = COMMON + /* glsl */ `
varying vec3 vPos;
uniform vec3 uColor, uCamera;
uniform float uTime, uSpots;
void main() {
  vec3 p = normalize(vPos);
  float mu = max(dot(p, normalize(uCamera - p)), 0.0);
  float cells = fbm(p * 14.0 + uTime * 0.05, 5);
  float spots = smoothstep(0.24, 0.4, fbm(p * 3.0 + 5.0 + uTime * 0.004, 4)) * uSpots;
  vec3 deep = uColor * uColor;
  vec3 c = mix(deep, uColor, 0.55 + 0.55 * cells + 0.3 * mu) * (0.55 + 0.75 * pow(mu, 0.6));
  c *= 1.0 - 0.75 * spots;
  gl_FragColor = vec4(stylise(c * 2.0), 1.0);
  ${OUTPUT}
}
`

// ---------- On the surface ----------
// Metres, +Y up, +X east, -Z north.

/** Light that reaches the ground, and the colour of the sky in a direction. */
const SKY_COMMON = /* glsl */ `
uniform vec3 uSun, uSky, uStar;
uniform float uPressure, uDust, uClouds, uSunRadius, uTime;
float airAmount() { return 1.0 - exp(-uPressure * 3.0); }
float skyBrightness() { return max(airAmount(), uDust * 0.8) * smoothstep(-0.2, 0.22, uSun.y); }
/** Starlight after crossing the air: redder the lower the star stands. */
vec3 sunlight() {
  float path = min(uPressure, 2.0) / (max(uSun.y, 0.0) + 0.06);
  vec3 tau = uDust > 0.5 ? vec3(0.1) : vec3(0.035, 0.09, 0.2);
  return mix(vec3(1.0), uStar, 0.75) * exp(-tau * min(path, 12.0)) * smoothstep(-0.05 - uSunRadius, 0.03 + uSunRadius * 0.5, uSun.y);
}
vec3 skyColor(vec3 d) {
  float up = max(d.y, 0.0);
  vec3 zenith = uSky * mix(0.5, 1.0, uDust);
  vec3 horizon = mix(uSky, mix(vec3(1.0), uStar, 0.5), uDust > 0.5 || uPressure > 10.0 ? 0.12 : 0.45);
  vec3 c = mix(horizon, zenith, pow(up, 0.45)) * skyBrightness();
  float toSun = max(dot(d, uSun), 0.0);
  float low = smoothstep(0.4, 0.0, abs(uSun.y)) * airAmount();
  vec3 duskColor = uDust > 0.5 ? vec3(0.45, 0.6, 0.85) : vec3(1.0, 0.36, 0.12);
  c += duskColor * mix(vec3(1.0), uStar, 0.4) * low * exp(-up * 6.0) * (0.12 + 0.75 * pow(toSun, 5.0)) * smoothstep(-0.25, 0.0, uSun.y);
  c += sunlight() * airAmount() * (0.25 * pow(toSun, 60.0) + 0.1 * pow(toSun, 8.0)) * (uPressure > 10.0 ? 0.5 : 1.0);
  return c;
}
`

export const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
export const SKY_FRAGMENT = COMMON + SKY_COMMON + /* glsl */ `
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  float dark = clamp(1.0 - skyBrightness() * 1.4, 0.0, 1.0) * (uPressure > 10.0 ? 0.0 : 1.0);

  // Stars, and a faint Milky Way.
  vec3 cell = floor(d * 210.0);
  vec3 h = hash33(cell);
  float point = smoothstep(0.42, 0.0, length(fract(d * 210.0) - 0.5)) * step(0.992, h.x);
  float twinkle = 1.0 - 0.35 * airAmount() * sin(uTime * 4.0 + h.y * 60.0);
  vec3 stars = mix(vec3(1.0, 0.75, 0.55), vec3(0.7, 0.82, 1.0), h.z) * point * (0.3 + 1.6 * h.y * h.y) * twinkle;
  float way = exp(-pow(dot(d, normalize(vec3(0.5, 0.45, -0.74))) * 4.0, 2.0));
  stars += vec3(0.07, 0.065, 0.085) * way * (0.45 + 0.9 * fbm(d * 7.0, 5));
  c += stars * dark;

  // The star itself, at its true size in this sky.
  float angle = acos(clamp(dot(d, uSun), -1.0, 1.0));
  float radius = max(uSunRadius, 0.0022);
  float disc = smoothstep(radius * 1.04, radius * 0.97, angle);
  float mu = sqrt(max(1.0 - pow(angle / radius, 2.0), 0.0));
  float veil = uPressure > 10.0 ? 0.0 : 1.0;
  vec3 low = mix(vec3(1.0), vec3(1.0, 0.55, 0.3), airAmount() * smoothstep(0.3, 0.0, uSun.y));
  vec3 face = uStar * low * (0.6 + 0.7 * mu) * (1.0 + 0.16 * fbm(d * 3.0 / radius, 4));
  c = mix(c, face * 2.6, disc * veil);
  float outside = max(angle - radius, 0.0);
  c += uStar * low * (0.5 * exp(-outside * 34.0) + 0.12 * exp(-outside * 7.0)) * (1.0 - disc) * veil * step(-0.1, uSun.y);

  // Clouds on a flat layer overhead.
  if (uClouds > 0.01 && d.y > 0.0) {
    vec2 q = d.xz / (d.y + 0.09);
    vec3 s = vec3(q * 0.75 + uTime * 0.004, 2.0);
    float n = fbm(s + 1.1 * fbm(s * 0.8 + 4.0, 3), 6);
    float cover = smoothstep(0.38 - uClouds * 0.6, 0.8 - uClouds * 0.5, n) * smoothstep(0.0, 0.16, d.y);
    vec3 cloudLight = (sunlight() * 0.85 + uSky * 0.35 * skyBrightness()) * (0.95 - 0.5 * smoothstep(-0.1, 0.55, n));
    if (uPressure > 10.0) cloudLight = uSky * skyBrightness() * (0.75 + 0.45 * n);
    c = mix(c, cloudLight, cover * 0.92);
  }
  if (uStyle == 1) c = vec3(dot(c, vec3(0.33))) * 0.25;
  gl_FragColor = vec4(stylise(c), 1.0);
  ${OUTPUT}
}
`

export const GROUND_VERTEX = /* glsl */ `
varying vec3 vWorld, vNormal;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  #ifdef USE_INSTANCING
    w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(instanceMatrix) * normal);
  #else
    vNormal = normal;
  #endif
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

/** uSea: 0 none, 1 water, 2 ice, 3 lava, 4 cloud tops. uLevel tells whether this mesh is that flat surface. */
export const GROUND_FRAGMENT = COMMON + SKY_COMMON + /* glsl */ `
varying vec3 vWorld, vNormal;
uniform vec3 uDark, uMid, uLight, uSeed;
uniform float uTemp, uRelief, uGravity;
uniform int uSea;
uniform bool uLevel, uLife, uWet;

/** Waves too small to see at this distance are left out, or they would flicker. */
vec3 waveNormal(vec2 x, float dist) {
  vec3 n = vec3(0.0, 1.0, 0.0);
  // Waves grow and roll more slowly where gravity is weak.
  float speed = sqrt(uGravity);
  for (int i = 0; i < 7; i++) {
    float f = 0.05 * pow(1.75, float(i)) * uGravity;
    float a = float(i) * 2.4 + 0.6;
    vec2 k = vec2(cos(a), sin(a));
    float phase = dot(x, k) * f * 6.28 + uTime * speed * 1.6 * sqrt(f * 6.0) + 2.0 * noise(vec3(x * f, float(i)));
    n.xz -= k * cos(phase) * 0.075 * exp(-dist * f * 0.012);
  }
  n.xz += (vec2(noise(vec3(x * 2.2, uTime)), noise(vec3(x * 2.2 + 50.0, uTime))) - 0.5) * 0.14 * exp(-dist * 0.03);
  return normalize(n);
}

void main() {
  vec3 toEye = cameraPosition - vWorld;
  float dist = length(toEye);
  vec3 view = toEye / dist;
  vec3 n = normalize(vNormal);
  vec3 p = vWorld;
  float near = smoothstep(140.0, 8.0, dist);
  vec3 emit = vec3(0.0);
  vec3 col;
  float gloss = 0.0;

  float broad = fbm(p * 0.006 + uSeed, 4);
  float mid = fbm(p * 0.06 + uSeed, 5);

  if (uLevel && uSea == 1) {
    n = waveNormal(p.xz, dist);
    gloss = 1.0;
    col = vec3(0.005, 0.03, 0.045);
  } else if (uLevel && uSea == 2) {
    float c1 = cracks(vec3(p.xz * 0.045 + mid * 0.5, 3.0) + uSeed);
    float c2 = cracks(vec3(p.xz * 0.3 + mid, 8.0) + uSeed);
    vec3 blue = vec3(0.16, 0.36, 0.48);
    col = mix(blue, vec3(0.72, 0.8, 0.86), smoothstep(0.0, 0.09, c1));
    col = mix(col, blue * 1.5, smoothstep(0.05, 0.0, c2) * 0.5 * near);
    col = mix(col, vec3(0.88, 0.91, 0.94), smoothstep(-0.05, 0.35, broad + mid * 0.7));
    gloss = 0.16 * smoothstep(0.2, -0.2, mid);
  } else if (uLevel && uSea == 3) {
    vec3 q = vec3(p.xz * 0.035, uTime * 0.012);
    float flow = fbm(q + fbm(q * 2.0, 3), 5);
    float seam = cracks(vec3(p.xz * 0.07 + flow * 1.6, uTime * 0.02));
    float heat = smoothstep(0.17, 0.0, seam) + smoothstep(0.05, 0.5, flow) * 0.8 + 0.08;
    col = vec3(0.025, 0.017, 0.015);
    emit = glow(max(uTemp, 1350.0) - 380.0 * (1.0 - min(heat, 1.0))) * heat * 1.25;
  } else if (uSea == 4) {
    float puff = fbm(p * 0.011 + vec3(uTime * 0.02, 0.0, 0.0) + uSeed, 6);
    col = mix(uMid, uLight, smoothstep(-0.3, 0.45, puff + p.y * 0.005));
    col = mix(col, uDark, smoothstep(0.0, -0.5, puff + p.y * 0.004) * 0.7);
    emit = glow(uTemp + 250.0) * smoothstep(0.05, -0.45, puff + p.y * 0.005);
  } else {
    // Rock: layers on steep slopes, loose material on flat ground.
    float grain = fbm(p * 1.9, 5) * near;
    float slope = 1.0 - n.y;
    vec3 loose = mix(uMid, uLight, smoothstep(-0.3, 0.5, broad + mid * 0.6));
    float layers = fbm(vec3(p.x * 0.01, p.y * 0.16 + mid, p.z * 0.01) + uSeed, 4);
    vec3 cliff = mix(uDark, uMid, smoothstep(-0.4, 0.5, layers + grain * 0.5));
    col = mix(loose, cliff, smoothstep(0.1, 0.42, slope + mid * 0.16));
    col *= 1.0 + grain * 0.55;
    if (uLife) col = mix(col, vec3(0.05, 0.105, 0.022) * (1.0 + grain), smoothstep(0.34, 0.1, slope) * smoothstep(2.0, 9.0, p.y + mid * 8.0) * 0.9);
    if (uSea == 1) {
      float shore = smoothstep(3.2, 0.4, p.y + mid * 1.2);
      col = mix(col, mix(uMid, uLight, 0.6) * 0.6, shore * 0.8);
    }
    if (uSea == 3) {
      float seam = cracks(p * 0.09 + mid);
      col *= 0.3;
      emit = glow(1850.0) * 1.6 * smoothstep(0.07, 0.0, seam) * smoothstep(14.0, 0.0, p.y + mid * 6.0) * 0.9;
    }
    // Snow where it is cold enough, except on cliffs. Dry worlds only get carbon dioxide frost.
    float snow = uWet ? smoothstep(271.0, 262.0, uTemp - p.y * 0.0065) : uDust * smoothstep(196.0, 184.0, uTemp);
    col = mix(col, vec3(0.84, 0.88, 0.93), snow * smoothstep(0.5, 0.22, slope + mid * 0.25) * smoothstep(-0.5, -0.1, mid + broad + (uWet ? 0.25 : -0.1)));
    // Small bumps close to the eye.
    vec3 dx = dFdx(p), dy = dFdy(p);
    vec3 r1 = cross(dy, n), r2 = cross(n, dx);
    float det = dot(dx, r1);
    vec3 g = sign(det) * (dFdx(grain) * r1 + dFdy(grain) * r2);
    n = normalize(abs(det) * n - g * 0.16 * near);
  }

  if (uStyle == 1) {
    float shade = 0.5 + 0.5 * n.y;
    float line = 1.0 - smoothstep(0.0, 0.05, abs(fract(p.y / 10.0) - 0.5) - 0.45);
    gl_FragColor = vec4(heatMap(uTemp - max(p.y, 0.0) * 0.0065) * shade * (0.7 + 0.3 * line), 1.0);
    ${OUTPUT}
    return;
  }

  vec3 sun = sunlight();
  vec3 sky = skyColor(vec3(0.0, 1.0, 0.0));
  float overcast = uPressure > 10.0 ? 0.92 : smoothstep(0.6, 1.0, uClouds) * 0.6;
  vec3 ambient = sky * (0.55 + 0.45 * n.y) * 0.75 + uSky * skyBrightness() * overcast * 0.8;
  // Starlight, and the eye getting used to the dark.
  ambient += vec3(0.05, 0.062, 0.09) * (1.0 - skyBrightness() * 0.9) * (0.5 + 0.5 * n.y);
  vec3 lit = col * (sun * max(dot(n, uSun), 0.0) * 2.3 * (1.0 - overcast) + ambient);
  if (uSea == 4) lit = col * (sun * (0.35 + 0.65 * max(dot(n, uSun), 0.0)) * 1.3 + ambient);
  if (gloss > 0.0) {
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
    vec3 r = reflect(-view, n);
    r.y = abs(r.y);
    float spread = mix(700.0, 90.0, smoothstep(0.0, 0.15, uSunRadius));
    vec3 mirror = skyColor(r) + sun * pow(max(dot(r, uSun), 0.0), spread) * 5.0;
    lit = mix(lit, mirror, fresnel * gloss);
  }
  lit += emit;

  // Haze: clear air in a vacuum, a wall of orange under 90 bar.
  float range = uSea == 4 ? 5200.0 : uPressure > 10.0 ? 1900.0 : mix(1e6, 9000.0, clamp(sqrt(uPressure) + uDust * 0.35, 0.0, 1.0));
  float haze = 1.0 - exp(-pow(dist / range, 1.3));
  vec3 away = normalize(vec3(-view.x, max(-view.y, 0.0) + 0.02, -view.z));
  lit = mix(lit, skyColor(away), haze);
  gl_FragColor = vec4(stylise(lit), 1.0);
  ${OUTPUT}
}
`

/** A neighbouring planet in the sky, lit from the star's real direction. */
export const MOON_VERTEX = /* glsl */ `
varying vec3 vNormal;
void main() {
  vNormal = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`
export const MOON_FRAGMENT = COMMON + SKY_COMMON + /* glsl */ `
varying vec3 vNormal;
uniform vec3 uToStar, uColor, uSeed;
uniform float uBanded;
void main() {
  vec3 n = normalize(vNormal);
  float pattern = mix(fbm(n * 3.0 + uSeed, 4), fbm(vec3(0.0, n.y * 5.0, 0.0) + uSeed, 3), uBanded);
  vec3 c = uColor * (1.0 + 0.8 * pattern) * smoothstep(-0.03, 0.5, dot(n, uToStar)) * mix(vec3(1.0), uStar, 0.6) * 1.8;
  // Daylight drowns the dark side: the sky is in front of it.
  c = c * (1.0 - 0.45 * skyBrightness()) + skyColor(normalize(vec3(0.0, 0.4, -0.9)));
  gl_FragColor = vec4(stylise(c), 1.0);
  ${OUTPUT}
}
`
