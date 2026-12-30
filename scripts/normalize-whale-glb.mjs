import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const srcPath = path.join(root, 'assets-raw', 'humpback-raw.glb');
const outPath = path.join(root, 'public', 'data', 'whale-v3.bin');
fs.mkdirSync(path.dirname(outPath), { recursive: true });

// 1. Parse GLB (JSON + BIN chunks)
const glb = fs.readFileSync(srcPath);
const magic = glb.toString('ascii', 0, 4);
if (magic !== 'glTF') throw new Error('Invalid GLB magic: ' + magic);
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
const binChunkHeader = 20 + jsonLen;
const binStart = binChunkHeader + 8;

function readAccessor(idx) {
  const acc = json.accessors[idx];
  const bv = json.bufferViews[acc.bufferView];
  const start = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compCount = acc.type === 'VEC3' ? 3 : acc.type === 'VEC2' ? 2 : acc.type === 'VEC4' ? 4 : 1;
  const total = acc.count * compCount;
  if (acc.componentType === 5126) {
    return new Float32Array(glb.buffer.slice(glb.byteOffset + start, glb.byteOffset + start + total * 4));
  }
  if (acc.componentType === 5123) {
    return new Uint16Array(glb.buffer.slice(glb.byteOffset + start, glb.byteOffset + start + total * 2));
  }
  if (acc.componentType === 5125) {
    return new Uint32Array(glb.buffer.slice(glb.byteOffset + start, glb.byteOffset + start + total * 4));
  }
  throw new Error('Unsupported componentType: ' + acc.componentType);
}

const prim = json.meshes[0].primitives[0];
const rawPos = readAccessor(prim.attributes.POSITION);
const rawNorm = readAccessor(prim.attributes.NORMAL);
const rawUv = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(prim.attributes.TEXCOORD_0) : null;
const rawIdx = readAccessor(prim.indices);
const vertCount = rawPos.length / 3;
const triCount = rawIdx.length / 3;

// Extract native embedded PBR textures (diffuse / orm / normal) from GLB bufferViews
const texOutDir = path.join(root, 'public', 'textures');
fs.mkdirSync(texOutDir, { recursive: true });
const extractedTextures = [];
if (Array.isArray(json.images)) {
  const nameMap = {
    diffuse: 'whale-diffuse.jpg',
    orm: 'whale-orm.jpg',
    normal: 'whale-normal.jpg',
  };
  for (let i = 0; i < json.images.length; i++) {
    const img = json.images[i];
    const bv = json.bufferViews[img.bufferView];
    if (!bv) continue;
    const start = binStart + (bv.byteOffset || 0);
    const bytes = glb.subarray(start, start + bv.byteLength);
    const fileName = nameMap[img.name] || `whale-tex-${i}.jpg`;
    const dst = path.join(texOutDir, fileName);
    fs.writeFileSync(dst, bytes);
    extractedTextures.push({ fileName, sizeKB: (bytes.byteLength / 1024).toFixed(1), dst });
  }
}
console.log('Extracted textures:', extractedTextures.map((t) => `${t.fileName} (${t.sizeKB} KB)`).join(', '));

// 2. Inspect cross-section profiles along Z to verify head (+Z vs -Z) and dorsal (+Y vs -Y)
const zMin = Math.min(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3 + 2]));
const zMax = Math.max(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3 + 2]));
const xMin = Math.min(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3]));
const xMax = Math.max(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3]));
const yMin = Math.min(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3 + 1]));
const yMax = Math.max(...Array.from({ length: vertCount }, (_, i) => rawPos[i * 3 + 1]));

console.log(`Raw bounds: X=[${xMin.toFixed(3)}, ${xMax.toFixed(3)}], Y=[${yMin.toFixed(3)}, ${yMax.toFixed(3)}], Z=[${zMin.toFixed(3)}, ${zMax.toFixed(3)}]`);

// Analyze 10 Z-slices (width span = xMax - xMin, vertical span = yMax - yMin)
const slices = Array.from({ length: 10 }, () => ({ count: 0, xMax: -99, xMin: 99, yMax: -99, yMin: 99, ySum: 0 }));
for (let i = 0; i < vertCount; i++) {
  const x = rawPos[i * 3];
  const y = rawPos[i * 3 + 1];
  const z = rawPos[i * 3 + 2];
  const t = Math.min(9, Math.max(0, Math.floor(((z - zMin) / (zMax - zMin)) * 10)));
  const s = slices[t];
  s.count++;
  s.xMax = Math.max(s.xMax, x);
  s.xMin = Math.min(s.xMin, x);
  s.yMax = Math.max(s.yMax, y);
  s.yMin = Math.min(s.yMin, y);
  s.ySum += y;
}
console.log('Z slices (0=zMin -> 9=zMax):');
slices.forEach((s, i) => {
  const w = s.xMax - s.xMin;
  const h = s.yMax - s.yMin;
  const ym = s.ySum / Math.max(1, s.count);
  console.log(`  slice ${i}: n=${s.count}, W=${w.toFixed(3)}, H=${h.toFixed(3)}, yMean=${ym.toFixed(3)}`);
});

// Determine head direction: the head half is MUCH thicker vertically (H) than the tail peduncle!
// Compare average H of slices 1..3 vs slices 6..8
const hLow = (slices[1].yMax - slices[1].yMin + slices[2].yMax - slices[2].yMin + slices[3].yMax - slices[3].yMin) / 3;
const hHigh = (slices[6].yMax - slices[6].yMin + slices[7].yMax - slices[7].yMin + slices[8].yMax - slices[8].yMin) / 3;
const flipZ = hLow > hHigh; // if zMin side is thicker, flip Z so snout faces +Z!
console.log(`Head check: hLow=${hLow.toFixed(3)}, hHigh=${hHigh.toFixed(3)} -> flipZ=${flipZ}`);

// Also check dorsal (+Y vs -Y): humpback back arches higher near head/mid or belly hangs lower; check tail fluke height too
// Center & normalize length to 1.0 along Z (snout = +0.5, tail notch = -0.5)
const lenZ = zMax - zMin;
const cx = (xMin + xMax) * 0.5;
const cy = (yMin + yMax) * 0.5;
const cz = (zMin + zMax) * 0.5;
const normScale = 1.0 / lenZ;

const pos = new Float32Array(vertCount * 3);
const norm = new Float32Array(vertCount * 3);
for (let i = 0; i < vertCount; i++) {
  let x = (rawPos[i * 3] - cx) * normScale;
  let y = (rawPos[i * 3 + 1] - cy) * normScale;
  let z = (rawPos[i * 3 + 2] - cz) * normScale;
  let nx = rawNorm[i * 3];
  let ny = rawNorm[i * 3 + 1];
  let nz = rawNorm[i * 3 + 2];
  if (flipZ) {
    // Rotate 180 deg around Y (preserves handedness & winding!)
    x = -x;
    z = -z;
    nx = -nx;
    nz = -nz;
  }
  pos[i * 3] = x;
  pos[i * 3 + 1] = y;
  pos[i * 3 + 2] = z;
  const nl = Math.hypot(nx, ny, nz) || 1;
  norm[i * 3] = nx / nl;
  norm[i * 3 + 1] = ny / nl;
  norm[i * 3 + 2] = nz / nl;
}

// Recompute exact bodyHalfW proxy along spineT (using percentiles of |x| inside torso range)
let maxAbsX = 0;
let maxAbsY = 0;
for (let i = 0; i < vertCount; i++) {
  maxAbsX = Math.max(maxAbsX, Math.abs(pos[i * 3]));
  maxAbsY = Math.max(maxAbsY, Math.abs(pos[i * 3 + 1]));
}

// Check pectoral fin side extent & Z center to accurately bake finMask
let finSumZ = 0, finCount = 0;
for (let i = 0; i < vertCount; i++) {
  const x = pos[i * 3];
  const z = pos[i * 3 + 2];
  if (Math.abs(x) > maxAbsX * 0.46 && z > -0.15 && z < 0.4) {
    finSumZ += z;
    finCount++;
  }
}
console.log(`Normalized: maxAbsX=${maxAbsX.toFixed(3)}, maxAbsY=${maxAbsY.toFixed(3)}, finMeanZ=${(finSumZ / Math.max(1, finCount)).toFixed(3)}`);

// Bake 4-channel semantic mask aWhaleMask (Uint8 x 4):
//   x = spineT [0..1] (0=snout, 1=tail)
//   y = finMask encoded in [0..255] where 128=torso, <128=left flipper, >128=right flipper
//   z = flukeMask [0..255] (broad tail wing softness near spineT > 0.80)
//   w = sssRimMask [0..255] (thin fins/flukes/ventral grooves/high edge curvature for SSS glow)
const mask = new Uint8Array(vertCount * 4);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Estimate local vertex curvature proxy using neighbor triangle normal divergence
const curvAccum = new Float32Array(vertCount);
const curvCount = new Uint16Array(vertCount);
for (let t = 0; t < triCount; t++) {
  const ia = rawIdx[t * 3];
  const ib = rawIdx[t * 3 + 1];
  const ic = rawIdx[t * 3 + 2];
  const dotAB = norm[ia * 3] * norm[ib * 3] + norm[ia * 3 + 1] * norm[ib * 3 + 1] + norm[ia * 3 + 2] * norm[ib * 3 + 2];
  const dotBC = norm[ib * 3] * norm[ic * 3] + norm[ib * 3 + 1] * norm[ic * 3 + 1] + norm[ib * 3 + 2] * norm[ic * 3 + 2];
  const dotCA = norm[ic * 3] * norm[ia * 3] + norm[ic * 3 + 1] * norm[ia * 3 + 1] + norm[ic * 3 + 2] * norm[ia * 3 + 2];
  const c = clamp(1 - (dotAB + dotBC + dotCA) / 3, 0, 1);
  curvAccum[ia] += c; curvCount[ia]++;
  curvAccum[ib] += c; curvCount[ib]++;
  curvAccum[ic] += c; curvCount[ic]++;
}

let finVerts = 0;
let flukeVerts = 0;
for (let i = 0; i < vertCount; i++) {
  const x = pos[i * 3];
  const y = pos[i * 3 + 1];
  const z = pos[i * 3 + 2];
  const ny = norm[i * 3 + 1];
  const spineT = clamp(0.5 - z, 0, 1);

  // Torso half-width estimate (compact near head & tail, widest ~0.125 at chest)
  const torsoHalfW = 0.088 + 0.042 * Math.sin(clamp(spineT * 1.45, 0, 1) * Math.PI);
  const inFinZ = smoothstep(0.08, 0.22, spineT) * (1 - smoothstep(0.46, 0.62, spineT));
  const finSpanRaw = clamp((Math.abs(x) - torsoHalfW * 0.92) / (maxAbsX - torsoHalfW * 0.92), 0, 1);
  const finSpan = finSpanRaw * inFinZ;
  if (finSpan > 0.1) finVerts++;
  const finSigned = Math.sign(x) * finSpan; // [-1, 1]

  // Fluke region near tail (spineT > 0.78)
  const flukeMask = smoothstep(0.76, 0.90, spineT) * clamp(Math.abs(x) / 0.16, 0.1, 1.0);
  if (flukeMask > 0.2) flukeVerts++;

  // Thin-edge SSS glow: pectoral wings + tail flukes + dorsal/ventral edges + local curvature
  const avgCurv = curvCount[i] > 0 ? clamp((curvAccum[i] / curvCount[i]) * 5.2, 0, 1) : 0;
  const bellyPleat = smoothstep(0.06, 0.16, spineT) * (1 - smoothstep(0.42, 0.56, spineT)) * smoothstep(-0.25, -0.75, ny);
  const sss = clamp(Math.max(finSpan * 0.95, flukeMask * 0.85) + avgCurv * 0.35 + bellyPleat * 0.38, 0, 1);

  mask[i * 4] = Math.round(spineT * 255);
  mask[i * 4 + 1] = Math.round(clamp(finSigned * 0.5 + 0.5, 0, 1) * 255);
  mask[i * 4 + 2] = Math.round(flukeMask * 255);
  mask[i * 4 + 3] = Math.round(sss * 255);
}

// Compute compact bounding scale for Int16 quantization
const QSCALE = 0.6;
const idxBytes = rawIdx.length * 2;
const posBytes = vertCount * 3 * 2;
const normBytes = vertCount * 3;
const maskBytes = vertCount * 4;
const uvBytes = vertCount * 2 * 2; // Uint16 quantized TEXCOORD_0
const headerBytes = 16;
const totalBytes = headerBytes + posBytes + normBytes + maskBytes + uvBytes + idxBytes;
// Ensure 4-byte alignment
const paddedTotal = Math.ceil(totalBytes / 4) * 4;

const outBuf = new ArrayBuffer(paddedTotal);
const view = new DataView(outBuf);
view.setUint32(0, 0x57484c33, true); // 'WHL3'
view.setUint32(4, vertCount, true);
view.setUint32(8, rawIdx.length, true);
view.setFloat32(12, QSCALE, true);

let off = headerBytes;
const qPos = new Int16Array(outBuf, off, vertCount * 3);
for (let i = 0; i < vertCount * 3; i++) {
  qPos[i] = Math.round(clamp(pos[i] / QSCALE, -1, 1) * 32767);
}
off += posBytes;

const qNorm = new Int8Array(outBuf, off, vertCount * 3);
for (let i = 0; i < vertCount * 3; i++) {
  qNorm[i] = Math.round(clamp(norm[i], -1, 1) * 127);
}
off += normBytes;

new Uint8Array(outBuf, off, maskBytes).set(mask);
off += maskBytes;

// Uint16 quantized UV (TEXCOORD_0)
const qUv = new Uint16Array(outBuf, off, vertCount * 2);
if (rawUv) {
  for (let i = 0; i < vertCount * 2; i++) {
    qUv[i] = Math.round(clamp(rawUv[i], 0, 1) * 65535);
  }
} else {
  console.warn('Warning: TEXCOORD_0 missing in GLB, writing zero UVs');
}
off += uvBytes;

// Copy indices safely as Uint16 (vertCount=11840 < 65535)
const dstIdx = new Uint16Array(outBuf, off, rawIdx.length);
for (let i = 0; i < rawIdx.length; i++) dstIdx[i] = rawIdx[i];

fs.writeFileSync(outPath, Buffer.from(outBuf));
console.log(
  `Baked whale-v3.bin: ${vertCount} verts, ${triCount} tris, hasUv=${Boolean(rawUv)}, finVerts=${finVerts}, flukeVerts=${flukeVerts}, rawSize=${(paddedTotal / 1024).toFixed(1)} KB`
);
