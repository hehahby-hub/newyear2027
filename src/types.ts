export interface ChordCue {
  time: number;
  chord: 'Dmaj7' | 'Bm7' | 'Gmaj7' | 'A6' | string;
}

export interface CueMap {
  source: string;
  key: string;
  bpm: number;
  totalSourceDuration: number;
  pianoTrimStart: number;
  swellStart: number;
  breathHold: number;
  breachImpact: number;
  cascadePeak: number;
  poemReveal: number;
  loopStart: number;
  loopDuration: number;
  crossfadeDuration: number;
  chordTimeline: ChordCue[];
  energySummary: {
    peakRms: number;
    avgRms: number;
  };
  files: {
    act1_3: string;
    act4_loop: string;
  };
}

export type SceneAct = 'opening' | 'awakening' | 'leaping' | 'poem' | 'replaying';

export interface AudioBands {
  bass: number;   // 0..1 smoothed sub-bass
  mid: number;    // 0..1 smoothed warm mid
  highPulse: number; // 0..1 high transient sparkle trigger
  energy: number; // 0..1 overall energy
}

export interface RippleEvent {
  x: number;
  z: number;
  birthTime: number;
  strength: number;
  hueMix: number; // 0 = warm star white, 1 = ice cyan
}
