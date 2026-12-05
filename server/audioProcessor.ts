import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { MasteringSettings, TimelineClip } from '../src/types/studio';
import { AUDIO_DIR, EXPORT_DIR, resolveSafeAudioPath } from './db';

const execFileAsync = promisify(execFile);

export interface WavAnalysis {
  wavBuffer: Buffer;
  durationSec: number;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  peaks: number[];
  peakDb: number;
  rmsDb: number;
  hasClipping: boolean;
}

/**
 * Wraps raw 16-bit signed little-endian PCM bytes into a standard 44-byte RIFF WAV header.
 */
export function wrapPcmAsWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

/**
 * Inspects returned Gemini TTS bytes (either complete WAV or headerless L16 PCM),
 * normalizes to valid WAV, and computes exact duration, waveform peaks, peak dB, and RMS dB.
 */
export function analyzeAndNormalizeAudio(rawBytes: Buffer, mimeType?: string): WavAnalysis {
  let wavBuffer: Buffer;
  const isRiff =
    rawBytes.length >= 44 &&
    rawBytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBytes.subarray(8, 12).toString('ascii') === 'WAVE';

  if (isRiff) {
    wavBuffer = rawBytes;
  } else {
    let rate = 24000;
    const rateMatch = mimeType?.match(/rate=(\d+)/i);
    if (rateMatch) rate = parseInt(rateMatch[1], 10) || 24000;
    wavBuffer = wrapPcmAsWav(rawBytes, rate, 1, 16);
  }

  const channels = wavBuffer.readUInt16LE(22) || 1;
  const sampleRate = wavBuffer.readUInt32LE(24) || 24000;
  const bitsPerSample = wavBuffer.readUInt16LE(34) || 16;

  // Locate 'data' chunk robustly
  let dataOffset = 44;
  let dataLength = wavBuffer.length - 44;
  let cursor = 12;
  while (cursor + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.subarray(cursor, cursor + 4).toString('ascii');
    const chunkSize = wavBuffer.readUInt32LE(cursor + 4);
    if (chunkId === 'data') {
      dataOffset = cursor + 8;
      dataLength = Math.min(chunkSize, wavBuffer.length - dataOffset);
      break;
    }
    cursor += 8 + chunkSize + (chunkSize % 2);
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const totalSamples = Math.floor(dataLength / (bytesPerSample * channels));
  const durationSec = totalSamples > 0 ? totalSamples / sampleRate : 0;

  const numBins = 110;
  const peaks: number[] = new Array(numBins).fill(0);
  const samplesPerBin = Math.max(1, Math.floor(totalSamples / numBins));

  let maxAbs = 0;
  let sumSq = 0;
  let counted = 0;

  for (let i = 0; i < totalSamples; i++) {
    const bytePos = dataOffset + i * bytesPerSample * channels;
    if (bytePos + 1 >= wavBuffer.length) break;
    const sample =
      bitsPerSample === 16 ? wavBuffer.readInt16LE(bytePos) / 32768 : 0;
    const absVal = Math.abs(sample);
    if (absVal > maxAbs) maxAbs = absVal;
    sumSq += sample * sample;
    counted++;

    const bin = Math.min(numBins - 1, Math.floor(i / samplesPerBin));
    if (absVal > peaks[bin]) peaks[bin] = absVal;
  }

  const rms = counted > 0 ? Math.sqrt(sumSq / counted) : 0;
  const peakDb = maxAbs > 1e-6 ? 20 * Math.log10(maxAbs) : -96;
  const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -96;
  const hasClipping = maxAbs >= 0.985;

  return {
    wavBuffer,
    durationSec: Math.round(durationSec * 100) / 100,
    sampleRate,
    channels,
    bitsPerSample,
    peaks: peaks.map((v) => Math.round(v * 1000) / 1000),
    peakDb: Math.round(peakDb * 10) / 10,
    rmsDb: Math.round(rmsDb * 10) / 10,
    hasClipping,
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

/**
 * Builds an FFmpeg audio filtergraph chain reflecting the user's MasteringSettings.
 */
export function buildFfmpegMasteringFilter(m: MasteringSettings): string {
  if (m.bypassAll) return 'anull';

  const filters: string[] = [];

  // High-pass & Low-pass
  filters.push(`highpass=f=${Math.round(clamp(m.highPassHz, 20, 220))}`);
  filters.push(`lowpass=f=${Math.round(clamp(m.lowPassHz, 5000, 20000))}`);

  // Noise reduction (FFT denoiser)
  if (m.noiseReductionEnabled && m.noiseReductionAmount > 0) {
    const nr = clamp((m.noiseReductionAmount / 100) * 18, 2, 20).toFixed(1);
    filters.push(`afftdn=nr=${nr}:nf=-40`);
  }

  // Noise gate
  if (m.noiseGateEnabled) {
    const threshLinear = Math.pow(10, clamp(m.noiseGateThresholdDb, -70, -18) / 20).toFixed(5);
    filters.push(`agate=threshold=${threshLinear}:ratio=3:attack=8:release=140`);
  }

  // Parametric 3-band EQ + Bass enhancement + Warmth + Presence
  const lowBoost = clamp(m.eqLowGainDb + (m.bassEnhancement / 100) * 3.0 + (m.vocalWarmth / 100) * 2.0, -12, 12);
  const midAdj = clamp(m.eqMidGainDb, -12, 12);
  const highBoost = clamp(m.eqHighGainDb + (m.presenceBoost / 100) * 3.2, -12, 12);

  if (Math.abs(lowBoost) > 0.1) {
    filters.push(`equalizer=f=135:width_type=q:width=0.9:g=${lowBoost.toFixed(2)}`);
  }
  if (Math.abs(midAdj) > 0.1) {
    filters.push(`equalizer=f=850:width_type=q:width=1.1:g=${midAdj.toFixed(2)}`);
  }
  if (Math.abs(highBoost) > 0.1) {
    filters.push(`equalizer=f=3800:width_type=q:width=1.0:g=${highBoost.toFixed(2)}`);
  }

  // De-Esser (gentle dynamic cut at 6.5 kHz)
  if (m.deEsserEnabled && m.deEsserAmount > 0) {
    const deCut = -clamp((m.deEsserAmount / 100) * 5.0, 0.5, 6.0);
    filters.push(`equalizer=f=6600:width_type=q:width=2.2:g=${deCut.toFixed(2)}`);
  }

  // Harmonic warmth / subtle saturation via gentle tanh soft-clip drive
  if (m.harmonicSaturation > 5) {
    const drive = (1 + (m.harmonicSaturation / 100) * 1.4).toFixed(2);
    filters.push(`asoftclip=type=tanh:param=${drive}`);
  }

  // Dynamic range compressor
  if (m.compressorEnabled) {
    const threshold = clamp(m.compressorThresholdDb, -40, -2).toFixed(1);
    const ratio = clamp(m.compressorRatio, 1, 12).toFixed(1);
    filters.push(`acompressor=threshold=${threshold}dB:ratio=${ratio}:attack=12:release=140:makeup=2`);
  }

  // Subtle cinema room reverb
  if (m.reverbEnabled && m.reverbMix > 0) {
    const wet = clamp(m.reverbMix / 100, 0.02, 0.45).toFixed(2);
    const delayMs = Math.round(clamp(m.reverbDecaySec * 55, 25, 180));
    filters.push(`aecho=0.88:0.86:${delayMs}:${wet}`);
  }

  // Speed adjustment without pitch change
  if (Math.abs(m.speedAdjust - 1.0) > 0.01) {
    const tempo = clamp(m.speedAdjust, 0.7, 1.4).toFixed(3);
    filters.push(`atempo=${tempo}`);
  }

  // Loudness normalization (EBU R128)
  if (m.loudnessNormalizeEnabled) {
    const targetI = clamp(m.loudnessTargetLufs, -24, -10).toFixed(1);
    const tp = clamp(m.limiterCeilingDb, -3, -0.1).toFixed(1);
    filters.push(`loudnorm=I=${targetI}:TP=${tp}:LRA=7`);
  } else if (m.limiterEnabled) {
    const limitLinear = Math.pow(10, clamp(m.limiterCeilingDb, -3, -0.1) / 20).toFixed(3);
    filters.push(`alimiter=limit=${limitLinear}:attack=3:release=40`);
  }

  return filters.length > 0 ? filters.join(',') : 'anull';
}

export interface ExportTimelineRequest {
  clips: TimelineClip[];
  mastering: MasteringSettings;
  format: 'wav' | 'mp3' | 'flac' | 'aac' | 'ogg';
  sampleRate: number;
  bitDepth: 16 | 24;
  mastered: boolean;
  outputFilename: string;
}

/**
 * Stitches timeline clips (narration + music + sfx with start offsets, trims, fades, gains)
 * and renders via local FFmpeg into WAV / MP3 / FLAC / AAC / OGG.
 */
export async function exportTimelineWithFfmpeg(
  req: ExportTimelineRequest
): Promise<{ exportFilePath: string; exportFileId: string; nativeSourceRate: number }> {
  const validClips = req.clips.filter((c) => !c.isSilence && c.audioFileId);
  if (validClips.length === 0) {
    throw new Error('No generated or imported audio clips are placed on the timeline to export.');
  }

  const inputArgs: string[] = [];
  const filterParts: string[] = [];
  const mixInputs: string[] = [];

  let idx = 0;
  for (const clip of validClips) {
    const fileId = clip.audioFileId!;
    const candidates = [`${fileId}.wav`, `${fileId}.mp3`, `${fileId}.ogg`, `${fileId}.webm`, fileId];
    let foundPath: string | null = null;
    for (const c of candidates) {
      const safe = resolveSafeAudioPath(c);
      if (safe && fs.existsSync(safe)) {
        foundPath = safe;
        break;
      }
    }
    if (!foundPath) continue;

    inputArgs.push('-i', foundPath);

    const trimStart = clamp(clip.trimStartSec, 0, Math.max(0, clip.durationSec - 0.1));
    const effectiveDur = Math.max(0.1, clip.durationSec - trimStart - clamp(clip.trimEndSec, 0, clip.durationSec));
    const delayMs = Math.max(0, Math.round(clip.startSec * 1000));
    const gainDb = clamp(clip.gainDb, -36, 18);

    const chain: string[] = [
      `atrim=start=${trimStart.toFixed(3)}:duration=${effectiveDur.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
      `volume=${gainDb.toFixed(1)}dB`,
    ];

    if (clip.fadeInSec > 0.01) {
      chain.push(`afade=t=in:st=0:d=${clamp(clip.fadeInSec, 0.01, effectiveDur / 2).toFixed(3)}`);
    }
    if (clip.fadeOutSec > 0.01) {
      const fadeOutStart = Math.max(0, effectiveDur - clamp(clip.fadeOutSec, 0.01, effectiveDur / 2));
      chain.push(
        `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${clamp(clip.fadeOutSec, 0.01, effectiveDur / 2).toFixed(3)}`
      );
    }

    if (delayMs > 0) {
      chain.push(`adelay=${delayMs}|${delayMs}`);
    }

    const label = `c${idx}`;
    filterParts.push(`[${idx}:a]${chain.join(',')}[${label}]`);
    mixInputs.push(`[${label}]`);
    idx++;
  }

  if (idx === 0) {
    throw new Error('Timeline clips reference missing local audio files. Please regenerate segments first.');
  }

  const masterChain = req.mastered ? buildFfmpegMasteringFilter(req.mastering) : 'anull';
  if (idx === 1) {
    filterParts.push(`[c0]${masterChain}[out]`);
  } else {
    filterParts.push(`${mixInputs.join('')}amix=inputs=${idx}:duration=longest:dropout_transition=0:normalize=0,${masterChain}[out]`);
  }

  const safeSampleRate = [24000, 44100, 48000].includes(req.sampleRate) ? req.sampleRate : 48000;
  const ext = req.format;
  const exportFileId = `exp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}.${ext}`;
  const outPath = path.join(EXPORT_DIR, exportFileId);

  const codecArgs: string[] = [];
  if (ext === 'wav') {
    codecArgs.push('-c:a', req.bitDepth === 24 ? 'pcm_s24le' : 'pcm_s16le');
  } else if (ext === 'mp3') {
    codecArgs.push('-c:a', 'libmp3lame', '-b:a', '320k');
  } else if (ext === 'flac') {
    codecArgs.push('-c:a', 'flac');
  } else if (ext === 'aac') {
    codecArgs.push('-c:a', 'aac', '-b:a', '256k');
  } else if (ext === 'ogg') {
    codecArgs.push('-c:a', 'libvorbis', '-q:a', '7');
  }

  const args = [
    '-y',
    ...inputArgs,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[out]',
    '-ar',
    String(safeSampleRate),
    ...codecArgs,
    outPath,
  ];

  await execFileAsync('ffmpeg', args, { timeout: 60000 });

  return {
    exportFilePath: outPath,
    exportFileId,
    nativeSourceRate: 24000,
  };
}

/**
 * Generates an audio preview WAV directly on disk using FFmpeg if user uploads non-WAV audio
 * (music/SFX), returning normalized waveform analysis.
 */
export async function normalizeUploadedAudio(
  inputBuffer: Buffer,
  originalExt: string
): Promise<{ audioFileId: string; analysis: WavAnalysis }> {
  const id = `imp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const safeExt = /^[a-z0-9]{2,5}$/i.test(originalExt) ? originalExt.toLowerCase() : 'bin';
  const tempIn = path.join(AUDIO_DIR, `${id}_raw.${safeExt}`);
  const wavOut = path.join(AUDIO_DIR, `${id}.wav`);

  fs.writeFileSync(tempIn, inputBuffer);
  try {
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', tempIn, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', wavOut],
      { timeout: 30000 }
    );
    const wavBytes = fs.readFileSync(wavOut);
    const analysis = analyzeAndNormalizeAudio(wavBytes, 'audio/wav');
    return { audioFileId: id, analysis };
  } finally {
    if (fs.existsSync(tempIn)) fs.unlinkSync(tempIn);
  }
}
