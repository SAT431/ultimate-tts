export type TtsModelId =
  | 'gemini-3.8-flash-tts'
  | 'gemini-3.8-flash-lite-tts';

export type DirectorModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite';

export type DirectionMode = 'auto' | 'assisted' | 'manual';

export type StudioExperienceMode = 'easy' | 'pro';

export type EmotionId =
  | 'neutral'
  | 'serious'
  | 'suspenseful'
  | 'mysterious'
  | 'terrifying'
  | 'angry'
  | 'sad'
  | 'emotional'
  | 'excited'
  | 'fearful'
  | 'confident'
  | 'authoritative'
  | 'cold'
  | 'dramatic'
  | 'whispering'
  | 'inspirational'
  | 'sarcastic'
  | 'investigative'
  | 'urgent'
  | 'calm';

export interface EmotionWeight {
  emotion: EmotionId;
  intensity: number; // 0 - 100
}

export interface IntraSentenceArc {
  enabled: boolean;
  openingEmotion: EmotionId;
  buildEmotion: EmotionId;
  climaxEmotion: EmotionId;
  dramaticPauseMs: number;
}

export interface VoiceCharacteristics {
  voiceName: string; // Native Gemini prebuilt voice
  gender: 'male' | 'female' | 'neutral';
  age: 'young' | 'adult' | 'mature' | 'elder';
  deepness: number; // 0-100 (AI direction + EQ)
  warmth: number; // 0-100
  roughness: number; // 0-100
  breathiness: number; // 0-100
  resonance: number; // 0-100
  softness: number; // 0-100
  vocalTexture: 'smooth' | 'velvety' | 'gravelly' | 'crisp' | 'smoky' | 'cinematic';
  accent:
    | 'Standard English'
    | 'Indian English'
    | 'American English'
    | 'British English'
    | 'Telugu'
    | 'Hindi'
    | 'Tamil'
    | 'Malayalam';
  vocalEnergy: number; // 0-100
  authoritativeDelivery: number; // 0-100
  naturalness: number; // 0-100
  customVoiceDesignPrompt: string;
}

export interface PerformanceControls {
  speakingSpeed: number; // 0.65 - 1.45 multiplier
  targetWpm: number; // 90 - 200 WPM
  pitchSemitones: number; // -6 to +6 semitones (local DSP + direction)
  emotionalIntensity: number; // 0-100
  dramaticEmphasis: number; // 0-100
  speakingRhythm: 'measured' | 'conversational' | 'staccato' | 'flowing' | 'cinematic-slow';
  whispering: number; // 0-100
  loudness: number; // 0-100
  articulation: number; // 0-100
  pronunciationClarity: number; // 0-100
  pauseFrequency: number; // 0-100
  pauseDurationMs: number; // 150 - 2500 ms
  sentenceEnding: 'falling-authoritative' | 'neutral' | 'lingering-suspense' | 'rising-inquisitive';
  emotionalVariation: number; // 0-100
}

export interface VoiceProfile {
  id: string;
  name: string;
  characteristics: VoiceCharacteristics;
  performance: PerformanceControls;
  emotions: EmotionWeight[];
  arc: IntraSentenceArc;
}

export interface MasteringSettings {
  cinematicMasterActive: boolean;
  bypassAll: boolean;
  highPassHz: number; // 20 - 200 Hz
  lowPassHz: number; // 6000 - 20000 Hz
  eqLowGainDb: number; // -12 to +12
  eqMidGainDb: number; // -12 to +12
  eqHighGainDb: number; // -12 to +12
  compressorEnabled: boolean;
  compressorThresholdDb: number; // -40 to 0
  compressorRatio: number; // 1 to 12
  multibandEnabled: boolean;
  deEsserEnabled: boolean;
  deEsserAmount: number; // 0-100
  noiseReductionEnabled: boolean;
  noiseReductionAmount: number; // 0-100
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number; // -70 to -20
  bassEnhancement: number; // 0-100
  harmonicSaturation: number; // 0-100
  vocalWarmth: number; // 0-100
  presenceBoost: number; // 0-100
  reverbEnabled: boolean;
  reverbMix: number; // 0-60
  reverbDecaySec: number; // 0.2 - 3.5
  limiterEnabled: boolean;
  limiterCeilingDb: number; // -3 to -0.1
  breathReduction: number; // 0-100
  silenceTrimming: boolean;
  pitchShiftSemitones: number; // -6 to +6
  speedAdjust: number; // 0.75 to 1.35
  loudnessNormalizeEnabled: boolean;
  loudnessTargetLufs: number; // -24 to -12
  autoDuckingEnabled: boolean;
  autoDuckingDb: number; // -24 to -3
}

export interface CinematicPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  isCustom?: boolean;
  directorGuidance: string;
  pacingLabel: string;
  languageHint?: string;
  characteristics: Partial<VoiceCharacteristics>;
  performance: Partial<PerformanceControls>;
  emotions: EmotionWeight[];
  mastering: Partial<MasteringSettings>;
}

export interface VoiceLibraryItem {
  voiceName: string;
  displayName: string;
  gender: 'male' | 'female';
  ageTone: string;
  timbre: string;
  warmth: number;
  energy: number;
  depth: number;
  suitability: string[];
  description: string;
}

export interface ParsedInlineDirective {
  type: 'emotion' | 'speed' | 'pause' | 'whisper' | 'emphasis' | 'intensity' | 'speaker';
  value: string;
  rawTag: string;
  index: number;
}

export interface SegmentDirection {
  primaryEmotion: EmotionId;
  secondaryEmotion?: EmotionId;
  intensity: number; // 0-100
  pacing: 'very-slow' | 'slow' | 'measured' | 'moderate' | 'urgent';
  emphasisWords: string[];
  breathPoints: string[];
  pauseBeforeMs: number;
  pauseAfterMs: number;
  narrativeRole: 'hook' | 'setup' | 'tension' | 'revelation' | 'dialogue' | 'reflection' | 'climax';
  deliveryNote: string;
  continuityNote: string;
  stylePrompt: string;
  isEditedByUser?: boolean;
}

export interface AudioTake {
  id: string;
  label: string; // e.g. "Take A", "Take B", "Take C"
  styleSummary: string;
  model: TtsModelId;
  voiceName: string;
  createdAt: string;
  durationSec: number;
  sampleRate: number;
  audioFileId: string; // Server-stored WAV ID
  audioUrl: string; // /api/audio/:audioFileId
  peaks: number[]; // Normalized 0-1 waveform peaks for instant canvas rendering
  peakDb: number;
  rmsDb: number;
  hasClipping: boolean;
  qualityReport?: QualityReport;
}

export interface QualityIssue {
  type:
    | 'missing_word'
    | 'repeated_word'
    | 'script_drift'
    | 'clipping'
    | 'low_volume'
    | 'high_volume'
    | 'unexpected_speed'
    | 'unnatural_pause';
  severity: 'low' | 'medium' | 'high';
  message: string;
  suggestion: string;
}

export interface QualityReport {
  checkedAt: string;
  transcript: string;
  wordMatchPercent: number;
  measuredWpm: number;
  peakDb: number;
  rmsDb: number;
  issues: QualityIssue[];
  approved: boolean;
}

export interface ScriptSegment {
  id: string;
  sceneId: string;
  order: number;
  speaker: string;
  originalText: string;
  pronunciationText: string; // Separate editable pronunciation / Telugu-optimized text
  customPronunciation?: boolean; // True only if manually customized or AI Telugu-optimized
  language: string;
  direction: SegmentDirection;
  takes: AudioTake[];
  activeTakeId: string | null;
  status: 'idle' | 'queued' | 'directing' | 'generating' | 'ready' | 'error';
  errorMessage?: string;
}

export interface ScriptScene {
  id: string;
  title: string;
  order: number;
  moodSummary: string;
}

export interface PronunciationEntry {
  id: string;
  term: string;
  replacement: string;
  language: string;
  notes?: string;
}

export interface TimelineClip {
  id: string;
  trackId: 'narration' | 'music' | 'sfx';
  segmentId?: string;
  takeId?: string;
  name: string;
  audioUrl: string;
  audioFileId?: string;
  startSec: number;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number; // trimmed duration from end
  fadeInSec: number;
  fadeOutSec: number;
  crossfadeSec: number;
  gainDb: number;
  peaks: number[];
  isSilence?: boolean;
}

export interface TimelineMarker {
  id: string;
  timeSec: number;
  label: string;
  kind: 'scene' | 'cue' | 'note';
}

export interface TrackState {
  id: 'narration' | 'music' | 'sfx';
  name: string;
  volumeDb: number;
  muted: boolean;
  solo: boolean;
}

export interface ExportRecord {
  id: string;
  createdAt: string;
  filename: string;
  format: 'wav' | 'mp3' | 'flac' | 'aac' | 'ogg';
  sampleRate: number;
  bitDepth: number;
  scope: 'full' | 'scene' | 'segment' | 'stems';
  mastered: boolean;
  nleConvention: 'standard' | 'davinci' | 'premiere' | 'blender' | 'unreal';
  includeSubtitles: boolean;
}

export interface NarratorAssignment {
  speaker: string;
  voiceName: string;
  roleDescription: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  presetId: string;
  directionMode: DirectionMode;
  bypassDirector: boolean;
  ttsModel: TtsModelId;
  directorModel: DirectorModelId;
  maxSegmentWords: number;
  rawScript: string;
  scenes: ScriptScene[];
  segments: ScriptSegment[];
  voiceProfile: VoiceProfile;
  narrators: NarratorAssignment[];
  pronunciationDictionary: PronunciationEntry[];
  mastering: MasteringSettings;
  timelineClips: TimelineClip[];
  timelineMarkers: TimelineMarker[];
  tracks: TrackState[];
  exportHistory: ExportRecord[];
}

export interface ApiRequestLog {
  id: string;
  timestamp: string;
  endpoint: string;
  model: string;
  status: 'ok' | 'error' | 'rate_limited';
  httpStatus: number;
  latencyMs: number;
  estimatedChars: number;
  message?: string;
}

export interface ModelAvailability {
  id: string;
  label: string;
  role: 'tts' | 'director' | 'transcribe';
  available: boolean;
  tier: 'free-friendly';
  detail: string;
}

export interface RateLimitConfig {
  requestsPerMinute: number;
  maxRetries: number;
  initialBackoffMs: number;
  enableCache: boolean;
}

export interface AiAutoSetupResult {
  presetId: string;
  voiceName: string;
  accent: VoiceCharacteristics['accent'];
  primaryEmotion: EmotionId;
  hasRomanizedTelugu: boolean;
  reason: string;
}
