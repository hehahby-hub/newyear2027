import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const rawDir = path.join(root, 'assets-raw');
const audioOut = path.join(root, 'public', 'audio');
const cueOut = path.join(root, 'src', 'audio', 'cueMap.json');

fs.mkdirSync(audioOut, { recursive: true });

function readMonoRms(wavPath, frameMs = 20) {
  const tmpWav = path.join(rawDir, '_analysis_tmp.wav');
  execFileSync(
    'ffmpeg',
    ['-y', '-i', wavPath, '-ac', '1', '-ar', '44100', '-sample_fmt', 's16', tmpWav],
    { stdio: 'ignore' }
  );
  const buf = fs.readFileSync(tmpWav);
  fs.unlinkSync(tmpWav);

  // Locate 'data' chunk robustly
  let offset = 12;
  let dataOffset = 44;
  let dataBytes = buf.length - 44;
  while (offset + 8 < buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const sz = buf.readUInt32LE(offset + 4);
    if (id === 'data') {
      dataOffset = offset + 8;
      dataBytes = sz;
      break;
    }
    offset += 8 + sz;
  }

  const sr = 44100;
  const totalSamples = Math.floor(dataBytes / 2);
  const duration = totalSamples / sr;
  const hop = Math.floor((sr * frameMs) / 1000);
  const rms = [];

  for (let i = 0; i + hop <= totalSamples; i += hop) {
    let s2 = 0;
    for (let j = 0; j < hop; j++) {
      const sample = buf.readInt16LE(dataOffset + (i + j) * 2) / 32768;
      s2 += sample * sample;
    }
    rms.push(Math.sqrt(s2 / hop));
  }

  const findZero = (targetSec) => {
    const center = Math.floor(targetSec * sr);
    const win = Math.floor(0.05 * sr);
    const a = Math.max(1, center - win);
    const b = Math.min(totalSamples - 1, center + win);
    let best = center;
    let bestD = win + 1;
    for (let i = a; i < b; i++) {
      const p = buf.readInt16LE(dataOffset + (i - 1) * 2);
      const c = buf.readInt16LE(dataOffset + i * 2);
      if ((p <= 0 && c > 0) || (p >= 0 && c < 0)) {
        const d = Math.abs(i - center);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    return best / sr;
  };

  return { sr, duration, dt: frameMs / 1000, rms, findZero };
}

function smooth(arr, radius = 5) {
  return arr.map((_, i) => {
    const a = Math.max(0, i - radius);
    const b = Math.min(arr.length, i + radius + 1);
    let sum = 0;
    for (let k = a; k < b; k++) sum += arr[k];
    return sum / (b - a);
  });
}

function printSummary(name, info) {
  const sm = smooth(info.rms, 8);
  const peak = Math.max(...sm);
  console.log(`\n=== ${name} (${info.duration.toFixed(2)}s, peak=${peak.toFixed(3)}) ===`);
  for (let sec = 0; sec < Math.min(60, Math.floor(info.duration)); sec++) {
    const i0 = Math.floor(sec / info.dt);
    const i1 = Math.min(sm.length, Math.floor((sec + 1) / info.dt));
    let avg = 0;
    for (let i = i0; i < i1; i++) avg += sm[i];
    avg /= Math.max(1, i1 - i0);
    if (sec < 22 || sec % 3 === 0) {
      const bar = '#'.repeat(Math.round((avg / peak) * 28));
      console.log(`${String(sec).padStart(2, '0')}s ${avg.toFixed(3)} | ${bar}`);
    }
  }
}

const mode = process.argv[2] || 'analyze';

if (mode === 'analyze') {
  for (const f of ['flow-take1.wav', 'flow-take2.wav']) {
    const p = path.join(rawDir, f);
    if (fs.existsSync(p)) printSummary(f, readMonoRms(p));
  }
} else {
  const masterName = mode; // e.g., flow-take2.wav
  const srcPath = path.join(rawDir, masterName);
  const info = readMonoRms(srcPath, 20);
  const sm = smooth(info.rms, 6);
  const peak = Math.max(...sm);
  const avg = sm.reduce((a, b) => a + b, 0) / sm.length;
  const idxAt = (s) => Math.max(0, Math.min(sm.length - 1, Math.floor(s / info.dt)));

  // 1. Piano onset
  let pianoStart = 0;
  for (let i = 0; i < sm.length; i++) {
    if (sm[i] > peak * 0.04) {
      pianoStart = Math.max(0, i * info.dt - 0.06);
      break;
    }
  }

  // 2. Breach impact (strongest upward musical swell inside 6..18s)
  let bestScore = -1;
  let breachIdx = idxAt(pianoStart + 9.5);
  for (let i = idxAt(pianoStart + 6.0); i < idxAt(Math.min(info.duration - 10, pianoStart + 18.0)); i++) {
    const pA = Math.max(0, i - 45);
    const nB = Math.min(sm.length, i + 45);
    let prev = 0, next = 0;
    for (let k = pA; k < i; k++) prev += sm[k];
    for (let k = i; k < nB; k++) next += sm[k];
    prev /= Math.max(1, i - pA);
    next /= Math.max(1, nB - i);
    const score = (next - prev) * 1.65 + next * 0.55;
    if (next > peak * 0.42 && score > bestScore) {
      bestScore = score;
      breachIdx = i;
    }
  }
  const relBreach = Math.max(7.2, Math.min(13.5, breachIdx * info.dt - pianoStart));
  const breachAbs = pianoStart + relBreach;

  // 3. Soft breath dip 0.7..2.1s before breach
  let minDip = 99;
  let breathIdx = idxAt(breachAbs - 1.1);
  for (let i = idxAt(Math.max(pianoStart + 3.0, breachAbs - 2.1)); i < idxAt(breachAbs - 0.55); i++) {
    if (sm[i] < minDip) {
      minDip = sm[i];
      breathIdx = i;
    }
  }
  const relBreath = Math.max(4.5, Math.min(relBreach - 0.75, breathIdx * info.dt - pianoStart));

  // 4. Swell start
  let relSwell = Math.max(2.0, relBreach - 4.6);
  for (let i = idxAt(pianoStart + 1.5); i < idxAt(breachAbs - 1.8); i++) {
    if (sm[i] > peak * 0.24) {
      relSwell = Math.max(2.0, Math.min(relBreach - 2.6, i * info.dt - pianoStart));
      break;
    }
  }

  const cascadePeak = relBreach + 1.55;
  const poemReveal = relBreach + 5.2;
  const loopStartRel = Math.min(Math.max(poemReveal + 2.2, 16.5), info.duration - pianoStart - 16.0);

  // Detect tail before silence
  let endTrim = info.duration;
  for (let i = sm.length - 1; i > idxAt(pianoStart + loopStartRel + 12.0); i--) {
    if (sm[i] > peak * 0.06) {
      endTrim = Math.min(info.duration, i * info.dt + 0.5);
      break;
    }
  }

  const loopStartAbs = info.findZero(pianoStart + loopStartRel);
  const loopEndAbs = info.findZero(Math.max(loopStartAbs + 14, endTrim - 0.15));
  const loopLen = loopEndAbs - loopStartAbs;
  const xfadeD = Math.min(2.6, Math.max(1.2, loopLen * 0.1));
  const bodyLen = loopLen - xfadeD;

  const act1_3Path = path.join(audioOut, 'bgm-act1-3.m4a');
  const act4LoopPath = path.join(audioOut, 'bgm-act4-loop.m4a');

  // Slice Act 1-3 (piano start through loopStart + 2.8s overlap)
  const act1_3End = Math.min(info.duration, loopStartAbs + 2.8);
  execFileSync('ffmpeg', [
    '-y',
    '-ss', pianoStart.toFixed(4),
    '-to', act1_3End.toFixed(4),
    '-i', srcPath,
    '-vn',
    '-af', 'afade=t=in:st=0:d=0.06,loudnorm=I=-15:TP=-1.5:LRA=11',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart',
    act1_3Path,
  ], { stdio: 'ignore' });

  // Slice Act 4 seamless loop using equal-power crossfade of tail onto head
  const segTmp = path.join(rawDir, '_act4_seg.wav');
  execFileSync('ffmpeg', [
    '-y',
    '-ss', loopStartAbs.toFixed(4),
    '-to', loopEndAbs.toFixed(4),
    '-i', srcPath,
    '-vn',
    '-c:a', 'pcm_s16le', '-ar', '44100',
    segTmp,
  ], { stdio: 'ignore' });

  execFileSync('ffmpeg', [
    '-y',
    '-i', segTmp,
    '-filter_complex',
    `[0:a]atrim=0:${bodyLen.toFixed(4)},asetpts=PTS-STARTPTS[body];` +
    `[0:a]atrim=${bodyLen.toFixed(4)}:${loopLen.toFixed(4)},asetpts=PTS-STARTPTS[tail];` +
    `[body]asplit=2[head][rest];` +
    `[head]atrim=0:${xfadeD.toFixed(4)},asetpts=PTS-STARTPTS[h0];` +
    `[rest]atrim=${xfadeD.toFixed(4)}:${bodyLen.toFixed(4)},asetpts=PTS-STARTPTS[r0];` +
    `[tail][h0]acrossfade=d=${xfadeD.toFixed(4)}:c1=qsin:c2=qsin[xf];` +
    `[xf][r0]concat=n=2:v=0:a=1,loudnorm=I=-15.5:TP=-1.5:LRA=11[out]`,
    '-map', '[out]',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-movflags', '+faststart',
    act4LoopPath,
  ], { stdio: 'ignore' });
  fs.unlinkSync(segTmp);

  // Build lush E major / Lydian progression timeline matching Starlit Romance @ 80 BPM
  const bpm = 80;
  const barSec = (60 / bpm) * 4;
  const chords = ['Emaj7', 'C#m9', 'Amaj9', 'Badd11'];
  const chordTimeline = [];
  for (let i = 0; i < 32; i++) {
    chordTimeline.push({ time: Number((i * barSec).toFixed(3)), chord: chords[i % 4] });
  }

  const cueMap = {
    source: masterName,
    key: 'E major',
    bpm,
    totalSourceDuration: Number(info.duration.toFixed(3)),
    pianoTrimStart: Number(pianoStart.toFixed(3)),
    swellStart: Number(relSwell.toFixed(3)),
    breathHold: Number(relBreath.toFixed(3)),
    breachImpact: Number(relBreach.toFixed(3)),
    cascadePeak: Number(cascadePeak.toFixed(3)),
    poemReveal: Number(poemReveal.toFixed(3)),
    loopStart: Number(loopStartRel.toFixed(3)),
    loopDuration: Number(bodyLen.toFixed(3)),
    crossfadeDuration: 2.2,
    chordTimeline,
    energySummary: {
      peakRms: Number(peak.toFixed(4)),
      avgRms: Number(avg.toFixed(4)),
    },
    files: {
      act1_3: './audio/bgm-act1-3.m4a',
      act4_loop: './audio/bgm-act4-loop.m4a',
    },
  };

  fs.writeFileSync(cueOut, JSON.stringify(cueMap, null, 2), 'utf-8');
  console.log(`\nSLICED ${masterName} ->`);
  console.log(`  act1-3.m4a: ${(fs.statSync(act1_3Path).size / 1024).toFixed(1)} KB`);
  console.log(`  act4-loop.m4a: ${(fs.statSync(act4LoopPath).size / 1024).toFixed(1)} KB`);
  console.log(`  cues: pianoTrim=${pianoStart.toFixed(2)}s, swell=${relSwell.toFixed(2)}s, breath=${relBreath.toFixed(2)}s, breach=${relBreach.toFixed(2)}s, cascade=${cascadePeak.toFixed(2)}s, poem=${poemReveal.toFixed(2)}s, loop=${loopStartRel.toFixed(2)}s`);
}
