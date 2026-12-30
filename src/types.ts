export interface ChordCue {
  time: number;
  chord: string;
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

export type SceneAct = 'opening' | 'journey' | 'poem' | 'replaying';
export type MoodPreset = 'sunset' | 'night' | 'dawn';

export interface AudioBands {
  bass: number;
  mid: number;
  highPulse: number;
  energy: number;
}
