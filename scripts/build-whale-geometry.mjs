import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public/data');
fs.mkdirSync(outDir, { recursive: true });

// Deterministic PRNG (Mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20270101);

function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Smooth piecewise Catmull-Rom interpolation for anatomical profile
function sampleCurve(pts, t) {
  if (t <= pts[0][0]) return pts[0][1];
  if (t >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
  let i = 0;
  while (i < pts.length - 2 && t > pts[i + 1][0]) i++;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[i + 1];
  const p3 = pts[Math.min(pts.length - 1, i + 2)];
  const u = (t - p1[0]) / Math.max(1e-6, p2[0] - p1[0]);
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * u +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)
  );
}

// Humpback whale anatomical profiles along spineT in [0, 1] (0 = snout tip, 1 = fluke tail notch)
// Coordinate convention: +Z = forward (snout), +Y = dorsal (up), +X = starboard (right)
const BODY_LEN = 11.4;

const halfWidthProfile = [
  [0.0, 0.015],
  [0.03, 0.36],
  [0.08, 0.72],
  [0.16, 1.05],
  [0.26, 1.24],
  [0.36, 1.26],
  [0.48, 1.12],
  [0.60, 0.88],
  [0.72, 0.56],
  [0.84, 0.31],
  [0.93, 0.16],
  [0.98, 0.11],
  [1.0, 0.04],
];

const dorsalHeightProfile = [
  [0.0, 0.02],
  [0.03, 0.24],
  [0.09, 0.44],
  [0.18, 0.66],
  [0.28, 0.86],
  [0.38, 0.96],
  [0.50, 0.90],
  [0.60, 0.78],
  [0.65, 0.98], // characteristic low hooked humpback dorsal ridge
  [0.68, 1.02],
  [0.72, 0.70],
  [0.82, 0.42],
  [0.92, 0.23],
  [0.98, 0.12],
  [1.0, 0.04],
];

const ventralDepthProfile = [
  [0.0, 0.02],
  [0.03, 0.22],
  [0.08, 0.58],
  [0.16, 0.96], // iconic pleated throat/belly bulge
  [0.28, 1.14],
  [0.40, 1.02],
  [0.52, 0.78],
  [0.64, 0.56],
  [0.76, 0.36],
  [0.88, 0.20],
  [0.96, 0.11],
  [1.0, 0.04],
];

const spineCenterYProfile = [
  [0.0, 0.08],
  [0.15, 0.03],
  [0.35, -0.04],
  [0.60, 0.02],
  [0.82, 0.08],
  [1.0, 0.0],
];

// Mesh accumulators
const positions = [];
const spineTs = [];
const partMasks = []; // 0=body, 1=left flipper, 2=right flipper, 3=fluke, 4=ventral pleats
const pleatDepths = [];
const indices = [];

function addVertex(x, y, z, spineT, partMask, pleat = 0) {
  const idx = positions.length / 3;
  positions.push(x, y, z);
  spineTs.push(clamp(spineT, 0, 1));
  partMasks.push(partMask);
  pleatDepths.push(pleat);
  return idx;
}

// 1. Main body loft (rings along Z)
const segU = 56;
const segV = 36;
const bodyBase = 0;

for (let i = 0; i <= segU; i++) {
  const t = i / segU;
  const z = (0.5 - t) * BODY_LEN; // t=0 -> +5.7 (snout), t=1 -> -5.7 (tail)
  const w = Math.max(0.012, sampleCurve(halfWidthProfile, t));
  const hd = Math.max(0.012, sampleCurve(dorsalHeightProfile, t));
  const hv = Math.max(0.012, sampleCurve(ventralDepthProfile, t));
  const cy = sampleCurve(spineCenterYProfile, t);

  // Dorsal ridge factor near hump
  const dorsalMask = smoothstep(0.60, 0.67, t) * (1 - smoothstep(0.69, 0.75, t));
  // Subtle snout flattening and rostrum tubercles
  const snoutFlat = 1 - smoothstep(0.0, 0.14, t);
  // Throat/ventral pleat region (classic humpback longitudinal grooves)
  const pleatRegion = smoothstep(0.05, 0.13, t) * (1 - smoothstep(0.42, 0.54, t));
  // Peduncle vertical keel narrowing toward tail
  const peduncleSharp = smoothstep(0.72, 0.94, t);

  for (let j = 0; j <= segV; j++) {
    const theta = (j / segV) * Math.PI * 2; // 0 = dorsal top, PI/2 = right, PI = belly, 3PI/2 = left
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    let rx = sinT * w;
    let ry = cosT >= 0 ? cosT * hd : cosT * hv;

    // Flatten dorsal rostrum slightly on head
    if (cosT > 0 && snoutFlat > 0) {
      ry *= lerp(1.0, 0.72 + 0.28 * Math.pow(Math.abs(cosT), 0.7), snoutFlat);
    }

    // Subtly pinch dorsal fin ridge
    if (cosT > 0.75 && dorsalMask > 0) {
      const fin = Math.pow((cosT - 0.75) / 0.25, 2.2) * dorsalMask;
      ry += fin * 0.34;
      rx *= 1 - fin * 0.65;
    }

    // Subtly sharpen peduncle upper/lower ridge
    if (peduncleSharp > 0) {
      const keel = Math.pow(Math.abs(cosT), 2.5) * peduncleSharp;
      rx *= 1 - keel * 0.42;
      ry *= 1 + keel * 0.26;
    }

    // Longitudinal ventral pleats (14 grooves on belly)
    let pleatVal = 0;
    if (cosT < -0.18 && pleatRegion > 0) {
      const bellyWeight = smoothstep(-0.18, -0.58, cosT) * pleatRegion;
      const groove = Math.cos(sinT * Math.PI * 7.5);
      pleatVal = (groove * 0.5 + 0.5) * bellyWeight;
      ry += groove * 0.038 * bellyWeight;
    }

    // Tubercles along snout midline and jaw edges (signature humpback silhouette)
    if (t > 0.025 && t < 0.16 && cosT > 0.35) {
      const knob = Math.pow(Math.sin(t * 78.0) * 0.5 + 0.5, 4.0);
      const edge = Math.exp(-Math.pow(Math.abs(sinT) - 0.55, 2) / 0.08);
      ry += knob * edge * 0.055;
    }

    const mask = pleatVal > 0.22 ? 4 : 0;
    addVertex(rx, cy + ry, z, t, mask, pleatVal);
  }
}

const ringStride = segV + 1;
for (let i = 0; i < segU; i++) {
  for (let j = 0; j < segV; j++) {
    const a = bodyBase + i * ringStride + j;
    const b = bodyBase + (i + 1) * ringStride + j;
    const c = bodyBase + (i + 1) * ringStride + j + 1;
    const d = bodyBase + i * ringStride + j + 1;
    indices.push(a, b, d);
    indices.push(b, c, d);
  }
}

// 2. Iconic long wing-like pectoral flippers (nearly 1/3 body length!) with scalloped leading tubercles
function buildFlipper(side) {
  const baseIdx = positions.length / 3;
  const fU = 22; // root to tip
  const fV = 16; // airfoil loop
  const flipLen = 4.35;

  const rootX = side * 1.02;
  const rootY = -0.34;
  const rootZ = 2.15; // spineT ~ 0.31

  for (let i = 0; i <= fU; i++) {
    const s = i / fU;
    // Sweep gracefully outward, slightly backward, and gently downward-then-upward like gliding wings
    const spanX = side * (s * flipLen * 0.92 + Math.pow(s, 1.8) * 0.3);
    const sweepZ = -Math.pow(s, 1.25) * 2.15 - Math.sin(s * Math.PI) * 0.22;
    const arcY = -Math.sin(s * Math.PI * 0.72) * 0.58 + Math.pow(s, 2.2) * 0.32;

    // Chord width (widens near 0.35 then tapers into graceful tip)
    const chord =
      lerp(0.86, 0.08, Math.pow(s, 1.35)) *
      (0.82 + 0.34 * Math.sin(clamp(s * 1.4, 0, 1) * Math.PI));
    const thick = lerp(0.16, 0.018, Math.pow(s, 0.9));

    // Scalloped humpback tubercles along the leading edge
    const tubercle =
      s > 0.08 && s < 0.92 ? Math.pow(Math.sin(s * Math.PI * 9.5) * 0.5 + 0.5, 2.4) * 0.14 : 0;

    // SpineT maps from attachment point backward slightly along flipper sweep
    const st = clamp(0.28 + s * 0.14, 0, 1);

    for (let j = 0; j <= fV; j++) {
      const a = (j / fV) * Math.PI * 2;
      const ca = Math.cos(a); // +1 leading edge, -1 trailing edge
      const sa = Math.sin(a); // upper / lower airfoil thickness

      let localZ = ca * chord * 0.52;
      if (ca > 0.2) localZ += tubercle * Math.pow(ca, 2.2);
      // Taper trailing edge sharper
      const thickMod = ca < 0 ? 1 + ca * 0.65 : 1 - ca * 0.22;
      const localY = sa * thick * thickMod;

      // Slight graceful twist along span (angle of attack)
      const twist = lerp(-0.18, 0.24, s);
      const ry = localY * Math.cos(twist) - localZ * Math.sin(twist);
      const rz = localY * Math.sin(twist) + localZ * Math.cos(twist);

      const x = rootX + spanX;
      const y = rootY + arcY + ry;
      const z = rootZ + sweepZ + rz;

      addVertex(x, y, z, st, side < 0 ? 1 : 2, ca > 0.6 ? 0.5 : 0);
    }
  }

  const stride = fV + 1;
  for (let i = 0; i < fU; i++) {
    for (let j = 0; j < fV; j++) {
      const a = baseIdx + i * stride + j;
      const b = baseIdx + (i + 1) * stride + j;
      const c = baseIdx + (i + 1) * stride + j + 1;
      const d = baseIdx + i * stride + j + 1;
      if (side > 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(b, d, c);
      }
    }
  }
}

buildFlipper(-1);
buildFlipper(1);

// 3. Broad butterfly tail flukes with signature central notch and scalloped trailing edge
function buildFlukeHalf(side) {
  const baseIdx = positions.length / 3;
  const tU = 18;
  const tV = 14;
  const halfSpan = 2.65;
  const rootZ = -BODY_LEN * 0.5 + 0.35;

  for (let i = 0; i <= tU; i++) {
    const s = i / tU; // 0 = center notch line, 1 = wingtip
    const x = side * (0.04 + s * halfSpan);

    // Leading edge sweeps strongly back and curves into wingtip
    const leadingZ = rootZ + 0.55 - Math.pow(s, 1.35) * 1.65;
    // Trailing edge has classic deep V notch at center (s=0), broad belly in mid-span, concave sweep out
    const notchInset = Math.exp(-s * 5.2) * 0.32;
    const scallop = Math.sin(s * Math.PI * 6.0) * 0.045 * smoothstep(0.15, 0.4, s) * (1 - s);
    const chord =
      lerp(1.18, 0.10, Math.pow(s, 1.45)) * (1.0 - notchInset) * (0.94 + 0.18 * Math.sin(s * Math.PI));
    const trailingZ = leadingZ - chord + scallop;

    const thick = lerp(0.11, 0.015, Math.pow(s, 0.85));
    const dihedralY = Math.sin(s * Math.PI * 0.85) * 0.16 - Math.pow(s, 2.4) * 0.08;
    const st = clamp(0.92 + s * 0.08, 0, 1);

    for (let j = 0; j <= tV; j++) {
      const a = (j / tV) * Math.PI * 2;
      const ca = Math.cos(a); // +1 leading edge, -1 trailing edge
      const sa = Math.sin(a);
      const uChord = ca * 0.5 + 0.5;
      const z = lerp(trailingZ, leadingZ, uChord);
      const thickMod = ca < 0 ? 1 + ca * 0.72 : 1 - ca * 0.18;
      const y = dihedralY + sa * thick * thickMod;

      addVertex(x, y, z, st, 3, ca < -0.5 ? 0.4 : 0);
    }
  }

  const stride = tV + 1;
  for (let i = 0; i < tU; i++) {
    for (let j = 0; j < tV; j++) {
      const a = baseIdx + i * stride + j;
      const b = baseIdx + (i + 1) * stride + j;
      const c = baseIdx + (i + 1) * stride + j + 1;
      const d = baseIdx + i * stride + j + 1;
      if (side > 0) {
        indices.push(a, d, b);
        indices.push(b, d, c);
      } else {
        indices.push(a, b, d);
        indices.push(b, c, d);
      }
    }
  }
}

buildFlukeHalf(-1);
buildFlukeHalf(1);

// Compute smooth vertex normals
const vertCount = positions.length / 3;
const normals = new Float32Array(vertCount * 3);
for (let i = 0; i < indices.length; i += 3) {
  const ia = indices[i] * 3;
  const ib = indices[i + 1] * 3;
  const ic = indices[i + 2] * 3;
  const ax = positions[ib] - positions[ia];
  const ay = positions[ib + 1] - positions[ia + 1];
  const az = positions[ib + 2] - positions[ia + 2];
  const bx = positions[ic] - positions[ia];
  const by = positions[ic + 1] - positions[ia + 1];
  const bz = positions[ic + 2] - positions[ia + 2];
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const nz = ax * by - ay * bx;
  normals[ia] += nx;
  normals[ia + 1] += ny;
  normals[ia + 2] += nz;
  normals[ib] += nx;
  normals[ib + 1] += ny;
  normals[ib + 2] += nz;
  normals[ic] += nx;
  normals[ic + 1] += ny;
  normals[ic + 2] += nz;
}
for (let i = 0; i < vertCount; i++) {
  const o = i * 3;
  const len = Math.hypot(normals[o], normals[o + 1], normals[o + 2]) || 1;
  normals[o] /= len;
  normals[o + 1] /= len;
  normals[o + 2] /= len;
}

// Compute triangle areas & curvature-biased weights for surface particle sampling
const triCount = indices.length / 3;
const triCdf = new Float64Array(triCount);
let totalWeight = 0;
for (let t = 0; t < triCount; t++) {
  const ia = indices[t * 3];
  const ib = indices[t * 3 + 1];
  const ic = indices[t * 3 + 2];
  const ax = positions[ib * 3] - positions[ia * 3];
  const ay = positions[ib * 3 + 1] - positions[ia * 3 + 1];
  const az = positions[ib * 3 + 2] - positions[ia * 3 + 2];
  const bx = positions[ic * 3] - positions[ia * 3];
  const by = positions[ic * 3 + 1] - positions[ia * 3 + 1];
  const bz = positions[ic * 3 + 2] - positions[ia * 3 + 2];
  const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);

  // Curvature proxy via normal divergence across triangle corners
  const dotAB =
    normals[ia * 3] * normals[ib * 3] +
    normals[ia * 3 + 1] * normals[ib * 3 + 1] +
    normals[ia * 3 + 2] * normals[ib * 3 + 2];
  const dotBC =
    normals[ib * 3] * normals[ic * 3] +
    normals[ib * 3 + 1] * normals[ic * 3 + 1] +
    normals[ib * 3 + 2] * normals[ic * 3 + 2];
  const dotCA =
    normals[ic * 3] * normals[ia * 3] +
    normals[ic * 3 + 1] * normals[ia * 3 + 1] +
    normals[ic * 3 + 2] * normals[ia * 3 + 2];
  const curv = clamp(1 - (dotAB + dotBC + dotCA) / 3, 0, 1);

  const mask = partMasks[ia];
  const partBoost = mask === 1 || mask === 2 ? 1.55 : mask === 3 ? 1.85 : mask === 4 ? 1.45 : 1.0;
  const edgeBoost = 1.0 + curv * 4.8;
  const w = area * partBoost * edgeBoost;
  totalWeight += w;
  triCdf[t] = totalWeight;
}

// Sample 7,600 curvature-weighted particles (82% hugging body silhouette & fins, 18% soft stardust aura)
const POINT_COUNT = 7600;
const ptPos = new Float32Array(POINT_COUNT * 3);
const ptNormal = new Float32Array(POINT_COUNT * 3);
const ptMeta = new Uint8Array(POINT_COUNT * 4); // [spineT*255, partMask, brightnessSeed*255, auraFlag(0..255)]

function pickTri(u) {
  const target = u * totalWeight;
  let lo = 0;
  let hi = triCount - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (triCdf[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

for (let i = 0; i < POINT_COUNT; i++) {
  const ti = pickTri(rand());
  const ia = indices[ti * 3];
  const ib = indices[ti * 3 + 1];
  const ic = indices[ti * 3 + 2];

  let r1 = Math.sqrt(rand());
  let r2 = rand();
  const wa = 1 - r1;
  const wb = r1 * (1 - r2);
  const wc = r1 * r2;

  let px = positions[ia * 3] * wa + positions[ib * 3] * wb + positions[ic * 3] * wc;
  let py = positions[ia * 3 + 1] * wa + positions[ib * 3 + 1] * wb + positions[ic * 3 + 1] * wc;
  let pz = positions[ia * 3 + 2] * wa + positions[ib * 3 + 2] * wb + positions[ic * 3 + 2] * wc;

  let nx = normals[ia * 3] * wa + normals[ib * 3] * wb + normals[ic * 3] * wc;
  let ny = normals[ia * 3 + 1] * wa + normals[ib * 3 + 1] * wb + normals[ic * 3 + 1] * wc;
  let nz = normals[ia * 3 + 2] * wa + normals[ib * 3 + 2] * wb + normals[ic * 3 + 2] * wc;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  nx /= nLen;
  ny /= nLen;
  nz /= nLen;

  const st = spineTs[ia] * wa + spineTs[ib] * wb + spineTs[ic] * wc;
  const mask = partMasks[ia];
  const isAura = rand() < 0.17;
  const offset = isAura ? 0.08 + Math.pow(rand(), 1.6) * 0.72 : 0.015 + rand() * 0.045;
  px += nx * offset;
  py += ny * offset;
  pz += nz * offset;
  if (isAura) pz -= rand() * 0.55; // faint drift trailing backward

  ptPos[i * 3] = px;
  ptPos[i * 3 + 1] = py;
  ptPos[i * 3 + 2] = pz;
  ptNormal[i * 3] = nx;
  ptNormal[i * 3 + 1] = ny;
  ptNormal[i * 3 + 2] = nz;
  ptMeta[i * 4] = Math.round(clamp(st, 0, 1) * 255);
  ptMeta[i * 4 + 1] = mask;
  ptMeta[i * 4 + 2] = Math.round(rand() * 255);
  ptMeta[i * 4 + 3] = isAura ? Math.round(80 + rand() * 175) : 0;
}

// Write compact whale-mesh.bin
// Header: uint32 magic (0x57484C4D 'WHLM'), uint32 vertCount, uint32 indexCount
// Body: Float32 positions(3), Float32 normals(3), Float32 spineT(1), Uint8 partMask(1) padded? -> keep clean Uint8 aligned at end!
const meshHeaderSize = 12;
const posBytes = vertCount * 3 * 4;
const normBytes = vertCount * 3 * 4;
const spineBytes = vertCount * 4;
const idxBytes = indices.length * 4;
const maskBytes = vertCount;
const totalMeshBytes = meshHeaderSize + posBytes + normBytes + spineBytes + idxBytes + maskBytes;
const meshBuf = new ArrayBuffer(totalMeshBytes);
const meshView = new DataView(meshBuf);
meshView.setUint32(0, 0x57484c4d, true);
meshView.setUint32(4, vertCount, true);
meshView.setUint32(8, indices.length, true);

let off = meshHeaderSize;
new Float32Array(meshBuf, off, vertCount * 3).set(positions);
off += posBytes;
new Float32Array(meshBuf, off, vertCount * 3).set(normals);
off += normBytes;
new Float32Array(meshBuf, off, vertCount).set(spineTs);
off += spineBytes;
new Uint32Array(meshBuf, off, indices.length).set(indices);
off += idxBytes;
new Uint8Array(meshBuf, off, vertCount).set(partMasks);

fs.writeFileSync(path.join(outDir, 'whale-mesh.bin'), Buffer.from(meshBuf));

// Write compact whale-points.bin (quantized Int16 positions + Int8 normals + Uint8 meta = 13 bytes/pt)
// Header: uint32 magic (0x57484C50 'WHLP'), uint32 pointCount, float32 scale
const SCALE = 8.0; // maps [-8, 8] to [-32767, 32767]
const ptHeaderSize = 12;
const qPosBytes = POINT_COUNT * 3 * 2;
const qNormBytes = POINT_COUNT * 3;
const metaBytes = POINT_COUNT * 4;
const ptBuf = new ArrayBuffer(ptHeaderSize + qPosBytes + qNormBytes + metaBytes);
const ptView = new DataView(ptBuf);
ptView.setUint32(0, 0x57484c50, true);
ptView.setUint32(4, POINT_COUNT, true);
ptView.setFloat32(8, SCALE, true);

let pOff = ptHeaderSize;
const qPos = new Int16Array(ptBuf, pOff, POINT_COUNT * 3);
for (let i = 0; i < POINT_COUNT * 3; i++) {
  qPos[i] = Math.round(clamp(ptPos[i] / SCALE, -1, 1) * 32767);
}
pOff += qPosBytes;
const qNorm = new Int8Array(ptBuf, pOff, POINT_COUNT * 3);
for (let i = 0; i < POINT_COUNT * 3; i++) {
  qNorm[i] = Math.round(clamp(ptNormal[i], -1, 1) * 127);
}
pOff += qNormBytes;
new Uint8Array(ptBuf, pOff, POINT_COUNT * 4).set(ptMeta);

fs.writeFileSync(path.join(outDir, 'whale-points.bin'), Buffer.from(ptBuf));

console.log(
  `Built whale geometry: mesh=${vertCount} verts, ${triCount} tris (${(totalMeshBytes / 1024).toFixed(1)} KB), points=${POINT_COUNT} (${(ptBuf.byteLength / 1024).toFixed(1)} KB)`
);
