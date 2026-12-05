import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ApiRequestLog, CinematicPreset, Project, RateLimitConfig } from '../src/types/studio';
import { createSeedProject } from '../src/data/presets';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const EXPORT_DIR = path.join(DATA_DIR, 'exports');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(EXPORT_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'nebullyte_studio.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS custom_presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audio_cache (
    cache_key TEXT PRIMARY KEY,
    audio_file_id TEXT NOT NULL,
    duration_sec REAL NOT NULL,
    sample_rate INTEGER NOT NULL,
    peaks_json TEXT NOT NULL,
    peak_db REAL NOT NULL,
    rms_db REAL NOT NULL,
    has_clipping INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS api_logs (
    id TEXT PRIMARY KEY,
    timestamp TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    model TEXT NOT NULL,
    status TEXT NOT NULL,
    http_status INTEGER NOT NULL,
    latency_ms INTEGER NOT NULL,
    estimated_chars INTEGER NOT NULL,
    message TEXT
  );
  CREATE TABLE IF NOT EXISTS studio_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  requestsPerMinute: 12,
  maxRetries: 3,
  initialBackoffMs: 1200,
  enableCache: true,
};

// Seed default project if database is empty
const countRow = db.prepare('SELECT COUNT(*) as cnt FROM projects').get() as { cnt: number };
if (countRow.cnt === 0) {
  const seed = createSeedProject();
  db.prepare('INSERT INTO projects (id, name, updated_at, payload) VALUES (?, ?, ?, ?)').run(
    seed.id,
    seed.name,
    seed.updatedAt,
    JSON.stringify(seed)
  );
}

export function listProjects(): Project[] {
  const rows = db
    .prepare('SELECT payload FROM projects ORDER BY updated_at DESC')
    .all() as { payload: string }[];
  return rows.map((r) => JSON.parse(r.payload) as Project);
}

export function getProject(id: string): Project | null {
  const row = db
    .prepare('SELECT payload FROM projects WHERE id = ?')
    .get(id) as { payload: string } | undefined;
  return row ? (JSON.parse(row.payload) as Project) : null;
}

export function saveProject(project: Project): Project {
  const updated: Project = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO projects (id, name, updated_at, payload)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       updated_at = excluded.updated_at,
       payload = excluded.payload`
  ).run(updated.id, updated.name, updated.updatedAt, JSON.stringify(updated));
  return updated;
}

export function deleteProject(id: string): boolean {
  const res = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export function listCustomPresets(): CinematicPreset[] {
  const rows = db
    .prepare('SELECT payload FROM custom_presets ORDER BY name ASC')
    .all() as { payload: string }[];
  return rows.map((r) => JSON.parse(r.payload) as CinematicPreset);
}

export function saveCustomPreset(preset: CinematicPreset): CinematicPreset {
  const clean = { ...preset, isCustom: true };
  db.prepare(
    `INSERT INTO custom_presets (id, name, payload)
     VALUES (?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, payload = excluded.payload`
  ).run(clean.id, clean.name, JSON.stringify(clean));
  return clean;
}

export function deleteCustomPreset(id: string): boolean {
  const res = db.prepare('DELETE FROM custom_presets WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

export interface CachedAudioRow {
  audioFileId: string;
  durationSec: number;
  sampleRate: number;
  peaks: number[];
  peakDb: number;
  rmsDb: number;
  hasClipping: boolean;
}

export function getCachedAudio(cacheKey: string): CachedAudioRow | null {
  const row = db
    .prepare('SELECT * FROM audio_cache WHERE cache_key = ?')
    .get(cacheKey) as
    | {
        audio_file_id: string;
        duration_sec: number;
        sample_rate: number;
        peaks_json: string;
        peak_db: number;
        rms_db: number;
        has_clipping: number;
      }
    | undefined;
  if (!row) return null;
  const wavPath = resolveSafeAudioPath(`${row.audio_file_id}.wav`);
  if (!wavPath || !fs.existsSync(wavPath)) return null;
  return {
    audioFileId: row.audio_file_id,
    durationSec: row.duration_sec,
    sampleRate: row.sample_rate,
    peaks: JSON.parse(row.peaks_json) as number[],
    peakDb: row.peak_db,
    rmsDb: row.rms_db,
    hasClipping: row.has_clipping === 1,
  };
}

export function saveCachedAudio(cacheKey: string, data: CachedAudioRow): void {
  db.prepare(
    `INSERT INTO audio_cache
      (cache_key, audio_file_id, duration_sec, sample_rate, peaks_json, peak_db, rms_db, has_clipping, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(cache_key) DO UPDATE SET
       audio_file_id = excluded.audio_file_id,
       duration_sec = excluded.duration_sec,
       sample_rate = excluded.sample_rate,
       peaks_json = excluded.peaks_json,
       peak_db = excluded.peak_db,
       rms_db = excluded.rms_db,
       has_clipping = excluded.has_clipping,
       created_at = excluded.created_at`
  ).run(
    cacheKey,
    data.audioFileId,
    data.durationSec,
    data.sampleRate,
    JSON.stringify(data.peaks),
    data.peakDb,
    data.rmsDb,
    data.hasClipping ? 1 : 0,
    new Date().toISOString()
  );
}

export function clearAudioCache(): number {
  const res = db.prepare('DELETE FROM audio_cache').run();
  return Number(res.changes);
}

export function getAudioCacheStats(): { entries: number } {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM audio_cache').get() as { cnt: number };
  return { entries: row.cnt };
}

export function insertApiLog(entry: ApiRequestLog): void {
  db.prepare(
    `INSERT INTO api_logs
      (id, timestamp, endpoint, model, status, http_status, latency_ms, estimated_chars, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.id,
    entry.timestamp,
    entry.endpoint,
    entry.model,
    entry.status,
    entry.httpStatus,
    entry.latencyMs,
    entry.estimatedChars,
    entry.message ?? ''
  );
}

export function listApiLogs(limit = 60): ApiRequestLog[] {
  const rows = db
    .prepare('SELECT * FROM api_logs ORDER BY timestamp DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    timestamp: string;
    endpoint: string;
    model: string;
    status: ApiRequestLog['status'];
    http_status: number;
    latency_ms: number;
    estimated_chars: number;
    message: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    timestamp: r.timestamp,
    endpoint: r.endpoint,
    model: r.model,
    status: r.status,
    httpStatus: r.http_status,
    latencyMs: r.latency_ms,
    estimatedChars: r.estimated_chars,
    message: r.message || undefined,
  }));
}

export function getRateLimitConfig(): RateLimitConfig {
  const row = db
    .prepare('SELECT value FROM studio_settings WHERE key = ?')
    .get('rate_limit_config') as { value: string } | undefined;
  if (!row) return { ...DEFAULT_RATE_LIMIT };
  try {
    return { ...DEFAULT_RATE_LIMIT, ...(JSON.parse(row.value) as Partial<RateLimitConfig>) };
  } catch {
    return { ...DEFAULT_RATE_LIMIT };
  }
}

export function saveRateLimitConfig(config: Partial<RateLimitConfig>): RateLimitConfig {
  const merged: RateLimitConfig = {
    requestsPerMinute: Math.max(1, Math.min(60, Number(config.requestsPerMinute ?? DEFAULT_RATE_LIMIT.requestsPerMinute))),
    maxRetries: Math.max(0, Math.min(6, Number(config.maxRetries ?? DEFAULT_RATE_LIMIT.maxRetries))),
    initialBackoffMs: Math.max(300, Math.min(10000, Number(config.initialBackoffMs ?? DEFAULT_RATE_LIMIT.initialBackoffMs))),
    enableCache: typeof config.enableCache === 'boolean' ? config.enableCache : DEFAULT_RATE_LIMIT.enableCache,
  };
  db.prepare(
    `INSERT INTO studio_settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run('rate_limit_config', JSON.stringify(merged));
  return merged;
}

export function resolveSafeAudioPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]{3,100}$/.test(filename)) return null;
  const resolved = path.resolve(AUDIO_DIR, filename);
  if (!resolved.startsWith(AUDIO_DIR + path.sep)) return null;
  return resolved;
}

export function resolveSafeExportPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9._-]{3,140}$/.test(filename)) return null;
  const resolved = path.resolve(EXPORT_DIR, filename);
  if (!resolved.startsWith(EXPORT_DIR + path.sep)) return null;
  return resolved;
}
