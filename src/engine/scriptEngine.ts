import type {
  EmotionId,
  ParsedInlineDirective,
  PronunciationEntry,
  QualityIssue,
  QualityReport,
  ScriptScene,
  ScriptSegment,
  SegmentDirection,
  TimelineClip,
  VoiceProfile,
} from '../types/studio';

const TAG_REGEX =
  /\[(emotion|speed|pause|whisper|emphasis|intensity|speaker)(?::([^\]]+))?\]/gi;

export interface ParsedScriptText {
  cleanText: string;
  directives: ParsedInlineDirective[];
  totalInlinePauseMs: number;
  detectedEmotion?: EmotionId;
  detectedSpeed?: string;
  detectedIntensity?: number;
  detectedSpeaker?: string;
  hasWhisper: boolean;
  hasEmphasis: boolean;
}

const VALID_EMOTIONS = new Set<string>([
  'neutral',
  'serious',
  'suspenseful',
  'mysterious',
  'terrifying',
  'angry',
  'sad',
  'emotional',
  'excited',
  'fearful',
  'confident',
  'authoritative',
  'cold',
  'dramatic',
  'whispering',
  'inspirational',
  'sarcastic',
  'investigative',
  'urgent',
  'calm',
]);

const EMOTION_ALIASES: Record<string, EmotionId> = {
  suspense: 'suspenseful',
  mystery: 'mysterious',
  terror: 'terrifying',
  horror: 'terrifying',
  anger: 'angry',
  fear: 'fearful',
  whisper: 'whispering',
  authority: 'authoritative',
  cold_emotionless: 'cold',
};

export function normalizeEmotion(raw: string): EmotionId | undefined {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (VALID_EMOTIONS.has(key)) return key as EmotionId;
  return EMOTION_ALIASES[key];
}

/**
 * Parses internal studio direction tags (e.g. [emotion:suspense], [pause:1500ms], [whisper])
 * and strips them completely from the spoken text so the narrator never reads them aloud.
 */
export function parseInlineDirectives(rawText: string): ParsedScriptText {
  const directives: ParsedInlineDirective[] = [];
  let totalInlinePauseMs = 0;
  let detectedEmotion: EmotionId | undefined;
  let detectedSpeed: string | undefined;
  let detectedIntensity: number | undefined;
  let detectedSpeaker: string | undefined;
  let hasWhisper = false;
  let hasEmphasis = false;

  const cleanText = rawText
    .replace(TAG_REGEX, (match, rawType: string, rawVal: string | undefined, offset: number) => {
      const type = rawType.toLowerCase() as ParsedInlineDirective['type'];
      const value = (rawVal ?? '').trim();
      directives.push({ type, value, rawTag: match, index: offset });

      if (type === 'pause') {
        const msMatch = value.match(/(\d+(?:\.\d+)?)\s*(ms|s)?/i);
        if (msMatch) {
          const num = parseFloat(msMatch[1]);
          const unit = (msMatch[2] || 'ms').toLowerCase();
          totalInlinePauseMs += unit === 's' ? Math.round(num * 1000) : Math.round(num);
        } else {
          totalInlinePauseMs += 750;
        }
      } else if (type === 'emotion') {
        const mapped = normalizeEmotion(value);
        if (mapped) detectedEmotion = mapped;
      } else if (type === 'speed' && value) {
        detectedSpeed = value.toLowerCase();
      } else if (type === 'intensity') {
        const parsed = parseInt(value, 10);
        if (!Number.isNaN(parsed)) {
          detectedIntensity = Math.max(0, Math.min(100, parsed));
        }
      } else if (type === 'whisper') {
        hasWhisper = true;
      } else if (type === 'emphasis') {
        hasEmphasis = true;
      } else if (type === 'speaker' && value) {
        detectedSpeaker = value;
      }
      return ' ';
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();

  return {
    cleanText,
    directives,
    totalInlinePauseMs,
    detectedEmotion,
    detectedSpeed,
    detectedIntensity,
    detectedSpeaker,
    hasWhisper,
    hasEmphasis,
  };
}

/**
 * Applies the pronunciation dictionary cleanly using word boundaries while keeping
 * original script untouched.
 */
export function applyPronunciationDictionary(
  text: string,
  dictionary: PronunciationEntry[]
): string {
  let result = text;
  const sorted = [...dictionary]
    .filter((entry) => entry.term.trim().length > 0 && entry.replacement.trim().length > 0)
    .sort((a, b) => b.term.length - a.term.length);

  for (const entry of sorted) {
    const escaped = entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'giu');
    result = result.replace(regex, entry.replacement);
  }
  return result;
}

/**
 * Updates a segment's originalText and automatically keeps pronunciationText
 * synchronized (stripping bracketed direction tags & applying the dictionary)
 * unless the user explicitly customized the pronunciation override.
 */
export function syncSegmentTextUpdate(
  segment: ScriptSegment,
  newOriginalText: string,
  dictionary: PronunciationEntry[]
): ScriptSegment {
  const parsed = parseInlineDirectives(newOriginalText);
  const speakerMatch = parsed.cleanText.match(/^([A-Z][a-zA-Z0-9 _-]{1,24}):\s+(.+)$/);
  const spokenWithoutSpeaker = speakerMatch ? speakerMatch[2].trim() : parsed.cleanText;
  const syncedPronunciation = applyPronunciationDictionary(spokenWithoutSpeaker, dictionary);
  const detectedLanguage =
    /[\u0C00-\u0C7F]/.test(newOriginalText) || detectRomanizedTelugu(newOriginalText)
      ? 'Telugu'
      : segment.language === 'Telugu'
        ? 'English'
        : segment.language;

  return {
    ...segment,
    originalText: newOriginalText,
    language: detectedLanguage,
    pronunciationText: segment.customPronunciation
      ? segment.pronunciationText
      : syncedPronunciation,
  };
}

const ROMANIZED_TELUGU_MARKERS = [
  'jarigina',
  'jarigindi',
  'charitra',
  'desha',
  'desham',
  'maripoindi',
  'chesaru',
  'chesindi',
  'chepparu',
  'katha',
  'roju',
  'ratri',
  'manishi',
  'prapancham',
  'teliyani',
  'nijam',
  'rahasyam',
  'yuddham',
  'bharatha',
  'mana',
  'kaani',
  'appudu',
  'ippudu',
  'ikkada',
  'akkada',
  'andaru',
  'evaru',
  'emiti',
  'enduku',
  'ela',
  'vachindi',
  'vellaru',
  'chusthe',
  'matram',
  'kosam',
  'gurinchi',
  'taruvatha',
  'mundu',
  'oka',
  'rendu',
];

/**
 * Heuristically detects Romanized Telugu (Telugu written in Latin letters) so
 * AI Auto-Produce can automatically trigger Telugu pronunciation conversion.
 */
export function detectRomanizedTelugu(text: string): boolean {
  const clean = parseInlineDirectives(text).cleanText.toLowerCase();
  if (!clean) return false;
  // Already contains native Telugu script
  if (/[\u0C00-\u0C7F]/.test(clean)) return false;
  const words = clean.replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  let hits = 0;
  for (const w of words) {
    if (ROMANIZED_TELUGU_MARKERS.includes(w)) {
      hits++;
      if (hits >= 2) return true;
    }
  }
  return false;
}

export interface ScriptMetrics {
  characters: number;
  words: number;
  sentences: number;
  estimatedDurationSec: number;
  explicitPauseSec: number;
}

export function computeScriptMetrics(rawScript: string, targetWpm = 132): ScriptMetrics {
  const parsed = parseInlineDirectives(rawScript);
  const clean = parsed.cleanText;
  const words = clean ? clean.split(/\s+/).filter(Boolean).length : 0;
  const sentences = clean
    ? clean.split(/(?<=[.!?।])\s+/).filter((s) => s.trim().length > 0).length
    : 0;
  const safeWpm = Math.max(70, Math.min(240, targetWpm));
  const speechSec = (words / safeWpm) * 60;
  const explicitPauseSec = parsed.totalInlinePauseMs / 1000;
  return {
    characters: clean.length,
    words,
    sentences,
    estimatedDurationSec: Math.round((speechSec + explicitPauseSec) * 10) / 10,
    explicitPauseSec: Math.round(explicitPauseSec * 10) / 10,
  };
}

/**
 * Splits a long-form documentary script into scenes and context-aware segments
 * without breaking mid-sentence.
 */
export function segmentScriptIntoScenes(
  rawScript: string,
  maxSegmentWords = 65,
  dictionary: PronunciationEntry[] = []
): { scenes: ScriptScene[]; segments: ScriptSegment[] } {
  const lines = rawScript.replace(/\r\n/g, '\n').split('\n');
  const scenes: ScriptScene[] = [];
  const segments: ScriptSegment[] = [];

  let currentScene: ScriptScene = {
    id: 'scene-1',
    title: 'Scene 1: Opening Narration',
    order: 0,
    moodSummary: 'Auto-detected scene from script',
  };
  let hasExplicitScene = false;
  let paragraphBuffer: string[] = [];

  const flushParagraph = () => {
    const paragraph = paragraphBuffer.join(' ').trim();
    paragraphBuffer = [];
    if (!paragraph) return;

    if (scenes.length === 0) {
      scenes.push(currentScene);
    }

    // Split long paragraphs by sentence boundaries so we never break a sentence
    const sentences = paragraph
      .split(/(?<=[.!?।])\s+(?=[A-Z0-9["'\u0C00-\u0C7F])/u)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks: string[] = [];
    let activeChunk = '';
    let activeWords = 0;

    for (const sentence of sentences) {
      const sentenceWords = parseInlineDirectives(sentence).cleanText.split(/\s+/).filter(Boolean).length;
      if (activeChunk && activeWords + sentenceWords > maxSegmentWords) {
        chunks.push(activeChunk.trim());
        activeChunk = sentence;
        activeWords = sentenceWords;
      } else {
        activeChunk = activeChunk ? `${activeChunk} ${sentence}` : sentence;
        activeWords += sentenceWords;
      }
    }
    if (activeChunk.trim()) {
      chunks.push(activeChunk.trim());
    }

    for (const chunk of chunks) {
      const parsed = parseInlineDirectives(chunk);
      const speakerMatch = parsed.cleanText.match(/^([A-Z][a-zA-Z0-9 _-]{1,24}):\s+(.+)$/);
      const speaker = parsed.detectedSpeaker || (speakerMatch ? speakerMatch[1].trim() : 'Narrator');
      const spokenWithoutSpeaker = speakerMatch ? speakerMatch[2].trim() : parsed.cleanText;
      const pronunciationText = applyPronunciationDictionary(spokenWithoutSpeaker, dictionary);

      const primaryEmotion: EmotionId =
        parsed.detectedEmotion ?? (parsed.hasWhisper ? 'whispering' : 'serious');
      const pacing: SegmentDirection['pacing'] =
        parsed.detectedSpeed === 'slow' || parsed.detectedSpeed === 'very-slow'
          ? 'slow'
          : parsed.detectedSpeed === 'fast' || parsed.detectedSpeed === 'urgent'
            ? 'urgent'
            : 'measured';

      const segIdx = segments.length;
      segments.push({
        id: `seg-${segIdx + 1}-${Date.now().toString(36).slice(-4)}`,
        sceneId: currentScene.id,
        order: segIdx,
        speaker,
        originalText: chunk,
        pronunciationText,
        language: /[\u0C00-\u0C7F]/.test(chunk) ? 'Telugu' : 'English',
        direction: {
          primaryEmotion,
          intensity: parsed.detectedIntensity ?? (parsed.hasEmphasis ? 80 : 65),
          pacing,
          emphasisWords: [],
          breathPoints: [],
          pauseBeforeMs: 200,
          pauseAfterMs: parsed.totalInlinePauseMs || 550,
          narrativeRole: segIdx === 0 ? 'hook' : 'setup',
          deliveryNote: parsed.hasWhisper
            ? 'Deliver in a hushed, close-mic whisper.'
            : 'Maintain smooth documentary continuity with natural breathing.',
          continuityNote: 'Auto-segmented from script.',
          stylePrompt: `${primaryEmotion} documentary narrator, ${pacing} pacing`,
        },
        takes: [],
        activeTakeId: null,
        status: 'idle',
      });
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const headingMatch = trimmed.match(/^(?:#{1,3}\s+|SCENE\s+\d+[:.\-\s]*)(.+)$/i);
    if (headingMatch) {
      flushParagraph();
      if (!hasExplicitScene && segments.length === 0) {
        currentScene = {
          id: 'scene-1',
          title: trimmed.replace(/^#{1,3}\s+/, '').trim(),
          order: 0,
          moodSummary: 'Scene section detected from script heading.',
        };
        scenes.push(currentScene);
      } else {
        const nextOrder = scenes.length;
        currentScene = {
          id: `scene-${nextOrder + 1}`,
          title: trimmed.replace(/^#{1,3}\s+/, '').trim(),
          order: nextOrder,
          moodSummary: 'Scene section detected from script heading.',
        };
        scenes.push(currentScene);
      }
      hasExplicitScene = true;
    } else if (trimmed === '') {
      flushParagraph();
    } else {
      paragraphBuffer.push(trimmed);
    }
  }
  flushParagraph();

  if (scenes.length === 0) {
    scenes.push(currentScene);
  }
  return { scenes, segments };
}

/**
 * Compiles a clean Gemini TTS `speechMetadata.style` prompt strictly from the
 * AI-direction controls, voice characteristics, emotions, intra-sentence arc,
 * and segment direction — never inventing unsupported API fields.
 */
export function compileTtsStyleDirective(
  profile: VoiceProfile,
  segment: ScriptSegment,
  presetGuidance?: string,
  prevText?: string,
  nextText?: string
): string {
  const c = profile.characteristics;
  const p = profile.performance;
  const d = segment.direction;
  const parsed = parseInlineDirectives(segment.originalText);

  const emotionBlend = profile.emotions
    .filter((e) => e.intensity > 0)
    .map((e) => `${e.emotion} (${e.intensity}%)`)
    .join(', ');

  const parts: string[] = [];

  if (c.customVoiceDesignPrompt.trim()) {
    parts.push(`Persona: ${c.customVoiceDesignPrompt.trim()}.`);
  } else {
    parts.push(
      `${c.age} ${c.gender} narrator with ${c.vocalTexture} texture, ${c.accent} accent` +
        `, deepness ${c.deepness}/100, warmth ${c.warmth}/100, resonance ${c.resonance}/100` +
        (c.roughness > 45 ? `, slight vocal grit (${c.roughness}/100)` : '') +
        (c.breathiness > 40 ? `, close-mic breathiness (${c.breathiness}/100)` : '') +
        `, authoritative delivery ${c.authoritativeDelivery}/100.`
    );
  }

  parts.push(
    `Primary acting direction: ${d.primaryEmotion}` +
      (d.secondaryEmotion ? ` blended with ${d.secondaryEmotion}` : '') +
      ` at intensity ${d.intensity}/100.`
  );

  if (emotionBlend) {
    parts.push(`Overall emotion palette: ${emotionBlend}.`);
  }

  if (profile.arc.enabled) {
    parts.push(
      `Intra-sentence emotional arc: begin ${profile.arc.openingEmotion}, gradually build into ${profile.arc.buildEmotion}, pause dramatically (~${profile.arc.dramaticPauseMs}ms), and deliver the closing words ${profile.arc.climaxEmotion}.`
    );
  }

  parts.push(
    `Pacing: ${d.pacing} (~${p.targetWpm} WPM, rhythm: ${p.speakingRhythm}), sentence endings: ${p.sentenceEnding}, articulation ${p.articulation}/100.`
  );

  if (parsed.hasWhisper || p.whispering >= 45) {
    parts.push('Deliver in a hushed, intimate whisper.');
  }
  if (parsed.hasEmphasis || d.emphasisWords.length > 0) {
    parts.push(
      d.emphasisWords.length > 0
        ? `Emphasize these key words: ${d.emphasisWords.join(', ')}.`
        : 'Apply strong dramatic emphasis to key phrases.'
    );
  }
  if (d.deliveryNote) {
    parts.push(`Director note: ${d.deliveryNote}`);
  }
  if (presetGuidance) {
    parts.push(`Genre standard: ${presetGuidance}`);
  }
  if (prevText || nextText) {
    parts.push(
      `Maintain seamless vocal continuity with adjacent narration (do NOT read context aloud).`
    );
  }

  return parts.join(' ');
}

/**
 * Formats seconds into SRT timestamp HH:MM:SS,mmm or VTT timestamp HH:MM:SS.mmm
 */
export function formatSubtitleTimestamp(seconds: number, format: 'srt' | 'vtt'): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const sep = format === 'srt' ? ',' : '.';
  return (
    String(hrs).padStart(2, '0') +
    ':' +
    String(mins).padStart(2, '0') +
    ':' +
    String(secs).padStart(2, '0') +
    sep +
    String(ms % 1000).padStart(3, '0')
  );
}

export function generateSubtitlesFromTimeline(
  clips: TimelineClip[],
  segments: ScriptSegment[],
  format: 'srt' | 'vtt'
): string {
  const narrationClips = clips
    .filter((c) => c.trackId === 'narration' && !c.isSilence)
    .sort((a, b) => a.startSec - b.startSec);

  const segMap = new Map(segments.map((s) => [s.id, s]));
  const lines: string[] = [];

  if (format === 'vtt') {
    lines.push('WEBVTT', '');
  }

  narrationClips.forEach((clip, idx) => {
    const seg = clip.segmentId ? segMap.get(clip.segmentId) : undefined;
    const text = seg ? parseInlineDirectives(seg.originalText).cleanText : clip.name;
    const effectiveDur = Math.max(0.2, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
    const start = formatSubtitleTimestamp(clip.startSec, format);
    const end = formatSubtitleTimestamp(clip.startSec + effectiveDur, format);
    if (format === 'srt') {
      lines.push(String(idx + 1));
    }
    lines.push(`${start} --> ${end}`);
    lines.push(text);
    lines.push('');
  });

  return lines.join('\n').trim() + '\n';
}

export function parseSrtContent(srtText: string): string {
  const blocks = srtText.replace(/\r\n/g, '\n').split(/\n{2,}/);
  const paragraphs: string[] = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const textLines = lines.filter(
      (line) => !/^\d+$/.test(line) && !/^\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->/.test(line)
    );
    if (textLines.length > 0) {
      paragraphs.push(textLines.join(' ').replace(/<[^>]+>/g, ''));
    }
  }
  return paragraphs.join('\n\n');
}

export function formatNleExportFilename(
  projectName: string,
  convention: 'standard' | 'davinci' | 'premiere' | 'blender' | 'unreal',
  scopeLabel: string,
  format: string,
  mastered: boolean
): string {
  const slug = projectName
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 32) || 'NebullyteProject';
  const scopeSlug = scopeLabel.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Master';
  const stage = mastered ? 'MASTER' : 'RAW';

  switch (convention) {
    case 'davinci':
      return `VO_${slug}_${scopeSlug}_${stage}_24bit.${format}`;
    case 'premiere':
      return `${slug}_VO_${scopeSlug}_${stage}.${format}`;
    case 'blender':
      return `seq_audio_${slug.toLowerCase()}_${scopeSlug.toLowerCase()}_${stage.toLowerCase()}.${format}`;
    case 'unreal':
      return `A_VO_${slug}_${scopeSlug}_${stage}.${format}`;
    default:
      return `${slug}_${scopeSlug}_${stage}.${format}`;
  }
}

/**
 * Compares generated transcript and audio telemetry against the intended script text
 * for the AI Voice Quality Inspector.
 */
export function evaluateQualityInspection(
  expectedText: string,
  transcript: string,
  durationSec: number,
  targetWpm: number,
  peakDb: number,
  rmsDb: number
): QualityReport {
  const tokenize = (s: string) =>
    parseInlineDirectives(s)
      .cleanText.toLowerCase()
      .replace(/[^\p{L}\p{N}\s']/gu, ' ')
      .split(/\s+/)
      .filter(Boolean);

  const expectedTokens = tokenize(expectedText);
  const actualTokens = tokenize(transcript);
  const issues: QualityIssue[] = [];

  const actualCounts = new Map<string, number>();
  for (const w of actualTokens) {
    actualCounts.set(w, (actualCounts.get(w) ?? 0) + 1);
  }

  let matched = 0;
  const missingWords: string[] = [];
  const tempCounts = new Map(actualCounts);
  for (const w of expectedTokens) {
    const c = tempCounts.get(w) ?? 0;
    if (c > 0) {
      matched++;
      tempCounts.set(w, c - 1);
    } else {
      missingWords.push(w);
    }
  }

  const wordMatchPercent =
    expectedTokens.length === 0
      ? 100
      : Math.round((matched / expectedTokens.length) * 100);

  if (missingWords.length > 0) {
    issues.push({
      type: 'missing_word',
      severity: missingWords.length > 2 ? 'high' : 'medium',
      message: `Missing or altered words detected: ${missingWords.slice(0, 6).join(', ')}`,
      suggestion: 'Regenerate this take or adjust the pronunciation text for unclear terms.',
    });
  }

  // Detect immediate repeated words in transcript
  const repeated: string[] = [];
  for (let i = 1; i < actualTokens.length; i++) {
    if (actualTokens[i] === actualTokens[i - 1] && actualTokens[i].length > 2) {
      repeated.push(actualTokens[i]);
    }
  }
  if (repeated.length > 0) {
    issues.push({
      type: 'repeated_word',
      severity: 'medium',
      message: `Repeated word detected: "${repeated[0]}"`,
      suggestion: 'Generate an alternate take (Take B/C) to eliminate the stutter.',
    });
  }

  if (wordMatchPercent < 82) {
    issues.push({
      type: 'script_drift',
      severity: 'high',
      message: `Narration accuracy is ${wordMatchPercent}%, indicating drift from original script.`,
      suggestion: 'Review pronunciation dictionary or shorten segment length and regenerate.',
    });
  }

  const measuredWpm =
    durationSec > 0.2 ? Math.round((actualTokens.length / durationSec) * 60) : targetWpm;

  if (Math.abs(measuredWpm - targetWpm) > 42 && actualTokens.length >= 6) {
    issues.push({
      type: 'unexpected_speed',
      severity: 'low',
      message: `Measured pace (${measuredWpm} WPM) differs from target (${targetWpm} WPM).`,
      suggestion: 'Adjust speaking speed or use non-destructive speed DSP on the timeline.',
    });
  }

  if (peakDb > -0.3) {
    issues.push({
      type: 'clipping',
      severity: 'high',
      message: `Peak level reached ${peakDb.toFixed(1)} dBFS (potential digital clipping).`,
      suggestion: 'Enable Cinematic Master true-peak limiter or reduce clip gain.',
    });
  }

  if (rmsDb < -34) {
    issues.push({
      type: 'low_volume',
      severity: 'medium',
      message: `RMS loudness is low (${rmsDb.toFixed(1)} dBFS).`,
      suggestion: 'Enable loudness normalization (-14 or -16 LUFS) in Mastering DSP.',
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    transcript,
    wordMatchPercent,
    measuredWpm,
    peakDb,
    rmsDb,
    issues,
    approved: issues.filter((i) => i.severity === 'high').length === 0,
  };
}
