import type {
  AiAutoSetupResult,
  ApiRequestLog,
  CinematicPreset,
  DirectorModelId,
  MasteringSettings,
  ModelAvailability,
  Project,
  QualityReport,
  RateLimitConfig,
  SegmentDirection,
  TimelineClip,
  TtsModelId,
} from '../types/studio';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const err = new Error(String(data.error || `Request failed (${res.status})`)) as Error & {
      httpStatus?: number;
      isRateLimit?: boolean;
    };
    err.httpStatus = res.status;
    err.isRateLimit = Boolean(data.isRateLimit || res.status === 429);
    throw err;
  }
  return data as T;
}

export const studioApi = {
  getModelsStatus: () =>
    requestJson<{
      connected: boolean;
      keyConfigured: boolean;
      models: ModelAvailability[];
      error?: string;
      cacheEntries: number;
      rateLimit: RateLimitConfig;
    }>('/api/studio/models'),

  getLogs: () =>
    requestJson<{
      logs: ApiRequestLog[];
      cache: { entries: number };
      rateLimit: RateLimitConfig;
    }>('/api/studio/logs'),

  saveRateLimitConfig: (config: Partial<RateLimitConfig>) =>
    requestJson<RateLimitConfig>('/api/studio/settings/rate-limit', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),

  clearAudioCache: () =>
    requestJson<{ cleared: number }>('/api/studio/cache', {
      method: 'DELETE',
    }),

  listProjects: () => requestJson<Project[]>('/api/projects'),

  saveProject: (project: Project) =>
    requestJson<Project>(`/api/projects/${encodeURIComponent(project.id)}`, {
      method: 'PUT',
      body: JSON.stringify(project),
    }),

  deleteProject: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listCustomPresets: () => requestJson<CinematicPreset[]>('/api/presets'),

  saveCustomPreset: (preset: CinematicPreset) =>
    requestJson<CinematicPreset>('/api/presets', {
      method: 'POST',
      body: JSON.stringify(preset),
    }),

  deleteCustomPreset: (id: string) =>
    requestJson<{ deleted: boolean }>(`/api/presets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  directScript: (payload: {
    model: DirectorModelId;
    presetName: string;
    presetGuidance: string;
    segments: Array<{ id: string; sceneId: string; speaker: string; originalText: string }>;
  }) =>
    requestJson<{ directions: Array<{ segmentId: string; direction: SegmentDirection }> }>(
      '/api/ai/direct',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  autoSetup: (payload: {
    model: DirectorModelId;
    script: string;
    presets: Array<{ id: string; name: string; category: string; description: string }>;
    voices: Array<{ voiceName: string; gender: string; timbre: string; suitability: string[] }>;
  }) =>
    requestJson<AiAutoSetupResult>('/api/ai/auto-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  optimizePronunciation: (payload: {
    model: DirectorModelId;
    text: string;
    language: string;
  }) =>
    requestJson<{ pronunciationText: string; notes: string }>('/api/ai/pronunciation', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  generateTts: (payload: {
    model: TtsModelId;
    text: string;
    voiceName: string;
    stylePrompt: string;
    speaker?: string;
    bypassCache?: boolean;
  }) =>
    requestJson<{
      audioFileId: string;
      audioUrl: string;
      durationSec: number;
      sampleRate: number;
      peaks: number[];
      peakDb: number;
      rmsDb: number;
      hasClipping: boolean;
      fromCache: boolean;
    }>('/api/tts/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  inspectQuality: (payload: {
    audioFileId: string;
    expectedText: string;
    durationSec: number;
    targetWpm: number;
    peakDb: number;
    rmsDb: number;
  }) =>
    requestJson<QualityReport>('/api/ai/inspect', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadAudioClip: (dataBase64: string, extension: string) =>
    requestJson<{
      audioFileId: string;
      audioUrl: string;
      durationSec: number;
      sampleRate: number;
      peaks: number[];
      peakDb: number;
      rmsDb: number;
    }>('/api/audio/upload', {
      method: 'POST',
      body: JSON.stringify({ dataBase64, extension }),
    }),

  renderExport: (payload: {
    clips: TimelineClip[];
    mastering: MasteringSettings;
    format: 'wav' | 'mp3' | 'flac' | 'aac' | 'ogg';
    sampleRate: number;
    bitDepth: 16 | 24;
    mastered: boolean;
    outputFilename: string;
  }) =>
    requestJson<{
      exportFileId: string;
      downloadUrl: string;
      nativeSourceRate: number;
    }>('/api/export/render', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};
