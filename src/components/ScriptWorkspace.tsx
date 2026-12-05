import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileUp,
  Languages,
  Layers,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { ALL_EMOTIONS } from '../data/presets';
import {
  computeScriptMetrics,
  parseInlineDirectives,
} from '../engine/scriptEngine';
import { parseImportedScriptFile } from '../engine/fileImport';
import type {
  ApiRequestLog,
  DirectionMode,
  EmotionId,
  ModelAvailability,
  Project,
  RateLimitConfig,
  ScriptSegment,
  SegmentDirection,
  StudioExperienceMode,
} from '../types/studio';
import type { CenterTab } from './TopBar';
import { StudioTooltip } from './StudioTooltip';

export interface QueueState {
  active: boolean;
  paused: boolean;
  total: number;
  completed: number;
  failedIds: string[];
  currentSegmentId: string | null;
  lastError: string | null;
}

interface ScriptWorkspaceProps {
  studioMode: StudioExperienceMode;
  centerTab: CenterTab;
  project: Project;
  selectedSegmentId: string | null;
  isDirecting: boolean;
  isAutoProducing: boolean;
  autoProduceStage: string | null;
  optimizingSegId: string | null;
  inspectingSegId: string | null;
  playingUrl: string | null;
  queue: QueueState;
  modelsStatus: {
    connected: boolean;
    keyConfigured: boolean;
    models: ModelAvailability[];
    error?: string;
    cacheEntries: number;
    rateLimit: RateLimitConfig;
  } | null;
  apiLogs: ApiRequestLog[];
  checkingModels: boolean;
  onSelectSegment: (id: string) => void;
  onChangeDirectionMode: (mode: DirectionMode) => void;
  onToggleBypassDirector: () => void;
  onDirectFullScript: () => void;
  onAutoProduce: () => void;
  onGenerateSegment: (segmentId: string, takeLabel?: string, styleOverride?: string) => void;
  onGenerateMultipleTakes: (segmentId: string) => void;
  onGenerateAllSegments: (onlyFailed?: boolean) => void;
  onPauseQueue: () => void;
  onResumeQueue: () => void;
  onCancelQueue: () => void;
  onUpdateSegment: (segmentId: string, patch: Partial<ScriptSegment>) => void;
  onResetPronunciation: (segmentId: string) => void;
  onUpdateSegmentDirection: (segmentId: string, patch: Partial<SegmentDirection>) => void;
  onAddSegment: (sceneId: string) => void;
  onDeleteSegment: (segmentId: string) => void;
  onOptimizePronunciation: (segmentId: string) => void;
  onPlayAudioUrl: (audioUrl: string) => void;
  onStopAudio: () => void;
  onSelectActiveTake: (segmentId: string, takeId: string) => void;
  onDeleteTake: (segmentId: string, takeId: string) => void;
  onInspectSegment: (segmentId: string) => void;
  onApproveQuality: (segmentId: string, takeId: string, approved: boolean) => void;
  onUpdateRawScript: (rawScript: string) => void;
  onSyncRawScriptToSegments: (maxWords: number) => void;
  onRefreshModelsStatus: () => void;
  onUpdateRateLimit: (patch: Partial<RateLimitConfig>) => void;
  onClearCache: () => void;
  onSwitchToLiteTts: () => void;
}

export const ScriptWorkspace: React.FC<ScriptWorkspaceProps> = ({
  studioMode,
  centerTab,
  project,
  selectedSegmentId,
  isDirecting,
  isAutoProducing,
  autoProduceStage,
  optimizingSegId,
  inspectingSegId,
  playingUrl,
  queue,
  modelsStatus,
  apiLogs,
  checkingModels,
  onSelectSegment,
  onChangeDirectionMode,
  onToggleBypassDirector,
  onDirectFullScript,
  onAutoProduce,
  onGenerateSegment,
  onGenerateMultipleTakes,
  onGenerateAllSegments,
  onPauseQueue,
  onResumeQueue,
  onCancelQueue,
  onUpdateSegment,
  onResetPronunciation,
  onUpdateSegmentDirection,
  onAddSegment,
  onDeleteSegment,
  onOptimizePronunciation,
  onPlayAudioUrl,
  onStopAudio,
  onSelectActiveTake,
  onDeleteTake,
  onInspectSegment,
  onApproveQuality,
  onUpdateRawScript,
  onSyncRawScriptToSegments,
  onRefreshModelsStatus,
  onUpdateRateLimit,
  onClearCache,
  onSwitchToLiteTts,
}) => {
  const [editorSubMode, setEditorSubMode] = useState<'segments' | 'raw'>('segments');
  const [expandedDirectorIds, setExpandedDirectorIds] = useState<Record<string, boolean>>({});
  const [tagEmotion, setTagEmotion] = useState<EmotionId>('suspenseful');
  const [tagSpeed, setTagSpeed] = useState<'slow' | 'measured' | 'urgent'>('slow');
  const [tagPauseMs, setTagPauseMs] = useState(1200);
  const [tagIntensity, setTagIntensity] = useState(80);

  // Raw editor undo/redo & search/replace (resets cleanly on project switch)
  const [rawHistory, setRawHistory] = useState<string[]>([project.rawScript]);
  const [rawHistoryIdx, setRawHistoryIdx] = useState(0);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [showFindBar, setShowFindBar] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [maxWordsDraft, setMaxWordsDraft] = useState(project.maxSegmentWords || 65);
  const fileImportRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setRawHistory([project.rawScript]);
    setRawHistoryIdx(0);
    setMaxWordsDraft(project.maxSegmentWords || 65);
  }, [project.id]);

  const selectedSegment = useMemo(
    () => project.segments.find((s) => s.id === selectedSegmentId) ?? project.segments[0] ?? null,
    [project.segments, selectedSegmentId]
  );

  const scriptMetrics = useMemo(() => {
    const combined =
      editorSubMode === 'raw'
        ? project.rawScript
        : project.segments.map((s) => s.originalText).join(' ');
    return computeScriptMetrics(combined, project.voiceProfile.performance.targetWpm);
  }, [editorSubMode, project.rawScript, project.segments, project.voiceProfile.performance.targetWpm]);

  const insertTagIntoSelected = (tag: string) => {
    if (editorSubMode === 'raw') {
      const next = `${project.rawScript}${project.rawScript.endsWith(' ') ? '' : ' '}${tag} `;
      pushRawEdit(next);
      return;
    }
    if (!selectedSegment) return;
    const nextText = `${tag} ${selectedSegment.originalText}`.replace(/\s{2,}/g, ' ').trim();
    onUpdateSegment(selectedSegment.id, { originalText: nextText });
  };

  const pushRawEdit = (next: string) => {
    const sliced = rawHistory.slice(0, rawHistoryIdx + 1);
    const updated = [...sliced, next].slice(-30);
    setRawHistory(updated);
    setRawHistoryIdx(updated.length - 1);
    onUpdateRawScript(next);
  };

  const handleUndo = () => {
    if (rawHistoryIdx <= 0) return;
    const prevIdx = rawHistoryIdx - 1;
    setRawHistoryIdx(prevIdx);
    onUpdateRawScript(rawHistory[prevIdx]);
  };

  const handleRedo = () => {
    if (rawHistoryIdx >= rawHistory.length - 1) return;
    const nextIdx = rawHistoryIdx + 1;
    setRawHistoryIdx(nextIdx);
    onUpdateRawScript(rawHistory[nextIdx]);
  };

  const handleReplaceAll = () => {
    if (!findText) return;
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const replaced = project.rawScript.replace(new RegExp(escaped, 'g'), replaceText);
    pushRawEdit(replaced);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const content = await parseImportedScriptFile(file);
      pushRawEdit(content);
      setEditorSubMode('raw');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import script file.');
    } finally {
      e.target.value = '';
    }
  };

  const formatEstDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}m ${String(s).padStart(2, '0')}s`;
  };

  if (centerTab === 'takes') {
    const targetSeg = selectedSegment;
    return (
      <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0e1116]">
        <div className="px-5 py-3 border-b border-[#222836] bg-[#11151c] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Multiple Takes & A/B/C Audition</h2>
            <p className="text-xs text-[#8894ac] mt-0.5">
              Compare alternate performances non-destructively. All previous takes stay preserved until you delete them.
            </p>
          </div>
          {targetSeg && (
            <button
              type="button"
              onClick={() => onGenerateMultipleTakes(targetSeg.id)}
              disabled={targetSeg.status === 'generating'}
              className="px-3.5 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-50 text-white text-xs font-semibold rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Generate A/B/C Takes</span>
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Segment selector strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {project.segments.map((seg, i) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => onSelectSegment(seg.id)}
                className={`px-3 py-1.5 rounded text-xs whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  targetSeg?.id === seg.id
                    ? 'bg-[#1e2436] border-[#5b6cf9] text-white font-medium'
                    : 'bg-[#141820] border-[#252c3b] text-[#929db4] hover:text-white'
                }`}
              >
                Segment {i + 1} · {seg.takes.length} take{seg.takes.length === 1 ? '' : 's'}
              </button>
            ))}
          </div>

          {targetSeg ? (
            <div className="space-y-4">
              <div className="p-4 bg-[#141821] border border-[#242a38] rounded">
                <div className="text-xs text-[#838fa6] mb-1">
                  {targetSeg.speaker} · {targetSeg.direction.primaryEmotion} · {targetSeg.direction.pacing}
                </div>
                <p className="text-sm text-[#e8ecf4] leading-relaxed">
                  {parseInlineDirectives(targetSeg.originalText).cleanText}
                </p>
              </div>

              {targetSeg.takes.length === 0 ? (
                <div className="p-10 border border-dashed border-[#283042] rounded text-center space-y-3">
                  <p className="text-sm text-[#a6b1c7]">No takes generated for this segment yet.</p>
                  <p className="text-xs text-[#727d94] max-w-md mx-auto">
                    Generate three contrasting performances at once: Take A (Deep & Suspenseful), Take B (Calm & Authoritative), and Take C (Intense & Dramatic).
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onGenerateMultipleTakes(targetSeg.id)}
                      className="px-4 py-2 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white text-xs font-semibold rounded cursor-pointer"
                    >
                      Generate A/B/C Takes
                    </button>
                    <button
                      type="button"
                      onClick={() => onGenerateSegment(targetSeg.id)}
                      className="px-4 py-2 bg-[#1c212e] hover:bg-[#252c3d] border border-[#2e364a] text-[#dce2ee] text-xs font-medium rounded cursor-pointer"
                    >
                      Generate Single Take
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-[#202634] border border-[#242a38] rounded bg-[#131720]">
                  {targetSeg.takes.map((take) => {
                    const isActive = targetSeg.activeTakeId === take.id;
                    const isPlaying = playingUrl === take.audioUrl;
                    return (
                      <div key={take.id} className="p-4 flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-white">{take.label}</span>
                            <span className="text-[#7e8aa1]">· {take.styleSummary}</span>
                            {isActive && (
                              <span className="text-[#8e9cff] font-medium">· Active on Timeline</span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-[#7c879f] tabular-nums">
                            {take.voiceName} · {take.model} · {take.durationSec.toFixed(2)}s · Peak {take.peakDb.toFixed(1)} dBFS · RMS {take.rmsDb.toFixed(1)} dBFS
                            {take.hasClipping && ' · Clipping Warning'}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              isPlaying ? onStopAudio() : onPlayAudioUrl(take.audioUrl)
                            }
                            className="px-3 py-1.5 bg-[#1e2433] hover:bg-[#283044] border border-[#2f384d] rounded text-xs text-white flex items-center gap-1.5 cursor-pointer"
                          >
                            {isPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                            <span>{isPlaying ? 'Stop' : 'Audition'}</span>
                          </button>

                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onSelectActiveTake(targetSeg.id, take.id)}
                              className="px-3 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white text-xs font-medium rounded cursor-pointer"
                            >
                              Use Take
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label={`Delete ${take.label}`}
                            onClick={() => onDeleteTake(targetSeg.id, take.id)}
                            className="p-1.5 text-[#6d7890] hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[#838fa6]">Add a script segment to compare takes.</p>
          )}
        </div>
      </main>
    );
  }

  if (centerTab === 'inspector') {
    const generatedSegs = project.segments.filter((s) => s.takes.length > 0);
    return (
      <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0e1116]">
        <div className="px-5 py-3 border-b border-[#222836] bg-[#11151c] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">AI Voice Quality Inspector</h2>
            <p className="text-xs text-[#8894ac] mt-0.5">
              Verifies generated narration using Gemini 3.5 Transcribe against your original script, flagging drift, missing/repeated words, pace, and clipping.
            </p>
          </div>
          <span className="text-xs font-mono text-[#7c88a1] tabular-nums whitespace-nowrap shrink-0">
            {generatedSegs.length} / {project.segments.length} segments ready
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {generatedSegs.length === 0 ? (
            <div className="p-10 border border-dashed border-[#283042] rounded text-center space-y-2">
              <ShieldCheck className="w-6 h-6 text-[#69748b] mx-auto" />
              <p className="text-sm text-[#b4bfd4]">No generated audio clips to inspect yet.</p>
              <p className="text-xs text-[#737e96]">
                Generate narration for one or more script segments first, then run quality inspection here.
              </p>
            </div>
          ) : (
            generatedSegs.map((seg) => {
              const activeTake =
                seg.takes.find((t) => t.id === seg.activeTakeId) ?? seg.takes[0];
              const report = activeTake?.qualityReport;
              const isChecking = inspectingSegId === seg.id;
              return (
                <div
                  key={seg.id}
                  className="p-4 bg-[#131720] border border-[#242b3a] rounded space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        Segment {seg.order + 1} · {activeTake.label} ({activeTake.voiceName})
                      </div>
                      <p className="text-xs text-[#9ea9bf] mt-1 leading-relaxed">
                        {parseInlineDirectives(seg.originalText).cleanText}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isChecking}
                        onClick={() => onInspectSegment(seg.id)}
                        className="px-3 py-1.5 bg-[#1f2536] hover:bg-[#2a3248] border border-[#343e56] text-white text-xs font-medium rounded flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>{isChecking ? 'Inspecting...' : 'Run QA Check'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onGenerateSegment(seg.id)}
                        className="px-2.5 py-1.5 bg-[#171b24] hover:bg-[#222836] border border-[#2a3140] text-xs text-[#cfd6e6] rounded cursor-pointer"
                      >
                        Regenerate
                      </button>
                    </div>
                  </div>

                  {report && (
                    <div className="pt-3 border-t border-[#202634] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
                        <div className="flex items-center gap-3 text-[#b9c3d8]">
                          <span>
                            Script Match:{' '}
                            <strong className={report.wordMatchPercent >= 90 ? 'text-emerald-400' : 'text-amber-300'}>
                              {report.wordMatchPercent}%
                            </strong>
                          </span>
                          <span>·</span>
                          <span>Pace: {report.measuredWpm} WPM</span>
                          <span>·</span>
                          <span>Peak: {report.peakDb.toFixed(1)} dBFS</span>
                          <span>·</span>
                          <span>RMS: {report.rmsDb.toFixed(1)} dBFS</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onApproveQuality(seg.id, activeTake.id, !report.approved)}
                          className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                            report.approved
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-[#1d2230] text-[#b4bfd4] border border-[#2e364a]'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                          <span>{report.approved ? 'Approved (Protected)' : 'Mark Approved'}</span>
                        </button>
                      </div>

                      <div className="text-xs bg-[#0f1218] border border-[#202634] rounded p-2.5">
                        <div className="text-[11px] text-[#737f97] mb-1">Transcribed Speech:</div>
                        <div className="text-[#dce2ee] leading-relaxed">{report.transcript || '(Empty transcript)'}</div>
                      </div>

                      {report.issues.length > 0 ? (
                        <div className="space-y-1.5">
                          {report.issues.map((issue, idx) => (
                            <div
                              key={idx}
                              className="flex items-start gap-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded px-2.5 py-1.5"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-medium">{issue.message}</span>{' '}
                                <span className="text-amber-200/75">{issue.suggestion}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-emerald-300">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>No pronunciation drift, clipping, or volume anomalies detected.</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>
    );
  }

  if (centerTab === 'api') {
    const rateLimit = modelsStatus?.rateLimit ?? {
      requestsPerMinute: 12,
      maxRetries: 3,
      initialBackoffMs: 1200,
      enableCache: true,
    };
    const totalChars = apiLogs.reduce((acc, l) => acc + l.estimatedChars, 0);
    const errorCount = apiLogs.filter((l) => l.status !== 'ok').length;

    return (
      <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0e1116]">
        <div className="px-5 py-3 border-b border-[#222836] bg-[#11151c] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-white">API Diagnostics, Quota & Generation Queue</h2>
            <p className="text-xs text-[#8894ac] mt-0.5">
              Server-managed Gemini API credentials via Settings &gt; Secrets. Free-tier optimization, caching, backoff, and live model checks.
            </p>
          </div>
          <button
            type="button"
            disabled={checkingModels}
            onClick={onRefreshModelsStatus}
            className="px-3.5 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-50 text-white text-xs font-semibold rounded flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingModels ? 'animate-spin' : ''}`} />
            <span>{checkingModels ? 'Testing...' : 'Test API & Models'}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {modelsStatus?.error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-200 flex items-center justify-between gap-3">
              <span>{modelsStatus.error}</span>
              <button
                type="button"
                onClick={onSwitchToLiteTts}
                className="px-2.5 py-1 bg-[#222836] hover:bg-[#2d3548] text-white rounded whitespace-nowrap cursor-pointer"
              >
                Switch to Flash-Lite TTS
              </button>
            </div>
          )}

          {/* Usage Metrics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 bg-[#131720] border border-[#232937] rounded">
              <div className="text-[11px] text-[#7e8aa1]">Connection State</div>
              <div className="text-sm font-semibold text-white mt-1">
                {modelsStatus?.connected ? 'Connected' : modelsStatus?.keyConfigured ? 'Check Required' : 'Key Not Set'}
              </div>
            </div>
            <div className="p-3 bg-[#131720] border border-[#232937] rounded">
              <div className="text-[11px] text-[#7e8aa1]">Logged Requests</div>
              <div className="text-sm font-mono font-semibold text-white mt-1 tabular-nums">
                {apiLogs.length} ({errorCount} errors)
              </div>
            </div>
            <div className="p-3 bg-[#131720] border border-[#232937] rounded">
              <div className="text-[11px] text-[#7e8aa1]">Estimated Quota Used</div>
              <div className="text-sm font-mono font-semibold text-white mt-1 tabular-nums">
                {totalChars.toLocaleString()} chars
              </div>
            </div>
            <div className="p-3 bg-[#131720] border border-[#232937] rounded flex items-center justify-between">
              <div>
                <div className="text-[11px] text-[#7e8aa1]">Local Audio Cache</div>
                <div className="text-sm font-mono font-semibold text-white mt-1 tabular-nums">
                  {modelsStatus?.cacheEntries ?? 0} clips
                </div>
              </div>
              <button
                type="button"
                onClick={onClearCache}
                className="px-2 py-1 text-[11px] bg-[#1c212e] hover:bg-[#272f42] border border-[#2d3548] rounded text-[#cfd6e6] cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Model Availability Matrix */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-white">Verified Gemini Model Compatibility</h3>
            <div className="border border-[#232937] rounded divide-y divide-[#1e2431] bg-[#131720]">
              {(modelsStatus?.models ?? []).map((m) => (
                <div key={m.id} className="px-3.5 py-2.5 flex items-center justify-between gap-4 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-medium text-white">{m.id}</span>
                      <span className="text-[#7c88a1]">· {m.label}</span>
                    </div>
                    <div className="text-[11px] text-[#838fa6] mt-0.5">{m.detail}</div>
                  </div>
                  <span
                    className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      m.available ? 'text-emerald-400' : 'text-[#7c879d]'
                    }`}
                  >
                    {m.available ? 'Available' : 'Unverified'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Free-Tier Rate Limit & Backoff Settings */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-white">Free-Tier Optimization & Rate-Limit Controls</h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3.5 bg-[#131720] border border-[#232937] rounded">
              <div>
                <label htmlFor="rl-rpm" className="block text-[11px] text-[#8d98b0] mb-1">
                  Max Requests / Min
                </label>
                <input
                  id="rl-rpm"
                  type="number"
                  min={1}
                  max={60}
                  value={rateLimit.requestsPerMinute}
                  onChange={(e) => onUpdateRateLimit({ requestsPerMinute: Number(e.target.value) })}
                  className="w-full bg-[#181c24] border border-[#2a3140] rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="rl-retries" className="block text-[11px] text-[#8d98b0] mb-1">
                  Auto Retries (429/503)
                </label>
                <input
                  id="rl-retries"
                  type="number"
                  min={0}
                  max={6}
                  value={rateLimit.maxRetries}
                  onChange={(e) => onUpdateRateLimit({ maxRetries: Number(e.target.value) })}
                  className="w-full bg-[#181c24] border border-[#2a3140] rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="rl-backoff" className="block text-[11px] text-[#8d98b0] mb-1">
                  Initial Backoff (ms)
                </label>
                <input
                  id="rl-backoff"
                  type="number"
                  min={300}
                  max={10000}
                  step={100}
                  value={rateLimit.initialBackoffMs}
                  onChange={(e) => onUpdateRateLimit({ initialBackoffMs: Number(e.target.value) })}
                  className="w-full bg-[#181c24] border border-[#2a3140] rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                />
              </div>
              <label className="flex items-center justify-between gap-2 text-xs text-[#dce2ee] cursor-pointer pt-4">
                <span>Enable Audio Cache</span>
                <input
                  type="checkbox"
                  checked={rateLimit.enableCache}
                  onChange={(e) => onUpdateRateLimit({ enableCache: e.target.checked })}
                  className="accent-[#5b6cf9]"
                />
              </label>
            </div>
          </section>

          {/* Request History Table */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-white">Recent API Request History</h3>
            <div className="border border-[#232937] rounded overflow-x-auto bg-[#131720]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#171b24] text-[#8590a6] border-b border-[#232937]">
                  <tr>
                    <th className="py-2 px-3 font-medium">Time</th>
                    <th className="py-2 px-3 font-medium">Endpoint</th>
                    <th className="py-2 px-3 font-medium">Model</th>
                    <th className="py-2 px-3 font-medium text-right">Status</th>
                    <th className="py-2 px-3 font-medium text-right">Latency</th>
                    <th className="py-2 px-3 font-medium text-right">Chars</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d2330] font-mono text-[11px] tabular-nums">
                  {apiLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-5 px-3 text-center font-sans text-[#758098]">
                        No API requests logged yet.
                      </td>
                    </tr>
                  ) : (
                    apiLogs.slice(0, 25).map((log) => (
                      <tr key={log.id} className="hover:bg-[#171c27]">
                        <td className="py-2 px-3 text-[#8a95ad]">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </td>
                        <td className="py-2 px-3 text-[#dce2ee]">{log.endpoint}</td>
                        <td className="py-2 px-3 text-[#9ea9c0]">{log.model}</td>
                        <td
                          className={`py-2 px-3 text-right ${
                            log.status === 'ok'
                              ? 'text-emerald-400'
                              : log.status === 'rate_limited'
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }`}
                        >
                          {log.httpStatus}
                        </td>
                        <td className="py-2 px-3 text-right text-[#9ea9c0]">{log.latencyMs}ms</td>
                        <td className="py-2 px-3 text-right text-[#9ea9c0]">{log.estimatedChars}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    );
  }

  /* DEFAULT CENTER VIEW: SCRIPT EDITOR & AI CINEMATIC VOICE DIRECTOR */
  return (
    <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#0e1116]">
      {/* Primary Script & Director Action Bar */}
      <div className="px-3.5 py-2 border-b border-[#222836] bg-[#11151c] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {/* Sub-mode switch: Segment Director vs Raw Long-Form Script */}
          <div className="flex items-center bg-[#171b24] border border-[#262d3c] rounded p-0.5">
            <StudioTooltip
              title="Segment Cards View"
              description="Edit and generate your script line-by-line with separate emotion and speed controls per segment."
              effect="Best for fine-tuning each sentence and regenerating one line at a time."
              placement="bottom"
            >
              <button
                type="button"
                onClick={() => setEditorSubMode('segments')}
                className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                  editorSubMode === 'segments'
                    ? 'bg-[#262e40] text-white font-medium'
                    : 'text-[#8994ab] hover:text-white'
                }`}
              >
                Segments ({project.segments.length})
              </button>
            </StudioTooltip>
            <StudioTooltip
              title="Paste Full Script View"
              description="Paste a complete article, YouTube script, or import a .TXT / .DOCX / .SRT file all at once."
              effect="Click Auto-Segment or AI Auto-Produce to split it into clean scenes automatically."
              placement="bottom"
            >
              <button
                type="button"
                onClick={() => setEditorSubMode('raw')}
                className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap cursor-pointer ${
                  editorSubMode === 'raw'
                    ? 'bg-[#262e40] text-white font-medium'
                    : 'text-[#8994ab] hover:text-white'
                }`}
              >
                Paste Script
              </button>
            </StudioTooltip>
          </div>

          {studioMode === 'pro' && (
            <>
              <StudioTooltip
                title="AI Direction Mode"
                description="Controls how much creative freedom the AI Voice Director has over your script."
                effect="Auto AI directs everything; AI-Assisted keeps your manual edits; Manual disables auto-direction."
                placement="bottom"
              >
                <select
                  id="direction-mode-select"
                  aria-label="Direction Mode"
                  value={project.directionMode}
                  onChange={(e) => onChangeDirectionMode(e.target.value as DirectionMode)}
                  className="bg-[#171b24] border border-[#282f3e] rounded px-2 py-1 text-[11px] text-[#dce2ee]"
                >
                  <option value="auto">Auto AI</option>
                  <option value="assisted">AI-Assisted</option>
                  <option value="manual">Manual</option>
                </select>
              </StudioTooltip>

              <StudioTooltip
                title="Bypass AI Voice Director"
                description="Skips the AI acting direction stage and sends raw text straight to the voice generator."
                effect="Check this for plain, fast reads without cinematic acting instructions."
                placement="bottom"
              >
                <label className="flex items-center gap-1.5 text-[11px] text-[#9aa5bc] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.bypassDirector}
                    onChange={onToggleBypassDirector}
                    className="accent-[#5b6cf9]"
                  />
                  <span className="whitespace-nowrap">Bypass AI</span>
                </label>
              </StudioTooltip>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {studioMode === 'pro' && (
            <StudioTooltip
              title="AI Direct Script Only"
              description="Reads your entire script and plans emotions, emphasis words, and dramatic pauses without generating audio yet."
              effect="Lets you review and edit the AI director's notes before spending TTS quota."
              placement="bottom"
            >
              <button
                type="button"
                disabled={isDirecting || isAutoProducing || project.bypassDirector || project.segments.length === 0}
                onClick={onDirectFullScript}
                className="px-2.5 py-1.5 bg-[#1d2333] hover:bg-[#272f44] disabled:opacity-45 border border-[#323c54] text-white text-[11px] font-medium rounded flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#8f9eff]" />
                <span>{isDirecting ? 'Analyzing...' : 'AI Direct'}</span>
              </button>
            </StudioTooltip>
          )}

          {!queue.active && !isAutoProducing ? (
            <>
              <StudioTooltip
                title="One-Click AI Auto-Produce"
                description="Fully automated pipeline! AI analyzes your script's emotions & pauses, optimizes any Romanized Telugu words, generates every voice segment, puts them on the timeline, and turns on Cinematic Master."
                effect="Best one-button choice—just paste your script and click here."
                placement="bottom"
              >
                <button
                  type="button"
                  disabled={project.segments.length === 0 && !project.rawScript.trim()}
                  onClick={onAutoProduce}
                  className="px-3 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-50 text-white text-[11px] font-semibold rounded flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Auto-Produce</span>
                </button>
              </StudioTooltip>

              <StudioTooltip
                title="Generate All Audio"
                description="Generates voiceover audio for every segment using your current preset and emotion settings."
                effect="Skips re-running AI direction if you already like your segment moods."
                placement="bottom"
              >
                <button
                  type="button"
                  disabled={project.segments.length === 0}
                  onClick={() => onGenerateAllSegments(false)}
                  className="px-2.5 py-1.5 bg-[#1d2333] hover:bg-[#272f44] disabled:opacity-50 border border-[#323c54] text-[#e6eaf2] text-[11px] font-medium rounded flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>Generate All</span>
                </button>
              </StudioTooltip>
            </>
          ) : (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono text-[#a6b5ff] tabular-nums whitespace-nowrap">
                {autoProduceStage || `Rendering ${queue.completed}/${queue.total}`}
              </span>
              {queue.active && (
                <>
                  {queue.paused ? (
                    <button
                      type="button"
                      onClick={onResumeQueue}
                      className="px-2.5 py-1.5 bg-[#5b6cf9] text-white text-xs font-medium rounded flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3" /> Resume
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onPauseQueue}
                      className="px-2.5 py-1.5 bg-[#232a3b] text-white text-xs font-medium rounded flex items-center gap-1 cursor-pointer"
                    >
                      <Pause className="w-3 h-3" /> Pause
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onCancelQueue}
                    className="px-2.5 py-1.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 text-xs rounded cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Pro Mode: Inline Direction Tag Inserter; Easy Mode: Clean Script Summary Bar */}
      {studioMode === 'pro' ? (
        <div className="px-3.5 py-1.5 border-b border-[#1f2532] bg-[#101319] flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#78839a] mr-0.5">Tags:</span>
            <select
              aria-label="Emotion tag value"
              value={tagEmotion}
              onChange={(e) => setTagEmotion(e.target.value as EmotionId)}
              className="bg-[#171b24] border border-[#272e3d] rounded px-1.5 py-0.5 text-[11px] text-[#dce2ee]"
            >
              {ALL_EMOTIONS.map((em) => (
                <option key={em.id} value={em.id}>
                  {em.label}
                </option>
              ))}
            </select>
            <StudioTooltip
              title="Insert Emotion Tag"
              description="Inserts an [emotion:...] cue into your selected segment. Never spoken aloud."
              effect="Shifts the acting mood specifically for that line."
            >
              <button
                type="button"
                onClick={() => insertTagIntoSelected(`[emotion:${tagEmotion}]`)}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Emotion
              </button>
            </StudioTooltip>

            <select
              aria-label="Speed tag value"
              value={tagSpeed}
              onChange={(e) => setTagSpeed(e.target.value as 'slow' | 'measured' | 'urgent')}
              className="bg-[#171b24] border border-[#272e3d] rounded px-1.5 py-0.5 text-[11px] text-[#dce2ee]"
            >
              <option value="slow">slow</option>
              <option value="measured">measured</option>
              <option value="urgent">urgent</option>
            </select>
            <StudioTooltip
              title="Insert Speed Tag"
              description="Adds a [speed:...] cue to slow down or speed up the selected segment."
            >
              <button
                type="button"
                onClick={() => insertTagIntoSelected(`[speed:${tagSpeed}]`)}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Speed
              </button>
            </StudioTooltip>

            <input
              type="number"
              aria-label="Pause milliseconds"
              value={tagPauseMs}
              min={200}
              max={4000}
              step={100}
              onChange={(e) => setTagPauseMs(Number(e.target.value) || 1000)}
              className="w-14 bg-[#171b24] border border-[#272e3d] rounded px-1 py-0.5 font-mono text-[11px] text-[#dce2ee] tabular-nums"
            />
            <StudioTooltip
              title="Insert Dramatic Pause Tag"
              description="Adds a timed silence beat ([pause:1200ms]) to build dramatic tension."
            >
              <button
                type="button"
                onClick={() => insertTagIntoSelected(`[pause:${tagPauseMs}ms]`)}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Pause
              </button>
            </StudioTooltip>

            <StudioTooltip title="Insert Whisper Tag" description="Directs the AI narrator to whisper this line intimately.">
              <button
                type="button"
                onClick={() => insertTagIntoSelected('[whisper]')}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Whisper
              </button>
            </StudioTooltip>
            <StudioTooltip title="Insert Emphasis Tag" description="Tells the narrator to punch key words harder.">
              <button
                type="button"
                onClick={() => insertTagIntoSelected('[emphasis]')}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Emphasis
              </button>
            </StudioTooltip>
            <StudioTooltip title="Insert Intensity Tag" description="Sets emotional intensity (0–100) for this segment. Right-click to cycle value.">
              <button
                type="button"
                onClick={() => insertTagIntoSelected(`[intensity:${tagIntensity}]`)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTagIntensity((v) => (v >= 100 ? 60 : v + 10));
                }}
                className="px-1.5 py-0.5 bg-[#1b202d] hover:bg-[#252c3e] border border-[#2c3448] rounded text-[#cfd7ea] cursor-pointer"
              >
                + Int:{tagIntensity}
              </button>
            </StudioTooltip>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px] text-[#838fa6] tabular-nums">
            <span>{scriptMetrics.words}w</span>
            <span aria-hidden="true">·</span>
            <span>{scriptMetrics.characters}c</span>
            <span aria-hidden="true">·</span>
            <span>{formatEstDuration(scriptMetrics.estimatedDurationSec)}</span>
          </div>
        </div>
      ) : (
        <div className="px-3.5 py-1.5 border-b border-[#1f2532] bg-[#101319] flex items-center justify-between gap-3 text-[11px]">
          <span className="text-[#8e9ab2] truncate">
            Step 1: Pick a preset (or click AI Auto-Pick) · Step 2: Edit or paste your script · Step 3: Click <strong className="text-[#b8c4ff] font-medium">AI Auto-Produce</strong>
          </span>
          <div className="flex items-center gap-2 font-mono text-[11px] text-[#838fa6] tabular-nums shrink-0">
            <span>{scriptMetrics.words} words</span>
            <span aria-hidden="true">·</span>
            <span>~{formatEstDuration(scriptMetrics.estimatedDurationSec)}</span>
          </div>
        </div>
      )}

      {/* Queue Failure Recovery Banner */}
      {queue.lastError && (
        <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="truncate">{queue.lastError}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {queue.failedIds.length > 0 && (
              <button
                type="button"
                onClick={() => onGenerateAllSegments(true)}
                className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 rounded text-[11px] font-medium cursor-pointer"
              >
                Retry {queue.failedIds.length} Failed
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchToLiteTts}
              className="px-2.5 py-1 bg-[#1e2433] hover:bg-[#2a3145] text-white rounded text-[11px] cursor-pointer"
            >
              Use Flash-Lite TTS
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Workspace */}
      {editorSubMode === 'raw' ? (
        <div className="flex-1 min-h-0 flex flex-col p-4 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileImportRef.current?.click()}
                className="px-2.5 py-1.5 bg-[#181c24] hover:bg-[#222836] border border-[#2a3140] rounded text-xs text-[#dce2ee] flex items-center gap-1.5 cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                <span>Import TXT / MD / DOCX / SRT</span>
              </button>
              <input
                ref={fileImportRef}
                type="file"
                accept=".txt,.md,.srt,.docx"
                className="hidden"
                onChange={handleImportFile}
              />

              <button
                type="button"
                aria-label="Undo raw script edit"
                disabled={rawHistoryIdx <= 0}
                onClick={handleUndo}
                className="p-1.5 bg-[#181c24] border border-[#2a3140] rounded text-[#c5cedf] disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                aria-label="Redo raw script edit"
                disabled={rawHistoryIdx >= rawHistory.length - 1}
                onClick={handleRedo}
                className="p-1.5 bg-[#181c24] border border-[#2a3140] rounded text-[#c5cedf] disabled:opacity-40 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowFindBar((v) => !v)}
                className="px-2.5 py-1.5 bg-[#181c24] hover:bg-[#222836] border border-[#2a3140] rounded text-xs text-[#c5cedf] flex items-center gap-1 cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" /> Find & Replace
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="max-seg-words" className="text-xs text-[#8a95ad]">
                Max words / segment:
              </label>
              <input
                id="max-seg-words"
                type="number"
                min={15}
                max={160}
                value={maxWordsDraft}
                onChange={(e) => setMaxWordsDraft(Math.max(15, Math.min(160, Number(e.target.value) || 65)))}
                className="w-16 bg-[#181c24] border border-[#2a3140] rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  onSyncRawScriptToSegments(maxWordsDraft);
                  setEditorSubMode('segments');
                }}
                className="px-3 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white text-xs font-semibold rounded cursor-pointer"
              >
                Auto-Segment Script
              </button>
            </div>
          </div>

          {showFindBar && (
            <div className="flex items-center gap-2 p-2 bg-[#141821] border border-[#262d3d] rounded">
              <input
                type="text"
                value={findText}
                onChange={(e) => setFindText(e.target.value)}
                placeholder="Find..."
                className="flex-1 bg-[#0e1117] border border-[#2a3140] rounded px-2.5 py-1 text-xs text-white"
              />
              <input
                type="text"
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                placeholder="Replace with..."
                className="flex-1 bg-[#0e1117] border border-[#2a3140] rounded px-2.5 py-1 text-xs text-white"
              />
              <button
                type="button"
                onClick={handleReplaceAll}
                className="px-3 py-1 bg-[#283044] hover:bg-[#343f59] text-white text-xs rounded cursor-pointer"
              >
                Replace All
              </button>
            </div>
          )}

          {importError && (
            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-3 py-2">
              {importError}
            </div>
          )}

          <textarea
            aria-label="Long-form documentary script editor"
            value={project.rawScript}
            onChange={(e) => pushRawEdit(e.target.value)}
            placeholder="Paste your complete documentary narration script here. Use # Scene 1: Title for automatic scene detection and optional inline direction tags like [emotion:suspenseful] or [pause:1200ms]..."
            className="flex-1 w-full bg-[#131720] border border-[#252c3b] rounded p-4 text-sm text-[#e8ecf4] leading-relaxed font-sans focus:outline-none focus:border-[#5b6cf9] resize-none"
          />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-6">
          {project.scenes.map((scene) => {
            const sceneSegments = project.segments.filter((s) => s.sceneId === scene.id);
            return (
              <section key={scene.id} className="space-y-2.5">
                <div className="flex items-center justify-between gap-3 pb-1.5 border-b border-[#222836]">
                  <div>
                    <h2 className="text-xs font-semibold text-white">{scene.title}</h2>
                    <p className="text-[11px] text-[#7c879f]">{scene.moodSummary}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddSegment(scene.id)}
                    className="px-2.5 py-1 bg-[#181c24] hover:bg-[#222836] border border-[#2a3140] rounded text-[11px] text-[#c8d0e0] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Segment
                  </button>
                </div>

                <div className="space-y-2.5">
                  {sceneSegments.map((seg) => {
                    const isSelected = selectedSegment?.id === seg.id;
                    const activeTake =
                      seg.takes.find((t) => t.id === seg.activeTakeId) ?? seg.takes[0] ?? null;
                    const isPlaying = Boolean(activeTake && playingUrl === activeTake.audioUrl);
                    const parsed = parseInlineDirectives(seg.originalText);
                    const showDirector = Boolean(expandedDirectorIds[seg.id]);

                    return (
                      <div
                        key={seg.id}
                        onClick={() => onSelectSegment(seg.id)}
                        className={`rounded border transition-colors ${
                          isSelected
                            ? 'bg-[#141923] border-[#42508a]'
                            : 'bg-[#12161e] border-[#222836] hover:border-[#2e364a]'
                        }`}
                      >
                        {/* Segment Header Row */}
                        <div className="px-3.5 py-2 border-b border-[#1d2330] flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono text-[#7c88a1] tabular-nums">
                              #{seg.order + 1}
                            </span>

                            {studioMode === 'pro' ? (
                              <>
                                <StudioTooltip
                                  title="Segment Speaker"
                                  description="Chooses which narrator voice speaks this segment."
                                >
                                  <select
                                    aria-label={`Speaker for segment ${seg.order + 1}`}
                                    value={seg.speaker}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      onUpdateSegment(seg.id, { speaker: e.target.value })
                                    }
                                    className="bg-[#181d27] border border-[#2a3140] rounded px-1.5 py-0.5 text-[11px] text-[#e6eaf2]"
                                  >
                                    {project.narrators.map((n) => (
                                      <option key={n.speaker} value={n.speaker}>
                                        {n.speaker} ({n.voiceName})
                                      </option>
                                    ))}
                                  </select>
                                </StudioTooltip>
                                <span className="text-[#8e9bb5]">
                                  · {seg.direction.primaryEmotion} ({seg.direction.intensity}%) · {seg.direction.pacing} · {seg.direction.narrativeRole}
                                </span>
                                {parsed.directives.length > 0 && (
                                  <span className="text-[#8898ff] text-[11px]">
                                    · {parsed.directives.length} inline tag{parsed.directives.length > 1 ? 's' : ''}
                                  </span>
                                )}
                              </>
                            ) : (
                              /* Easy Mode: Direct friendly Mood & Speed pickers right on each line */
                              <>
                                <StudioTooltip
                                  title="Line Emotion"
                                  description="Pick the emotion for just this paragraph."
                                  effect="Lets each part of your story feel calm, suspenseful, sad, or dramatic."
                                >
                                  <select
                                    aria-label={`Emotion for segment ${seg.order + 1}`}
                                    value={seg.direction.primaryEmotion}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        primaryEmotion: e.target.value as EmotionId,
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="bg-[#181d27] border border-[#2a3140] rounded px-2 py-0.5 text-[11px] text-[#e6eaf2]"
                                  >
                                    {ALL_EMOTIONS.map((em) => (
                                      <option key={em.id} value={em.id}>
                                        {em.label}
                                      </option>
                                    ))}
                                  </select>
                                </StudioTooltip>
                                <StudioTooltip
                                  title="Line Pace"
                                  description="Controls how slowly or quickly this line is delivered."
                                  effect="Slow = cinematic tension; Urgent = fast excitement."
                                >
                                  <select
                                    aria-label={`Pace for segment ${seg.order + 1}`}
                                    value={seg.direction.pacing}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        pacing: e.target.value as SegmentDirection['pacing'],
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="bg-[#181d27] border border-[#2a3140] rounded px-2 py-0.5 text-[11px] text-[#c7d1e6]"
                                  >
                                    <option value="very-slow">Very Slow</option>
                                    <option value="slow">Slow</option>
                                    <option value="measured">Balanced</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="urgent">Fast / Urgent</option>
                                  </select>
                                </StudioTooltip>
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {activeTake && (
                              <StudioTooltip
                                title="Listen to This Segment"
                                description="Plays the generated voiceover for this segment with your studio sound polish."
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isPlaying) onStopAudio();
                                    else onPlayAudioUrl(activeTake.audioUrl);
                                  }}
                                  className="px-2.5 py-1 bg-[#1e2536] hover:bg-[#2a334a] border border-[#313c57] text-white text-[11px] rounded inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {isPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                  <span>{isPlaying ? 'Stop' : `${activeTake.durationSec.toFixed(1)}s`}</span>
                                </button>
                              </StudioTooltip>
                            )}

                            <StudioTooltip
                              title={activeTake ? 'Regenerate Segment Voice' : 'Generate Segment Voice'}
                              description="Creates a studio AI voice recording for just this paragraph."
                              effect="Automatically updates the timeline clip when finished."
                            >
                              <button
                                type="button"
                                disabled={seg.status === 'generating'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onGenerateSegment(seg.id);
                                }}
                                className="px-2.5 py-1 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-50 text-white text-[11px] font-medium rounded inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Wand2 className="w-3 h-3" />
                                <span>{seg.status === 'generating' ? 'Rendering...' : activeTake ? 'Regenerate' : 'Generate'}</span>
                              </button>
                            </StudioTooltip>

                            <StudioTooltip
                              title="Generate 3 Contrasting Takes (A/B/C)"
                              description="Creates 3 different acting performances (Suspenseful, Authoritative, Dramatic) so you can pick your favorite."
                              effect="Opens the Takes comparison view once ready."
                            >
                              <button
                                type="button"
                                disabled={seg.status === 'generating'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onGenerateMultipleTakes(seg.id);
                                }}
                                className="px-2 py-1 bg-[#191e29] hover:bg-[#242b3c] border border-[#2a3244] text-[#cfd7ea] text-[11px] rounded cursor-pointer disabled:opacity-50"
                              >
                                A/B/C
                              </button>
                            </StudioTooltip>

                            {project.segments.length > 1 && (
                              <StudioTooltip
                                title="Delete Segment"
                                description="Removes this paragraph and its audio clip from the timeline."
                              >
                                <button
                                  type="button"
                                  aria-label={`Delete segment ${seg.order + 1}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDeleteSegment(seg.id);
                                  }}
                                  className="p-1 text-[#667188] hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </StudioTooltip>
                            )}
                          </div>
                        </div>

                        {/* Script & Pronunciation Editing Body */}
                        <div className="p-3.5 space-y-2.5">
                          <div>
                            <label
                              htmlFor={`orig-${seg.id}`}
                              className="sr-only"
                            >
                              Segment {seg.order + 1} Original Script
                            </label>
                            <textarea
                              id={`orig-${seg.id}`}
                              rows={2}
                              value={seg.originalText}
                              onChange={(e) =>
                                onUpdateSegment(seg.id, { originalText: e.target.value })
                              }
                              className="w-full bg-[#0e1117] border border-[#242b3a] rounded px-3 py-2 text-[13.5px] text-[#edf0f7] leading-relaxed focus:outline-none focus:border-[#5b6cf9] resize-y"
                            />
                          </div>

                          {/* Pronunciation row: Always visible in Pro Mode; inside collapsible in Easy Mode */}
                          {(studioMode === 'pro' || showDirector) && (
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                                  <label
                                    htmlFor={`pron-${seg.id}`}
                                    className="text-[11px] text-[#838fa6]"
                                  >
                                    Spoken Pronunciation Text {seg.customPronunciation ? '(Custom Override)' : '(Auto-synced)'}
                                  </label>
                                  <div className="flex items-center gap-2.5">
                                    {seg.customPronunciation && (
                                      <StudioTooltip
                                        title="Sync Pronunciation to Script"
                                        description="Clears your manual pronunciation override so this box automatically follows your script edits again."
                                      >
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onResetPronunciation(seg.id);
                                          }}
                                          className="text-[11px] text-[#8f9ab0] hover:text-white cursor-pointer"
                                        >
                                          Reset Sync
                                        </button>
                                      </StudioTooltip>
                                    )}
                                    <StudioTooltip
                                      title="Optimize Romanized Telugu & Indian Terms"
                                      description="Uses AI to convert Romanized Telugu words (like 'jarigina charitra') into native Telugu script so the voice pronounces them naturally while keeping English terms intact."
                                      effect="Your original script above stays untouched."
                                    >
                                      <button
                                        type="button"
                                        disabled={optimizingSegId === seg.id}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOptimizePronunciation(seg.id);
                                        }}
                                        className="text-[11px] text-[#95a4ff] hover:text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                      >
                                        <Languages className="w-3 h-3" />
                                        <span>
                                          {optimizingSegId === seg.id
                                            ? 'Optimizing...'
                                            : 'Optimize Telugu / Pronunciation'}
                                        </span>
                                      </button>
                                    </StudioTooltip>
                                  </div>
                                </div>
                                <input
                                  id={`pron-${seg.id}`}
                                  type="text"
                                  value={seg.pronunciationText}
                                  onChange={(e) =>
                                    onUpdateSegment(seg.id, {
                                      pronunciationText: e.target.value,
                                      customPronunciation: true,
                                    })
                                  }
                                  placeholder="Auto-synced with your script + pronunciation dictionary..."
                                  className="w-full bg-[#10131a] border border-[#222836] rounded px-2.5 py-1.5 text-xs text-[#c7d1e6] focus:outline-none focus:border-[#5b6cf9]"
                                />
                              </div>
                            </div>
                          )}

                          {/* Error feedback if segment failed */}
                          {seg.status === 'error' && seg.errorMessage && (
                            <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
                              <span>{seg.errorMessage}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onGenerateSegment(seg.id);
                                }}
                                className="text-rose-200 underline cursor-pointer shrink-0"
                              >
                                Retry
                              </button>
                            </div>
                          )}

                          {/* Collapsible AI Voice Director Notes / Fine-Tuning */}
                          <div className="pt-1 border-t border-[#1d2330]">
                            <StudioTooltip
                              title={studioMode === 'easy' ? 'Fine-Tune Pronunciation & Acting' : 'AI Voice Director Notes'}
                              description="Expand to customize pause length, Telugu pronunciation text, or write acting directions for this line."
                              className="block w-full"
                            >
                              <button
                                type="button"
                                aria-expanded={showDirector}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedDirectorIds((prev) => ({
                                    ...prev,
                                    [seg.id]: !prev[seg.id],
                                  }));
                                }}
                                className="w-full flex items-center justify-between text-[11px] text-[#8d98b0] hover:text-[#dce2ee] cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5 truncate">
                                  {showDirector ? (
                                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                  <span className="font-medium text-[#b5bfd4]">
                                    {studioMode === 'easy' ? 'Fine-tune pronunciation & director note:' : 'Director Note:'}
                                  </span>
                                  <span className="truncate">{seg.direction.deliveryNote}</span>
                                </span>
                                <span className="font-mono text-[#717d95] shrink-0 ml-2 tabular-nums">
                                  Pause {seg.direction.pauseAfterMs}ms
                                </span>
                              </button>
                            </StudioTooltip>

                            {showDirector && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="mt-2.5 grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs pt-2 border-t border-[#1c212e]"
                              >
                                <div>
                                  <label className="block text-[11px] text-[#7c879f] mb-1">
                                    Primary Emotion
                                  </label>
                                  <select
                                    value={seg.direction.primaryEmotion}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        primaryEmotion: e.target.value as EmotionId,
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="w-full bg-[#171b24] border border-[#282f3e] rounded px-2 py-1 text-xs text-white"
                                  >
                                    {ALL_EMOTIONS.map((em) => (
                                      <option key={em.id} value={em.id}>
                                        {em.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[11px] text-[#7c879f] mb-1">
                                    Pacing
                                  </label>
                                  <select
                                    value={seg.direction.pacing}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        pacing: e.target.value as SegmentDirection['pacing'],
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="w-full bg-[#171b24] border border-[#282f3e] rounded px-2 py-1 text-xs text-white"
                                  >
                                    <option value="very-slow">Very Slow</option>
                                    <option value="slow">Slow</option>
                                    <option value="measured">Measured</option>
                                    <option value="moderate">Moderate</option>
                                    <option value="urgent">Urgent</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[11px] text-[#7c879f] mb-1">
                                    Pause After (ms)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={5000}
                                    step={50}
                                    value={seg.direction.pauseAfterMs}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        pauseAfterMs: Math.max(0, Number(e.target.value) || 0),
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="w-full bg-[#171b24] border border-[#282f3e] rounded px-2 py-1 text-xs font-mono text-white tabular-nums"
                                  />
                                </div>
                                <div className="md:col-span-3">
                                  <label className="block text-[11px] text-[#7c879f] mb-1">
                                    Acting & Continuity Note
                                  </label>
                                  <input
                                    type="text"
                                    value={seg.direction.deliveryNote}
                                    onChange={(e) =>
                                      onUpdateSegmentDirection(seg.id, {
                                        deliveryNote: e.target.value,
                                        isEditedByUser: true,
                                      })
                                    }
                                    className="w-full bg-[#171b24] border border-[#282f3e] rounded px-2.5 py-1 text-xs text-[#e6eaf2]"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
};
