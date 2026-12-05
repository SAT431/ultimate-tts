import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  CinematicPreset,
  DirectorModelId,
  MasteringSettings,
  Project,
  TimelineClip,
  TtsModelId,
} from './src/types/studio';
import {
  clearAudioCache,
  deleteCustomPreset,
  deleteProject,
  getAudioCacheStats,
  getProject,
  getRateLimitConfig,
  listApiLogs,
  listCustomPresets,
  listProjects,
  resolveSafeAudioPath,
  resolveSafeExportPath,
  saveCustomPreset,
  saveProject,
  saveRateLimitConfig,
} from './server/db';
import {
  checkStudioModels,
  generateSpeechTts,
  inspectTakeQuality,
  optimizeTeluguPronunciation,
  runAiAutoSetup,
  runAiVoiceDirector,
} from './server/geminiService';
import {
  exportTimelineWithFfmpeg,
  normalizeUploadedAudio,
} from './server/audioProcessor';

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Studio health & dynamic Gemini model availability
  app.get('/api/studio/models', async (_req, res) => {
    try {
      const status = await checkStudioModels();
      const cache = getAudioCacheStats();
      const rateLimit = getRateLimitConfig();
      res.json({ ...status, cacheEntries: cache.entries, rateLimit });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect models.' });
    }
  });

  app.get('/api/studio/logs', (_req, res) => {
    res.json({
      logs: listApiLogs(80),
      cache: getAudioCacheStats(),
      rateLimit: getRateLimitConfig(),
    });
  });

  app.put('/api/studio/settings/rate-limit', (req, res) => {
    const saved = saveRateLimitConfig(req.body ?? {});
    res.json(saved);
  });

  app.delete('/api/studio/cache', (_req, res) => {
    const cleared = clearAudioCache();
    res.json({ cleared });
  });

  // Projects CRUD (SQLite backed)
  app.get('/api/projects', (_req, res) => {
    res.json(listProjects());
  });

  app.get('/api/projects/:id', (req, res) => {
    const project = getProject(req.params.id);
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json(project);
  });

  app.put('/api/projects/:id', (req, res) => {
    const body = req.body as Project;
    if (!body || typeof body.name !== 'string' || !body.id) {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }
    const saved = saveProject({ ...body, id: req.params.id });
    res.json(saved);
  });

  app.delete('/api/projects/:id', (req, res) => {
    const deleted = deleteProject(req.params.id);
    res.json({ deleted });
  });

  // Custom Presets CRUD
  app.get('/api/presets', (_req, res) => {
    res.json(listCustomPresets());
  });

  app.post('/api/presets', (req, res) => {
    const preset = req.body as CinematicPreset;
    if (!preset || !preset.id || !preset.name) {
      res.status(400).json({ error: 'Invalid preset payload.' });
      return;
    }
    res.json(saveCustomPreset(preset));
  });

  app.delete('/api/presets/:id', (req, res) => {
    res.json({ deleted: deleteCustomPreset(req.params.id) });
  });

  // Stage 1: AI Cinematic Voice Director
  app.post('/api/ai/direct', async (req, res) => {
    try {
      const { model, presetName, presetGuidance, segments } = req.body as {
        model: DirectorModelId;
        presetName: string;
        presetGuidance: string;
        segments: Array<{ id: string; sceneId: string; speaker: string; originalText: string }>;
      };
      if (!Array.isArray(segments) || segments.length === 0) {
        res.status(400).json({ error: 'At least one script segment is required for AI direction.' });
        return;
      }
      const directions = await runAiVoiceDirector({
        model,
        presetName: presetName || 'Documentary',
        presetGuidance: presetGuidance || '',
        segments: segments.slice(0, 60),
      });
      res.json({ directions });
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'AI direction failed.',
        isRateLimit: Boolean((err as { isRateLimit?: boolean }).isRateLimit),
      });
    }
  });

  // One-Click AI Auto-Setup (automatically picks best preset, voice, accent, and emotion)
  app.post('/api/ai/auto-setup', async (req, res) => {
    try {
      const { model, script, presets, voices } = req.body as {
        model: DirectorModelId;
        script: string;
        presets: Array<{ id: string; name: string; category: string; description: string }>;
        voices: Array<{ voiceName: string; gender: string; timbre: string; suitability: string[] }>;
      };
      if (!script || typeof script !== 'string' || !script.trim()) {
        res.status(400).json({ error: 'Please paste or write a script first so AI can pick the best style.' });
        return;
      }
      if (!Array.isArray(presets) || presets.length === 0 || !Array.isArray(voices) || voices.length === 0) {
        res.status(400).json({ error: 'Preset and voice catalogs are required for AI Auto-Setup.' });
        return;
      }
      const result = await runAiAutoSetup({
        model,
        script: script.slice(0, 6000),
        presets: presets.slice(0, 60),
        voices: voices.slice(0, 30),
      });
      res.json(result);
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'AI Auto-Setup failed.',
        isRateLimit: Boolean((err as { isRateLimit?: boolean }).isRateLimit),
      });
    }
  });

  // Romanized Telugu & Multilingual Pronunciation Optimizer
  app.post('/api/ai/pronunciation', async (req, res) => {
    try {
      const { model, text, language } = req.body as {
        model: DirectorModelId;
        text: string;
        language: string;
      };
      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'Text is required for pronunciation optimization.' });
        return;
      }
      const result = await optimizeTeluguPronunciation({
        model,
        text: text.slice(0, 6000),
        language: language || 'Telugu',
      });
      res.json(result);
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Pronunciation optimization failed.' });
    }
  });

  // Stage 2: AI Voice Actor TTS (Gemini 3.8 Flash TTS / Flash-Lite TTS)
  app.post('/api/tts/generate', async (req, res) => {
    try {
      const { model, text, voiceName, stylePrompt, speaker, bypassCache } = req.body as {
        model: TtsModelId;
        text: string;
        voiceName: string;
        stylePrompt: string;
        speaker?: string;
        bypassCache?: boolean;
      };
      if (!text || typeof text !== 'string') {
        res.status(400).json({ error: 'Spoken text is required for speech generation.' });
        return;
      }
      const generated = await generateSpeechTts({
        model,
        text: text.slice(0, 4000),
        voiceName: voiceName || 'Charon',
        stylePrompt: stylePrompt || '',
        speaker,
        bypassCache: Boolean(bypassCache),
      });
      res.json(generated);
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus || 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Speech generation failed.',
        isRateLimit: Boolean((err as { isRateLimit?: boolean }).isRateLimit),
      });
    }
  });

  // AI Voice Quality Inspector (Gemini 3.5 Transcribe + audio telemetry)
  app.post('/api/ai/inspect', async (req, res) => {
    try {
      const { audioFileId, expectedText, durationSec, targetWpm, peakDb, rmsDb } = req.body as {
        audioFileId: string;
        expectedText: string;
        durationSec: number;
        targetWpm: number;
        peakDb: number;
        rmsDb: number;
      };
      if (!audioFileId || !expectedText) {
        res.status(400).json({ error: 'audioFileId and expectedText are required.' });
        return;
      }
      const report = await inspectTakeQuality({
        audioFileId,
        expectedText,
        durationSec: Number(durationSec) || 1,
        targetWpm: Number(targetWpm) || 132,
        peakDb: Number(peakDb) || -6,
        rmsDb: Number(rmsDb) || -18,
      });
      res.json(report);
    } catch (err) {
      const status = (err as { httpStatus?: number }).httpStatus || 500;
      res.status(status).json({ error: err instanceof Error ? err.message : 'Quality inspection failed.' });
    }
  });

  // Upload local background music / SFX audio clip (base64 JSON payload)
  app.post('/api/audio/upload', async (req, res) => {
    try {
      const { dataBase64, extension } = req.body as { dataBase64: string; extension: string };
      if (!dataBase64 || typeof dataBase64 !== 'string') {
        res.status(400).json({ error: 'Missing audio data.' });
        return;
      }
      const buf = Buffer.from(dataBase64, 'base64');
      if (buf.length > 20 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio upload exceeds 20 MB limit.' });
        return;
      }
      const result = await normalizeUploadedAudio(buf, extension || 'wav');
      res.json({
        audioFileId: result.audioFileId,
        audioUrl: `/api/audio/${result.audioFileId}`,
        durationSec: result.analysis.durationSec,
        sampleRate: result.analysis.sampleRate,
        peaks: result.analysis.peaks,
        peakDb: result.analysis.peakDb,
        rmsDb: result.analysis.rmsDb,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Audio upload failed.' });
    }
  });

  // Stream stored local audio files cleanly
  app.get('/api/audio/:id', (req, res) => {
    const id = req.params.id.replace(/\.wav$/i, '');
    const safePath = resolveSafeAudioPath(`${id}.wav`);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Audio clip not found.' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(safePath);
  });

  // FFmpeg Multi-Format Mastering & Timeline Export
  app.post('/api/export/render', async (req, res) => {
    try {
      const { clips, mastering, format, sampleRate, bitDepth, mastered, outputFilename } = req.body as {
        clips: TimelineClip[];
        mastering: MasteringSettings;
        format: 'wav' | 'mp3' | 'flac' | 'aac' | 'ogg';
        sampleRate: number;
        bitDepth: 16 | 24;
        mastered: boolean;
        outputFilename: string;
      };
      const allowedFormats = new Set(['wav', 'mp3', 'flac', 'aac', 'ogg']);
      if (!allowedFormats.has(format)) {
        res.status(400).json({ error: 'Unsupported export format.' });
        return;
      }
      const result = await exportTimelineWithFfmpeg({
        clips: Array.isArray(clips) ? clips : [],
        mastering,
        format,
        sampleRate: Number(sampleRate) || 48000,
        bitDepth: bitDepth === 24 ? 24 : 16,
        mastered: Boolean(mastered),
        outputFilename: outputFilename || `export.${format}`,
      });
      res.json({
        exportFileId: result.exportFileId,
        downloadUrl: `/api/export/download/${result.exportFileId}?name=${encodeURIComponent(outputFilename || result.exportFileId)}`,
        nativeSourceRate: result.nativeSourceRate,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Export render failed.' });
    }
  });

  app.get('/api/export/download/:fileId', (req, res) => {
    const safePath = resolveSafeExportPath(req.params.fileId);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({ error: 'Export file not found.' });
      return;
    }
    const requestedName = String(req.query.name || req.params.fileId).replace(/[^a-zA-Z0-9._-]/g, '_');
    res.download(safePath, requestedName);
  });

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nebullyte Voice Studio server listening on http://localhost:${PORT}`);
  });
}

startServer();
