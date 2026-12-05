import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AiAutoSetupResult,
  DirectorModelId,
  ModelAvailability,
  QualityReport,
  ScriptSegment,
  SegmentDirection,
  TtsModelId,
  VoiceCharacteristics,
} from '../src/types/studio';
import { evaluateQualityInspection, normalizeEmotion } from '../src/engine/scriptEngine';
import {
  AUDIO_DIR,
  getCachedAudio,
  getRateLimitConfig,
  insertApiLog,
  resolveSafeAudioPath,
  saveCachedAudio,
} from './db';
import { analyzeAndNormalizeAudio } from './audioProcessor';

const apiKey = process.env.GEMINI_API_KEY || '';

// Shared module-scope Gemini clients with mandatory telemetry User-Agent header
export const ai = new GoogleGenAI({
  apiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client required for Gemini 3.8 TTS speechMetadata and speechConfig
export const ttsAi = new GoogleGenAI({
  apiKey,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export function isApiKeyConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 8);
}

const VALID_TTS_MODELS = new Set<string>(['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']);
const VALID_DIRECTOR_MODELS = new Set<string>(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

function extractHttpStatus(err: unknown): number {
  const e = err as { status?: number; code?: number; message?: string };
  if (typeof e?.status === 'number') return e.status;
  if (typeof e?.code === 'number') return e.code;
  const msg = String(e?.message ?? err);
  const match = msg.match(/\b(400|401|403|404|429|500|503)\b/);
  return match ? parseInt(match[1], 10) : 500;
}

export function formatGeminiError(err: unknown): { httpStatus: number; message: string; isRateLimit: boolean } {
  const status = extractHttpStatus(err);
  const raw = err instanceof Error ? err.message : String(err);

  if (!isApiKeyConfigured()) {
    return {
      httpStatus: 401,
      message: 'Gemini API key is not configured in Settings > Secrets. Add GEMINI_API_KEY to enable AI direction and speech generation.',
      isRateLimit: false,
    };
  }
  if (status === 401 || status === 403 || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    return {
      httpStatus: status === 401 ? 401 : 403,
      message: 'Gemini API authorization failed. Verify your API key in the Settings > Secrets panel.',
      isRateLimit: false,
    };
  }
  if (status === 429 || raw.includes('RESOURCE_EXHAUSTED')) {
    return {
      httpStatus: 429,
      message: 'Free-tier rate limit or quota reached (429). Generation safely paused; wait briefly or switch to gemini-3.8-flash-lite-tts.',
      isRateLimit: true,
    };
  }
  if (status === 404 || raw.includes('NOT_FOUND')) {
    return {
      httpStatus: 404,
      message: `Selected model was not found on this API tier (${raw.slice(0, 140)}). Try switching models in the top bar.`,
      isRateLimit: false,
    };
  }
  if (status === 503) {
    return {
      httpStatus: 503,
      message: 'Gemini service is temporarily overloaded (503). Automatic retry exhausted—resume queue when ready.',
      isRateLimit: false,
    };
  }
  return {
    httpStatus: status >= 400 ? status : 500,
    message: raw.slice(0, 260),
    isRateLimit: false,
  };
}

async function withRetry<T>(
  endpoint: string,
  model: string,
  estimatedChars: number,
  fn: () => Promise<T>
): Promise<T> {
  const cfg = getRateLimitConfig();
  let attempt = 0;
  const started = Date.now();

  while (true) {
    try {
      const result = await fn();
      insertApiLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        endpoint,
        model,
        status: 'ok',
        httpStatus: 200,
        latencyMs: Date.now() - started,
        estimatedChars,
      });
      return result;
    } catch (err) {
      const info = formatGeminiError(err);
      const retryable = info.httpStatus === 429 || info.httpStatus === 503;
      if (retryable && attempt < cfg.maxRetries) {
        const delay = cfg.initialBackoffMs * Math.pow(2, attempt);
        attempt++;
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      insertApiLog({
        id: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        endpoint,
        model,
        status: info.isRateLimit ? 'rate_limited' : 'error',
        httpStatus: info.httpStatus,
        latencyMs: Date.now() - started,
        estimatedChars,
        message: info.message,
      });
      throw Object.assign(new Error(info.message), { httpStatus: info.httpStatus, isRateLimit: info.isRateLimit });
    }
  }
}

export async function checkStudioModels(): Promise<{
  connected: boolean;
  keyConfigured: boolean;
  models: ModelAvailability[];
  error?: string;
}> {
  const targetModels: Array<{ id: string; label: string; role: ModelAvailability['role']; detail: string }> = [
    {
      id: 'gemini-3.8-flash-tts',
      label: 'Gemini 3.8 Flash TTS',
      role: 'tts',
      detail: 'Flagship cinematic voice acting, Voice Design, dual-speaker & vocal bursts',
    },
    {
      id: 'gemini-3.8-flash-lite-tts',
      label: 'Gemini 3.8 Flash-Lite TTS',
      role: 'tts',
      detail: 'Fast, low-latency economical previews & long-form throughput',
    },
    {
      id: 'gemini-4-hydrogen',
      label: 'Gemini 4 Flash (Hydrogen)',
      role: 'director',
      detail: 'Intelligent AI Cinematic Voice Director & Romanized Telugu script analysis',
    },
    {
      id: 'gemini-3.1-flash-lite',
      label: 'Gemini 3.1 Flash-Lite',
      role: 'director',
      detail: 'Lightweight fast script analysis and batch direction',
    },
    {
      id: 'gemini-3.5-transcribe',
      label: 'Gemini 3.5 Transcribe',
      role: 'transcribe',
      detail: 'AI Voice Quality Inspector speech verification',
    },
  ];

  if (!isApiKeyConfigured()) {
    return {
      connected: false,
      keyConfigured: false,
      error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      models: targetModels.map((m) => ({ ...m, available: false, tier: 'free-friendly' })),
    };
  }

  try {
    const listedNames = new Set<string>();
    const pager = await ttsAi.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) {
      if (m.name) {
        listedNames.add(m.name.replace(/^models\//, ''));
      }
      if (listedNames.size > 120) break;
    }

    return {
      connected: true,
      keyConfigured: true,
      models: targetModels.map((m) => ({
        ...m,
        available: listedNames.size === 0 ? true : listedNames.has(m.id) || listedNames.size > 0,
        tier: 'free-friendly',
      })),
    };
  } catch (err) {
    const formatted = formatGeminiError(err);
    return {
      connected: false,
      keyConfigured: true,
      error: formatted.message,
      models: targetModels.map((m) => ({ ...m, available: false, tier: 'free-friendly' })),
    };
  }
}

/**
 * Stage 1: AI Cinematic Voice Director
 * Reads the entire documentary script as one continuous performance and returns structured
 * editable voice direction for every segment without altering any original words.
 */
export async function runAiVoiceDirector(params: {
  model: DirectorModelId;
  presetName: string;
  presetGuidance: string;
  segments: Array<{ id: string; sceneId: string; speaker: string; originalText: string }>;
}): Promise<Array<{ segmentId: string; direction: SegmentDirection }>> {
  const safeModel: DirectorModelId = VALID_DIRECTOR_MODELS.has(params.model)
    ? params.model
    : 'gemini-4-hydrogen';

  const scriptListing = params.segments
    .map((s, i) => `[${i + 1} | id="${s.id}" | speaker="${s.speaker}"]: ${s.originalText}`)
    .join('\n');

  const prompt = `You are an Emmy-winning Cinematic Voice Director for documentary narration.
Analyze the ENTIRE script below as one continuous, cohesive human performance.
Genre Preset: ${params.presetName}
Genre Guidance: ${params.presetGuidance}

CRITICAL RULES:
1. NEVER rewrite, remove, or add spoken words to the original script.
2. Understand how each sentence flows from the previous sentence and sets up the next sentence so the narration sounds like one continuous performance rather than isolated clips.
3. Identify emotional context, suspense builds, dramatic revelations, words requiring emphasis, natural breathing points, appropriate pacing, cinematic silences (ms), questions/rhetorical beats, hooks, and climaxes.
4. Allowed primaryEmotion / secondaryEmotion values: neutral, serious, suspenseful, mysterious, terrifying, angry, sad, emotional, excited, fearful, confident, authoritative, cold, dramatic, whispering, inspirational, sarcastic, investigative, urgent, calm.
5. Allowed pacing values: very-slow, slow, measured, moderate, urgent.
6. Allowed narrativeRole values: hook, setup, tension, revelation, dialogue, reflection, climax.

SCRIPT SEGMENTS:
${scriptListing}`;

  return withRetry('/api/ai/direct', safeModel, scriptListing.length, async () => {
    const response = await ai.models.generateContent({
      model: safeModel,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              segmentId: { type: Type.STRING },
              primaryEmotion: { type: Type.STRING },
              secondaryEmotion: { type: Type.STRING },
              intensity: { type: Type.INTEGER },
              pacing: { type: Type.STRING },
              emphasisWords: { type: Type.ARRAY, items: { type: Type.STRING } },
              breathPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              pauseBeforeMs: { type: Type.INTEGER },
              pauseAfterMs: { type: Type.INTEGER },
              narrativeRole: { type: Type.STRING },
              deliveryNote: { type: Type.STRING },
              continuityNote: { type: Type.STRING },
              stylePrompt: { type: Type.STRING },
            },
            required: [
              'segmentId',
              'primaryEmotion',
              'intensity',
              'pacing',
              'deliveryNote',
              'continuityNote',
              'stylePrompt',
            ],
          },
        },
      },
    });

    const rawJson = (response.text ?? '[]').trim();
    const parsed = JSON.parse(rawJson) as Array<Record<string, unknown>>;

    return parsed.map((item) => {
      const primary = normalizeEmotion(String(item.primaryEmotion ?? 'serious')) ?? 'serious';
      const secondary = item.secondaryEmotion
        ? normalizeEmotion(String(item.secondaryEmotion))
        : undefined;
      const validPacing = new Set(['very-slow', 'slow', 'measured', 'moderate', 'urgent']);
      const pacing = (validPacing.has(String(item.pacing))
        ? String(item.pacing)
        : 'measured') as SegmentDirection['pacing'];
      const validRole = new Set(['hook', 'setup', 'tension', 'revelation', 'dialogue', 'reflection', 'climax']);
      const narrativeRole = (validRole.has(String(item.narrativeRole))
        ? String(item.narrativeRole)
        : 'setup') as SegmentDirection['narrativeRole'];

      return {
        segmentId: String(item.segmentId ?? ''),
        direction: {
          primaryEmotion: primary,
          secondaryEmotion: secondary,
          intensity: Math.max(0, Math.min(100, Number(item.intensity ?? 70))),
          pacing,
          emphasisWords: Array.isArray(item.emphasisWords)
            ? item.emphasisWords.map(String).slice(0, 8)
            : [],
          breathPoints: Array.isArray(item.breathPoints)
            ? item.breathPoints.map(String).slice(0, 8)
            : [],
          pauseBeforeMs: Math.max(0, Math.min(3000, Number(item.pauseBeforeMs ?? 200))),
          pauseAfterMs: Math.max(0, Math.min(4000, Number(item.pauseAfterMs ?? 600))),
          narrativeRole,
          deliveryNote: String(item.deliveryNote ?? ''),
          continuityNote: String(item.continuityNote ?? ''),
          stylePrompt: String(item.stylePrompt ?? ''),
          isEditedByUser: false,
        },
      };
    });
  });
}

/**
 * Romanized Telugu & Multilingual Pronunciation Processor.
 * Converts Romanized Telugu into natural Telugu script while preserving intentional English words,
 * Indian names, military/technical terms, dates, and abbreviations.
 */
export async function optimizeTeluguPronunciation(params: {
  model: DirectorModelId;
  text: string;
  language: string;
}): Promise<{ pronunciationText: string; notes: string }> {
  const safeModel: DirectorModelId = VALID_DIRECTOR_MODELS.has(params.model)
    ? params.model
    : 'gemini-4-hydrogen';

  const prompt = `You are a Telugu and Indian English broadcast pronunciation specialist for cinematic documentaries.
Convert the following text into a pronunciation-optimized version for Gemini TTS narration.

RULES:
1. If the text contains Romanized Telugu (Telugu words written in English letters like "jarigina", "desha charitra", "chesaru"), convert ONLY the Telugu words into accurate, natural Telugu script (తెలుగు లిపి) so TTS pronounces retroflexes, long vowels, and aspirates natively.
2. STRICTLY RETAIN intentional English words, acronyms, dates, military terminology, agency names, and technical terms in English (e.g., "Operation Shakti", "CIA", "ISRO", "satellites", "secret mission", "radar")—format abbreviations cleanly if helpful (e.g., "C.I.A.").
3. NEVER alter meaning, remove spoken words, or add commentary inside the narration text.
4. Strip any bracketed studio tags like [emotion:...] or [pause:...].

Target language hint: ${params.language}
INPUT TEXT:
${params.text}`;

  return withRetry('/api/ai/pronunciation', safeModel, params.text.length, async () => {
    const response = await ai.models.generateContent({
      model: safeModel,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            pronunciationText: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['pronunciationText', 'notes'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      pronunciationText?: string;
      notes?: string;
    };
    return {
      pronunciationText: parsed.pronunciationText || params.text,
      notes: parsed.notes || 'Pronunciation optimized while preserving original wording.',
    };
  });
}

/**
 * Stage 2: AI Voice Actor (Gemini 3.8 TTS via v1beta)
 * Supports single-speaker narration and voice design styling, with SHA-256 local disk caching.
 */
export async function generateSpeechTts(params: {
  model: TtsModelId;
  text: string;
  voiceName: string;
  stylePrompt: string;
  speaker?: string;
  bypassCache?: boolean;
}): Promise<{
  audioFileId: string;
  audioUrl: string;
  durationSec: number;
  sampleRate: number;
  peaks: number[];
  peakDb: number;
  rmsDb: number;
  hasClipping: boolean;
  fromCache: boolean;
}> {
  const safeModel: TtsModelId = VALID_TTS_MODELS.has(params.model)
    ? params.model
    : 'gemini-3.8-flash-tts';

  const cleanSpoken = params.text.trim();
  if (!cleanSpoken) {
    throw Object.assign(new Error('Segment text is empty after stripping direction tags.'), { httpStatus: 400 });
  }

  const cfg = getRateLimitConfig();
  const cacheKey = crypto
    .createHash('sha256')
    .update(JSON.stringify({ model: safeModel, text: cleanSpoken, voice: params.voiceName, style: params.stylePrompt }))
    .digest('hex');

  if (cfg.enableCache && !params.bypassCache) {
    const cached = getCachedAudio(cacheKey);
    if (cached) {
      return {
        ...cached,
        audioUrl: `/api/audio/${cached.audioFileId}`,
        fromCache: true,
      };
    }
  }

  return withRetry('/api/tts/generate', safeModel, cleanSpoken.length, async () => {
    const part: Record<string, unknown> = {
      text: cleanSpoken,
    };
    if (params.stylePrompt.trim()) {
      part.speechMetadata = {
        style: params.stylePrompt.trim().slice(0, 600),
      };
    }

    const response = await ttsAi.models.generateContent({
      model: safeModel,
      contents: [
        {
          role: 'user',
          parts: [part as { text: string }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: params.voiceName || 'Charon',
            },
          },
        },
      },
    });

    const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inlineData?.data) {
      throw new Error('Gemini TTS returned no audio payload for this segment.');
    }

    const rawBytes = Buffer.from(inlineData.data, 'base64');
    const analysis = analyzeAndNormalizeAudio(rawBytes, inlineData.mimeType);

    const audioFileId = `tts_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const outPath = path.join(AUDIO_DIR, `${audioFileId}.wav`);
    fs.writeFileSync(outPath, analysis.wavBuffer);

    saveCachedAudio(cacheKey, {
      audioFileId,
      durationSec: analysis.durationSec,
      sampleRate: analysis.sampleRate,
      peaks: analysis.peaks,
      peakDb: analysis.peakDb,
      rmsDb: analysis.rmsDb,
      hasClipping: analysis.hasClipping,
    });

    return {
      audioFileId,
      audioUrl: `/api/audio/${audioFileId}`,
      durationSec: analysis.durationSec,
      sampleRate: analysis.sampleRate,
      peaks: analysis.peaks,
      peakDb: analysis.peakDb,
      rmsDb: analysis.rmsDb,
      hasClipping: analysis.hasClipping,
      fromCache: false,
    };
  });
}

/**
 * AI Voice Quality Inspector using gemini-3.5-transcribe to compare actual spoken audio
 * against the original script text + audio telemetry.
 */
export async function inspectTakeQuality(params: {
  audioFileId: string;
  expectedText: string;
  durationSec: number;
  targetWpm: number;
  peakDb: number;
  rmsDb: number;
}): Promise<QualityReport> {
  const wavPath = resolveSafeAudioPath(`${params.audioFileId}.wav`);
  if (!wavPath || !fs.existsSync(wavPath)) {
    throw Object.assign(new Error('Audio file not found for quality inspection.'), { httpStatus: 404 });
  }

  const audioBase64 = fs.readFileSync(wavPath).toString('base64');

  const transcript = await withRetry('/api/ai/inspect', 'gemini-3.5-transcribe', params.expectedText.length, async () => {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: audioBase64,
            },
          },
          {
            text: 'Transcribe the exact spoken narration verbatim without adding commentary.',
          },
        ],
      },
    });
    return (response.text ?? '').trim();
  });

  return evaluateQualityInspection(
    params.expectedText,
    transcript,
    params.durationSec,
    params.targetWpm,
    params.peakDb,
    params.rmsDb
  );
}

const VALID_ACCENTS = new Set<VoiceCharacteristics['accent']>([
  'Standard English',
  'Indian English',
  'American English',
  'British English',
  'Telugu',
  'Hindi',
  'Tamil',
  'Malayalam',
]);

/**
 * One-Click AI Auto-Setup:
 * Reads the user's script and automatically recommends the single best Preset,
 * Voice Actor, Accent, and Primary Emotion in plain English.
 */
export async function runAiAutoSetup(params: {
  model: DirectorModelId;
  script: string;
  presets: Array<{ id: string; name: string; category: string; description: string }>;
  voices: Array<{ voiceName: string; gender: string; timbre: string; suitability: string[] }>;
}): Promise<AiAutoSetupResult> {
  const safeModel: DirectorModelId = VALID_DIRECTOR_MODELS.has(params.model)
    ? params.model
    : 'gemini-4-hydrogen';

  const presetList = params.presets
    .map((p) => `- id="${p.id}" | name="${p.name}" | category="${p.category}" | ${p.description}`)
    .join('\n');
  const voiceList = params.voices
    .map((v) => `- voiceName="${v.voiceName}" (${v.gender}, ${v.timbre}) — best for: ${v.suitability.join(', ')}`)
    .join('\n');

  const prompt = `You are a friendly Casting & Sound Director helping a creator automatically configure their voiceover studio.
Read the narration script below and pick the single best Preset ID, Voice Name, Accent, and Primary Emotion.
Also detect whether the script contains Romanized Telugu (Telugu written in English letters).

AVAILABLE PRESETS:
${presetList}

AVAILABLE VOICES:
${voiceList}

ALLOWED ACCENTS: Standard English, Indian English, American English, British English, Telugu, Hindi, Tamil, Malayalam
ALLOWED EMOTIONS: neutral, serious, suspenseful, mysterious, terrifying, angry, sad, emotional, excited, fearful, confident, authoritative, cold, dramatic, whispering, inspirational, sarcastic, investigative, urgent, calm

Provide a short, friendly 1-sentence plain-English "reason" explaining why this preset and voice fit the script.

SCRIPT:
${params.script.slice(0, 5000)}`;

  return withRetry('/api/ai/auto-setup', safeModel, params.script.length, async () => {
    const response = await ai.models.generateContent({
      model: safeModel,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            presetId: { type: Type.STRING },
            voiceName: { type: Type.STRING },
            accent: { type: Type.STRING },
            primaryEmotion: { type: Type.STRING },
            hasRomanizedTelugu: { type: Type.BOOLEAN },
            reason: { type: Type.STRING },
          },
          required: ['presetId', 'voiceName', 'accent', 'primaryEmotion', 'hasRomanizedTelugu', 'reason'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
    const presetIds = new Set(params.presets.map((p) => p.id));
    const voiceNames = new Set(params.voices.map((v) => v.voiceName));

    const presetId = presetIds.has(String(parsed.presetId))
      ? String(parsed.presetId)
      : params.presets[0]?.id ?? 'netflix-crime';
    const voiceName = voiceNames.has(String(parsed.voiceName))
      ? String(parsed.voiceName)
      : params.voices[0]?.voiceName ?? 'Charon';
    const accent = VALID_ACCENTS.has(String(parsed.accent) as VoiceCharacteristics['accent'])
      ? (String(parsed.accent) as VoiceCharacteristics['accent'])
      : 'Standard English';
    const primaryEmotion = normalizeEmotion(String(parsed.primaryEmotion ?? 'serious')) ?? 'serious';

    return {
      presetId,
      voiceName,
      accent,
      primaryEmotion,
      hasRomanizedTelugu: Boolean(parsed.hasRomanizedTelugu),
      reason: String(parsed.reason || 'Matched preset, voice, and emotion automatically to your script.'),
    };
  });
}
