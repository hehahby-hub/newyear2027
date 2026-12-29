#!/usr/bin/env python3
"""
Audio-First cue analyzer and dual-segment seamless AAC/M4A slicer
for Starlight Mirror 2027.

Usage:
    python scripts/process-audio.py assets-raw/flow-master.wav
"""
import json
import math
import os
import struct
import subprocess
import sys
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUDIO_OUT = ROOT / "public" / "audio"
CUE_OUT = ROOT / "src" / "audio" / "cueMap.json"
TMP_WAV = ROOT / "assets-raw" / "_analysis_mono.wav"


def run_cmd(cmd):
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Command failed: {' '.join(cmd)}\n{res.stderr}")
    return res


def get_duration(src: Path) -> float:
    res = run_cmd([
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(src),
    ])
    return float(res.stdout.strip())


def load_pcm_envelope(wav_path: Path, frame_ms: int = 20):
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    samples = struct.unpack(f"<{n_frames}h", raw)
    hop = int(sr * frame_ms / 1000)
    rms = []
    hf = []
    for i in range(0, len(samples) - hop, hop):
        chunk = samples[i:i + hop]
        s2 = 0.0
        diff2 = 0.0
        prev = chunk[0]
        for x in chunk:
            nx = x / 32768.0
            s2 += nx * nx
            d = (x - prev) / 32768.0
            diff2 += d * d
            prev = x
        rms.append(math.sqrt(s2 / hop))
        hf.append(math.sqrt(diff2 / hop))
    return sr, frame_ms / 1000.0, rms, hf, samples


def smooth(arr, radius=4):
    n = len(arr)
    out = [0.0] * n
    for i in range(n):
        a = max(0, i - radius)
        b = min(n, i + radius + 1)
        out[i] = sum(arr[a:b]) / (b - a)
    return out


def find_zero_crossing(samples, sr, target_sec, window_sec=0.04):
    center = int(target_sec * sr)
    win = int(window_sec * sr)
    a = max(1, center - win)
    b = min(len(samples) - 1, center + win)
    best = center
    best_dist = win + 1
    for i in range(a, b):
        if (samples[i - 1] <= 0 < samples[i]) or (samples[i - 1] >= 0 > samples[i]):
            d = abs(i - center)
            if d < best_dist:
                best_dist = d
                best = i
    return best / sr


def analyze_cues(src: Path):
    total_dur = get_duration(src)
    TMP_WAV.parent.mkdir(parents=True, exist_ok=True)
    run_cmd([
        "ffmpeg", "-y", "-i", str(src),
        "-ac", "1", "-ar", "44100", "-sample_fmt", "s16",
        str(TMP_WAV),
    ])
    sr, dt, rms_raw, hf_raw, samples = load_pcm_envelope(TMP_WAV, frame_ms=20)
    rms = smooth(rms_raw, radius=6)
    hf = smooth(hf_raw, radius=4)

    peak_rms = max(rms) if rms else 1.0
    avg_rms = sum(rms) / max(1, len(rms))

    # 1. Detect effective piano start (first energy > 3% of peak)
    piano_start = 0.0
    for i, v in enumerate(rms):
        if v > peak_rms * 0.045:
            piano_start = max(0.0, i * dt - 0.08)
            break

    # Relative envelope window
    def idx_at(sec):
        return max(0, min(len(rms) - 1, int(sec / dt)))

    # 2. Detect breach impact (first major swell crossing 62% peak energy inside [7s, 22s])
    search_a = idx_at(piano_start + 5.5)
    search_b = idx_at(min(total_dur - 8.0, piano_start + 22.0))
    breach_idx = search_a
    max_jump = -1.0
    for i in range(search_a, search_b):
        prev_avg = sum(rms[max(0, i - 45):i]) / max(1, min(i, 45))
        next_avg = sum(rms[i:min(len(rms), i + 45)]) / max(1, min(len(rms) - i, 45))
        # Favor dramatic upward bloom near higher absolute energy
        score = (next_avg - prev_avg) * 1.45 + next_avg * 0.55
        if next_avg > peak_rms * 0.42 and score > max_jump:
            max_jump = score
            breach_idx = i

    breach_raw = breach_idx * dt
    # Clamp nicely to keep emotional pacing crisp around 8-14s after start
    rel_breach = breach_raw - piano_start
    if rel_breach < 5.0 or rel_breach > 15.0:
        # fallback to maximum smoothed energy rise in 6.5..13.5s
        fb_a = idx_at(piano_start + 6.5)
        fb_b = idx_at(min(total_dur - 8.0, piano_start + 13.5))
        best_i = fb_a
        best_e = -1.0
        for i in range(fb_a, fb_b):
            if rms[i] > best_e:
                best_e = rms[i]
                best_i = i
        rel_breach = max(6.0, min(13.5, best_i * dt - piano_start))
        breach_raw = piano_start + rel_breach

    # 3. Look for a subtle breath dip 0.7..1.8s before breach impact
    dip_a = idx_at(max(piano_start + 3.0, breach_raw - 2.2))
    dip_b = idx_at(max(piano_start + 3.5, breach_raw - 0.55))
    breath_idx = dip_a
    min_dip = 999.0
    for i in range(dip_a, max(dip_a + 1, dip_b)):
        if rms[i] < min_dip:
            min_dip = rms[i]
            breath_idx = i
    rel_breath = max(4.2, min(rel_breach - 0.75, breath_idx * dt - piano_start))

    # 4. Swell start roughly when energy exceeds 18% peak or 4.2s before breach
    rel_swell = max(1.8, rel_breach - 4.8)
    for i in range(idx_at(piano_start + 1.5), idx_at(breach_raw - 1.5)):
        if rms[i] > peak_rms * 0.22:
            rel_swell = max(1.8, min(rel_breach - 2.8, i * dt - piano_start))
            break

    # 5. Act timing relative to song start (0.0 = pianoStart trimmed)
    cascade_peak = rel_breach + 1.65
    poem_reveal = rel_breach + 5.6
    # Loop segment starts cleanly after main bloom settles into lyrical bed
    loop_start_rel = min(max(poem_reveal + 2.4, 16.0), max(16.0, total_dur - piano_start - 18.0))
    # End before natural dead silence tail
    end_trim = total_dur
    for i in range(len(rms) - 1, idx_at(piano_start + loop_start_rel + 10.0), -1):
        if rms[i] > peak_rms * 0.06:
            end_trim = min(total_dur, i * dt + 0.6)
            break

    loop_start_abs = find_zero_crossing(samples, sr, piano_start + loop_start_rel)
    loop_end_abs = find_zero_crossing(samples, sr, max(loop_start_abs + 14.0, end_trim - 0.2))
    loop_len = loop_end_abs - loop_start_abs

    AUDIO_OUT.mkdir(parents=True, exist_ok=True)
    act1_3_path = AUDIO_OUT / "bgm-act1-3.m4a"
    act4_loop_path = AUDIO_OUT / "bgm-act4-loop.m4a"

    # Trim act1-3 from piano_start through loopStart + 2.6s for equal-power crossfade overlap
    act1_3_end = min(total_dur, loop_start_abs + 2.8)
    run_cmd([
        "ffmpeg", "-y",
        "-ss", f"{piano_start:.4f}",
        "-to", f"{act1_3_end:.4f}",
        "-i", str(src),
        "-af", "afade=t=in:st=0:d=0.08,loudnorm=I=-15:TP=-1.5:LRA=11",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart",
        str(act1_3_path),
    ])

    # Create seamless loopable Act 4 using 2.5s acrossfade wrapping end into head
    xfade_d = min(2.5, max(1.0, loop_len * 0.12))
    seg_tmp = ROOT / "assets-raw" / "_act4_raw.wav"
    run_cmd([
        "ffmpeg", "-y",
        "-ss", f"{loop_start_abs:.4f}",
        "-to", f"{loop_end_abs:.4f}",
        "-i", str(src),
        "-c:a", "pcm_s16le", "-ar", "44100",
        str(seg_tmp),
    ])
    # Crossfade last xfade_d seconds over first xfade_d seconds
    mid_len = loop_len - xfade_d
    run_cmd([
        "ffmpeg", "-y",
        "-i", str(seg_tmp),
        "-filter_complex",
        f"[0:a]atrim=0:{mid_len:.4f},asetpts=PTS-STARTPTS[body];"
        f"[0:a]atrim={mid_len:.4f}:{loop_len:.4f},asetpts=PTS-STARTPTS[tail];"
        f"[body]asplit=2[head][rest];"
        f"[head]atrim=0:{xfade_d:.4f},asetpts=PTS-STARTPTS[h0];"
        f"[rest]atrim={xfade_d:.4f}:{mid_len:.4f},asetpts=PTS-STARTPTS[r0];"
        f"[tail][h0]acrossfade=d={xfade_d:.4f}:c1=qsin:c2=qsin[xf];"
        f"[xf][r0]concat=n=2:v=0:a=1,loudnorm=I=-15.5:TP=-1.5:LRA=11[out]",
        "-map", "[out]",
        "-c:a", "aac", "-b:a", "128k", "-ar", "44100", "-movflags", "+faststart",
        str(act4_loop_path),
    ])

    # Build harmonic chord timeline aligned at 84 BPM (bar = 2.857s)
    bpm = 84.0
    bar_sec = 60.0 / bpm * 4.0
    # Lush Makoto Shinkai D major progression: Dmaj7 -> Bm7 -> Gmaj7 -> A6
    chords = ["Dmaj7", "Bm7", "Gmaj7", "A6"]
    chord_timeline = []
    t = 0.0
    bar_idx = 0
    while t < max(60.0, total_dur + bar_sec):
        chord_timeline.append({
            "time": round(t, 3),
            "chord": chords[bar_idx % len(chords)],
        })
        t += bar_sec
        bar_idx += 1

    cue_map = {
        "source": src.name,
        "key": "D major",
        "bpm": bpm,
        "totalSourceDuration": round(total_dur, 3),
        "pianoTrimStart": round(piano_start, 3),
        "swellStart": round(rel_swell, 3),
        "breathHold": round(rel_breath, 3),
        "breachImpact": round(rel_breach, 3),
        "cascadePeak": round(cascade_peak, 3),
        "poemReveal": round(poem_reveal, 3),
        "loopStart": round(loop_start_rel, 3),
        "loopDuration": round(mid_len, 3),
        "crossfadeDuration": 2.2,
        "chordTimeline": chord_timeline,
        "energySummary": {
            "peakRms": round(peak_rms, 4),
            "avgRms": round(avg_rms, 4),
        },
        "files": {
            "act1_3": "./audio/bgm-act1-3.m4a",
            "act4_loop": "./audio/bgm-act4-loop.m4a",
        },
    }

    CUE_OUT.parent.mkdir(parents=True, exist_ok=True)
    CUE_OUT.write_text(json.dumps(cue_map, indent=2, ensure_ascii=False), encoding="utf-8")

    # Clean temp WAVs
    for p in (TMP_WAV, seg_tmp):
        if p.exists():
            p.unlink()

    print(f"Processed {src.name} ({total_dur:.2f}s)")
    print(f"  act1-3: {act1_3_path.stat().st_size / 1024:.1f} KB")
    print(f"  act4-loop: {act4_loop_path.stat().st_size / 1024:.1f} KB")
    print(
        f"  cues: swell={rel_swell:.2f}s, breath={rel_breath:.2f}s, "
        f"breach={rel_breach:.2f}s, poem={poem_reveal:.2f}s, loop={loop_start_rel:.2f}s"
    )


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: python scripts/process-audio.py <master-audio-file>")
        sys.exit(1)
    analyze_cues(Path(sys.argv[1]))
