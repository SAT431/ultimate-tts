import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import {
  CINEMATIC_MASTER_PROFILE,
  CINEMATIC_PRESETS,
  createDefaultVoiceProfile,
  createSeedProject,
  DEFAULT_MASTERING,
  GEMINI_VOICE_LIBRARY,
} from './data/presets';
import { studioAudio } from './engine/audioEngine';
import { fileToBase64 } from './engine/fileImport';
import {
  applyPronunciationDictionary,
  compileTtsStyleDirective,
  detectRomanizedTelugu,
  parseInlineDirectives,
  segmentScriptIntoScenes,
  syncSegmentTextUpdate,
} from './engine/scriptEngine';
import { studioApi } from './engine/studioApi';
import type {
  ApiRequestLog,
  AudioTake,
  CinematicPreset,
  ExportRecord,
  MasteringSettings,
  ModelAvailability,
  Project,
  PronunciationEntry,
  RateLimitConfig,
  ScriptSegment,
  SegmentDirection,
  StudioExperienceMode,
  TimelineClip,
  TrackState,
  VoiceProfile,
} from './types/studio';
import { TopBar, type CenterTab } from './components/TopBar';
import { LeftSidebar } from './components/LeftSidebar';
import { RightControlPanel } from './components/RightControlPanel';
import { ScriptWorkspace, type QueueState } from './components/ScriptWorkspace';
import { AudioTimeline } from './components/AudioTimeline';
import { ExportModal } from './components/ExportModal';
import { HoverGuideProvider, useHoverGuide } from './components/StudioTooltip';

const FAVORITE_VOICES_KEY = 'nebullyte_favorite_voices_v1';
const STUDIO_MODE_KEY = 'nebullyte_studio_mode_v1';

const HoverGuideBar: React.FC<{ studioMode: StudioExperienceMode }> = ({ studioMode }) => {
  const { activeTip } = useHoverGuide();
  return (
    <footer
      aria-live="polite"
      className="h-7 shrink-0 bg-[#0d1017] border-t border-[#202634] px-3.5 flex items-center justify-between gap-4 text-[11px] select-none"
    >
      <div className="flex items-center gap-2 min-w-0 truncate">
        <HelpCircle className="w-3.5 h-3.5 text-[#7f95ff] shrink-0" />
        {activeTip ? (
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <span className="font-semibold text-[#edf1fb] shrink-0">{activeTip.title}:</span>
            <span className="text-[#b8c3d9] truncate">{activeTip.description}</span>
            {activeTip.effect && (
              <span className="text-[#8fa4ff] truncate hidden xl:inline">
                — {activeTip.effect}
              </span>
            )}
          </div>
        ) : (
          <span className="text-[#8e9ab2] truncate">
            Hover over any button, slider, preset, or control to see how it changes your voiceover · Press Space to play/pause
          </span>
        )}
      </div>
      <span className="text-[10px] text-[#7c88a1] shrink-0 font-mono">
        {studioMode === 'easy' ? 'Easy Mode · Guided' : 'Pro Mode · Full Studio'}
      </span>
    </footer>
  );
};

function buildNarrationClipsFromSegments(project: Project): TimelineClip[] {
  const existingNonNarration = project.timelineClips.filter((c) => c.trackId !== 'narration');
  const narrationClips: TimelineClip[] = [];
  let cursor = 0;

  for (const seg of project.segments) {
    const activeTake = seg.takes.find((t) => t.id === seg.activeTakeId) ?? seg.takes[0];
    if (!activeTake) continue;
    const beforeSec = Math.max(0, (seg.direction.pauseBeforeMs || 0) / 1000);
    cursor += beforeSec;
    const cleanSnippet = parseInlineDirectives(seg.originalText).cleanText.slice(0, 34);
    narrationClips.push({
      id: `clip-${seg.id}`,
      trackId: 'narration',
      segmentId: seg.id,
      takeId: activeTake.id,
      name: `S${seg.order + 1}: ${cleanSnippet}${cleanSnippet.length >= 34 ? '...' : ''}`,
      audioUrl: activeTake.audioUrl,
      audioFileId: activeTake.audioFileId,
      startSec: Math.round(cursor * 100) / 100,
      durationSec: Math.max(0.2, activeTake.durationSec),
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: 0.04,
      fadeOutSec: 0.06,
      crossfadeSec: 0.08,
      gainDb: 0,
      peaks: activeTake.peaks,
    });
    cursor += Math.max(0.2, activeTake.durationSec) + Math.max(0.15, (seg.direction.pauseAfterMs || 450) / 1000);
  }

  return [...narrationClips, ...existingNonNarration];
}

export default function App() {
  const [projects, setProjects] = useState<Project[]>(() => [createSeedProject()]);
  const [activeProjectId, setActiveProjectId] = useState<string>('proj-silent-corridor');
  const [customPresets, setCustomPresets] = useState<CinematicPreset[]>([]);
  const [favoriteVoices, setFavoriteVoices] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(FAVORITE_VOICES_KEY);
      return stored ? (JSON.parse(stored) as string[]) : ['Charon', 'Kore', 'Fenrir'];
    } catch {
      return ['Charon', 'Kore', 'Fenrir'];
    }
  });

  const [studioMode, setStudioMode] = useState<StudioExperienceMode>(() => {
    try {
      const stored = localStorage.getItem(STUDIO_MODE_KEY);
      return stored === 'pro' ? 'pro' : 'easy';
    } catch {
      return 'easy';
    }
  });
  const [centerTab, setCenterTab] = useState<CenterTab>('script');
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>('seg-1');
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [showBottom, setShowBottom] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);

  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [studioNotice, setStudioNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  const [isDirecting, setIsDirecting] = useState(false);
  const [isAutoSettingUp, setIsAutoSettingUp] = useState(false);
  const [isAutoProducing, setIsAutoProducing] = useState(false);
  const [autoProduceStage, setAutoProduceStage] = useState<string | null>(null);
  const [optimizingSegId, setOptimizingSegId] = useState<string | null>(null);
  const [inspectingSegId, setInspectingSegId] = useState<string | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);

  // Playback & live metering state
  const [isTimelinePlaying, setIsTimelinePlaying] = useState(false);
  const [playingSingleUrl, setPlayingSingleUrl] = useState<string | null>(null);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [meterDb, setMeterDb] = useState({ peakDb: -60, rmsDb: -60 });

  // API status & logs
  const [modelsStatus, setModelsStatus] = useState<{
    connected: boolean;
    keyConfigured: boolean;
    models: ModelAvailability[];
    error?: string;
    cacheEntries: number;
    rateLimit: RateLimitConfig;
  } | null>(null);
  const [apiLogs, setApiLogs] = useState<ApiRequestLog[]>([]);
  const [checkingModels, setCheckingModels] = useState(false);

  // Long-form generation queue state & refs
  const [queue, setQueue] = useState<QueueState>({
    active: false,
    paused: false,
    total: 0,
    completed: 0,
    failedIds: [],
    currentSegmentId: null,
    lastError: null,
  });
  const queueControlRef = useRef({ paused: false, cancelled: false });
  const saveTimerRef = useRef<number | null>(null);
  const hasLoadedInitialRef = useRef(false);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activeProjectRef = useRef(activeProject);
  activeProjectRef.current = activeProject;

  const refreshLogsAndModels = useCallback(async () => {
    setCheckingModels(true);
    try {
      const [status, logsData] = await Promise.all([
        studioApi.getModelsStatus(),
        studioApi.getLogs(),
      ]);
      setModelsStatus(status);
      setApiLogs(logsData.logs);
    } catch {
      // keep existing state
    } finally {
      setCheckingModels(false);
    }
  }, []);

  // Initial load from SQLite server
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedProjects, loadedPresets] = await Promise.all([
          studioApi.listProjects(),
          studioApi.listCustomPresets(),
        ]);
        if (!mounted) return;
        if (loadedProjects.length > 0) {
          setProjects(loadedProjects);
          setActiveProjectId(loadedProjects[0].id);
          setSelectedSegmentId(loadedProjects[0].segments[0]?.id ?? null);
        }
        setCustomPresets(loadedPresets);
        hasLoadedInitialRef.current = true;
      } catch {
        hasLoadedInitialRef.current = true;
      }
      await refreshLogsAndModels();
    })();
    return () => {
      mounted = false;
    };
  }, [refreshLogsAndModels]);

  // Apply live mastering DSP settings whenever they change
  useEffect(() => {
    studioAudio.applyMastering(activeProject.mastering);
  }, [activeProject.mastering]);

  // Real-time playhead & meter loop only while playing
  useEffect(() => {
    if (!isTimelinePlaying && !playingSingleUrl) {
      setMeterDb({ peakDb: -60, rmsDb: -60 });
      return;
    }
    let rafId = 0;
    const tick = () => {
      if (studioAudio.isPlaying()) {
        if (isTimelinePlaying) {
          setPlayheadSec(studioAudio.getCurrentTime());
        }
        setMeterDb(studioAudio.getLiveMeter());
        rafId = requestAnimationFrame(tick);
      } else {
        setIsTimelinePlaying(false);
        setPlayingSingleUrl(null);
        setMeterDb({ peakDb: -60, rmsDb: -60 });
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isTimelinePlaying, playingSingleUrl]);

  // Persist favorites and studio experience mode locally
  useEffect(() => {
    try {
      localStorage.setItem(FAVORITE_VOICES_KEY, JSON.stringify(favoriteVoices));
    } catch {
      // ignore storage error
    }
  }, [favoriteVoices]);

  useEffect(() => {
    try {
      localStorage.setItem(STUDIO_MODE_KEY, studioMode);
    } catch {
      // ignore storage error
    }
  }, [studioMode]);

  // Mutate active project & schedule SQLite autosave
  const mutateActiveProject = useCallback((updater: (prev: Project) => Project) => {
    setProjects((prevList) => {
      let updatedProj: Project | null = null;
      const nextList = prevList.map((p) => {
        if (p.id !== activeProjectRef.current.id) return p;
        updatedProj = { ...updater(p), updatedAt: new Date().toISOString() };
        return updatedProj;
      });
      if (updatedProj && hasLoadedInitialRef.current) {
        const toSave = updatedProj;
        setSaveStatus('saving');
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(async () => {
          try {
            await studioApi.saveProject(toSave);
            setSaveStatus('saved');
          } catch {
            setSaveStatus('error');
          }
        }, 450);
      }
      return nextList;
    });
  }, []);

  // Keyboard shortcut: Space to play/pause timeline when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (studioAudio.isPlaying()) {
          studioAudio.stop();
          setIsTimelinePlaying(false);
          setPlayingSingleUrl(null);
        } else {
          void handleTimelinePlayToggle();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Helper to resolve preset guidance
  const activePreset = useMemo(() => {
    const all = [...CINEMATIC_PRESETS, ...customPresets];
    return all.find((p) => p.id === activeProject.presetId) ?? CINEMATIC_PRESETS[0];
  }, [activeProject.presetId, customPresets]);

  // --- Project management handlers ---
  const handleCreateProject = async (name: string) => {
    const now = new Date().toISOString();
    const id = `proj-${Date.now().toString(36)}`;
    const fresh: Project = {
      ...createSeedProject(),
      id,
      name,
      description: 'New documentary narration project',
      createdAt: now,
      updatedAt: now,
      rawScript: '# Scene 1: Opening Hook\n[emotion:suspenseful] Paste or type your documentary narration here.',
      scenes: [{ id: 'scene-1', title: 'Scene 1: Opening Hook', order: 0, moodSummary: 'Opening sequence' }],
      segments: [
        {
          id: `seg-${Date.now().toString(36)}`,
          sceneId: 'scene-1',
          order: 0,
          speaker: 'Narrator',
          originalText: '[emotion:suspenseful] Paste or type your documentary narration here.',
          pronunciationText: 'Paste or type your documentary narration here.',
          language: 'English',
          direction: {
            primaryEmotion: 'suspenseful',
            intensity: 68,
            pacing: 'measured',
            emphasisWords: [],
            breathPoints: [],
            pauseBeforeMs: 200,
            pauseAfterMs: 600,
            narrativeRole: 'hook',
            deliveryNote: 'Measured, engaging documentary opening.',
            continuityNote: 'Establishes narrator tone.',
            stylePrompt: 'Suspenseful documentary narrator, measured cadence.',
          },
          takes: [],
          activeTakeId: null,
          status: 'idle',
        },
      ],
      timelineClips: [],
      exportHistory: [],
    };
    setProjects((prev) => [fresh, ...prev]);
    setActiveProjectId(fresh.id);
    setSelectedSegmentId(fresh.segments[0].id);
    await studioApi.saveProject(fresh).catch(() => {});
  };

  const handleDuplicateProject = async (id: string) => {
    const src = projects.find((p) => p.id === id);
    if (!src) return;
    const copy: Project = {
      ...structuredClone(src),
      id: `proj-${Date.now().toString(36)}`,
      name: `${src.name} (Copy)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setProjects((prev) => [copy, ...prev]);
    setActiveProjectId(copy.id);
    await studioApi.saveProject(copy).catch(() => {});
  };

  const handleRenameProject = async (id: string, name: string) => {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, name, updatedAt: new Date().toISOString() };
        void studioApi.saveProject(next).catch(() => {});
        return next;
      })
    );
  };

  const handleDeleteProject = async (id: string) => {
    if (projects.length <= 1) return;
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== id);
      if (activeProjectId === id && remaining[0]) {
        setActiveProjectId(remaining[0].id);
        setSelectedSegmentId(remaining[0].segments[0]?.id ?? null);
      }
      return remaining;
    });
    await studioApi.deleteProject(id).catch(() => {});
  };

  const handleImportProjectBackup = async (imported: Project) => {
    const clean: Project = {
      ...imported,
      id: `proj-${Date.now().toString(36)}`,
      updatedAt: new Date().toISOString(),
    };
    setProjects((prev) => [clean, ...prev]);
    setActiveProjectId(clean.id);
    setSelectedSegmentId(clean.segments[0]?.id ?? null);
    await studioApi.saveProject(clean).catch(() => {});
    setStudioNotice({ kind: 'info', text: `Restored project "${clean.name}" into local SQLite storage.` });
  };

  // --- Preset handlers ---
  const handleApplyPreset = (preset: CinematicPreset) => {
    mutateActiveProject((p) => ({
      ...p,
      presetId: preset.id,
      voiceProfile: {
        ...p.voiceProfile,
        characteristics: {
          ...p.voiceProfile.characteristics,
          ...preset.characteristics,
        },
        performance: {
          ...p.voiceProfile.performance,
          ...preset.performance,
        },
        emotions: preset.emotions.length > 0 ? [...preset.emotions] : p.voiceProfile.emotions,
      },
      mastering: {
        ...p.mastering,
        ...preset.mastering,
      },
    }));
    setStudioNotice({ kind: 'info', text: `Applied preset "${preset.name}".` });
  };

  const handleSaveCustomPreset = async (name: string, description: string) => {
    const p = activeProjectRef.current;
    const preset: CinematicPreset = {
      id: `custom-${Date.now().toString(36)}`,
      name,
      category: 'Custom',
      description,
      isCustom: true,
      directorGuidance: activePreset.directorGuidance,
      pacingLabel: `${p.voiceProfile.performance.targetWpm} WPM · Custom`,
      characteristics: { ...p.voiceProfile.characteristics },
      performance: { ...p.voiceProfile.performance },
      emotions: [...p.voiceProfile.emotions],
      mastering: { ...p.mastering },
    };
    setCustomPresets((prev) => [...prev, preset]);
    await studioApi.saveCustomPreset(preset).catch(() => {});
    setStudioNotice({ kind: 'info', text: `Saved custom preset "${name}".` });
  };

  // --- AI Stage 1: Cinematic Voice Director ---
  const handleDirectFullScript = async () => {
    const proj = activeProjectRef.current;
    if (proj.segments.length === 0) return;
    setIsDirecting(true);
    setStudioNotice(null);
    try {
      const res = await studioApi.directScript({
        model: proj.directorModel,
        presetName: activePreset.name,
        presetGuidance: activePreset.directorGuidance,
        segments: proj.segments.map((s) => ({
          id: s.id,
          sceneId: s.sceneId,
          speaker: s.speaker,
          originalText: s.originalText,
        })),
      });
      const dirMap = new Map(res.directions.map((d) => [d.segmentId, d.direction]));
      mutateActiveProject((p) => ({
        ...p,
        segments: p.segments.map((seg) => {
          const nextDir = dirMap.get(seg.id);
          if (!nextDir) return seg;
          if (p.directionMode === 'assisted' && seg.direction.isEditedByUser) {
            return seg; // Respect manual overrides in AI-assisted mode
          }
          return { ...seg, direction: nextDir };
        }),
      }));
      setStudioNotice({
        kind: 'info',
        text: `AI Voice Director analyzed ${res.directions.length} segments for continuous cinematic pacing.`,
      });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'AI Voice Direction failed.',
      });
    } finally {
      setIsDirecting(false);
      void refreshLogsAndModels();
    }
  };

  // --- AI Auto-Pick Preset & Voice ---
  const handleAutoSetupPreset = async () => {
    const proj = activeProjectRef.current;
    const scriptText =
      proj.segments.map((s) => s.originalText).join('\n').trim() || proj.rawScript.trim();
    if (!scriptText) {
      setStudioNotice({
        kind: 'info',
        text: 'Add or paste some script text first so AI can pick the best preset and voice.',
      });
      return;
    }

    setIsAutoSettingUp(true);
    setStudioNotice(null);
    try {
      const allPresets = [...CINEMATIC_PRESETS, ...customPresets];
      const result = await studioApi.autoSetup({
        model: proj.directorModel,
        script: scriptText,
        presets: allPresets.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          description: p.description,
        })),
        voices: GEMINI_VOICE_LIBRARY.map((v) => ({
          voiceName: v.voiceName,
          gender: v.gender,
          timbre: v.timbre,
          suitability: v.suitability,
        })),
      });

      const chosenPreset =
        allPresets.find((p) => p.id === result.presetId) ?? allPresets[0];
      const chosenVoice =
        GEMINI_VOICE_LIBRARY.find((v) => v.voiceName === result.voiceName)?.voiceName ??
        proj.voiceProfile.characteristics.voiceName;

      mutateActiveProject((p) => ({
        ...p,
        presetId: chosenPreset.id,
        voiceProfile: {
          ...p.voiceProfile,
          characteristics: {
            ...p.voiceProfile.characteristics,
            ...chosenPreset.characteristics,
            voiceName: chosenVoice,
            accent: result.accent || chosenPreset.characteristics.accent || p.voiceProfile.characteristics.accent,
          },
          performance: {
            ...p.voiceProfile.performance,
            ...chosenPreset.performance,
          },
          emotions: result.primaryEmotion
            ? [
                {
                  emotion: result.primaryEmotion,
                  intensity: chosenPreset.emotions[0]?.intensity ?? 72,
                },
                ...chosenPreset.emotions
                  .filter((e) => e.emotion !== result.primaryEmotion)
                  .slice(0, 1),
              ]
            : chosenPreset.emotions.length > 0
              ? [...chosenPreset.emotions]
              : p.voiceProfile.emotions,
        },
        narrators: p.narrators.map((n, idx) =>
          idx === 0 ? { ...n, voiceName: chosenVoice } : n
        ),
        mastering: {
          ...p.mastering,
          ...chosenPreset.mastering,
        },
      }));

      setStudioNotice({
        kind: 'info',
        text: `AI selected "${chosenPreset.name}" with ${chosenVoice} (${result.accent}): ${result.reason}`,
      });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'AI Auto-Pick failed.',
      });
    } finally {
      setIsAutoSettingUp(false);
      void refreshLogsAndModels();
    }
  };

  // --- Romanized Telugu / Pronunciation Optimizer ---
  const handleOptimizePronunciation = async (segmentId: string) => {
    const proj = activeProjectRef.current;
    const seg = proj.segments.find((s) => s.id === segmentId);
    if (!seg) return;
    setOptimizingSegId(segmentId);
    setStudioNotice(null);
    try {
      const res = await studioApi.optimizePronunciation({
        model: proj.directorModel,
        text: seg.originalText,
        language: proj.voiceProfile.characteristics.accent,
      });
      const withDict = applyPronunciationDictionary(
        res.pronunciationText,
        proj.pronunciationDictionary
      );
      mutateActiveProject((p) => ({
        ...p,
        segments: p.segments.map((s) =>
          s.id === segmentId
            ? { ...s, pronunciationText: withDict, customPronunciation: true }
            : s
        ),
      }));
      setStudioNotice({ kind: 'info', text: res.notes });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Pronunciation optimization failed.',
      });
    } finally {
      setOptimizingSegId(null);
      void refreshLogsAndModels();
    }
  };

  // --- One-Click AI Auto-Produce Pipeline ---
  const handleAutoProduce = async () => {
    if (isAutoProducing || queue.active) return;
    setIsAutoProducing(true);
    setStudioNotice(null);
    try {
      let proj = activeProjectRef.current;
      // Auto-segment if user only pasted into Raw Script
      if (proj.segments.length === 0 && proj.rawScript.trim().length > 0) {
        setAutoProduceStage('Splitting script into scenes...');
        const { scenes, segments } = segmentScriptIntoScenes(
          proj.rawScript,
          proj.maxSegmentWords || 55,
          proj.pronunciationDictionary
        );
        mutateActiveProject((p) => ({ ...p, scenes, segments }));
        await new Promise((r) => setTimeout(r, 60));
        proj = activeProjectRef.current;
      }

      if (proj.segments.length === 0) {
        setStudioNotice({
          kind: 'info',
          text: 'Add at least one script segment before running AI Auto-Produce.',
        });
        return;
      }

      // Step 1: AI Voice Direction
      if (!proj.bypassDirector) {
        setAutoProduceStage('Step 1/4: Directing emotions & pacing...');
        await handleDirectFullScript();
      }

      // Step 2: Automatic Romanized Telugu pronunciation optimization when detected
      const teluguSegments = activeProjectRef.current.segments.filter(
        (s) => !s.customPronunciation && detectRomanizedTelugu(s.originalText)
      );
      if (teluguSegments.length > 0) {
        setAutoProduceStage(
          `Step 2/4: Polishing Telugu pronunciation (${teluguSegments.length})...`
        );
        for (const seg of teluguSegments) {
          await handleOptimizePronunciation(seg.id);
        }
      }

      // Step 3: Generate voices for all segments
      const targetIds = activeProjectRef.current.segments
        .filter((s) => s.originalText.trim().length > 0)
        .map((s) => s.id);
      setAutoProduceStage(`Step 3/4: Generating ${targetIds.length} studio voice clip(s)...`);
      await runBatchQueue(targetIds);

      // Step 4: Activate Cinematic Master & sync timeline clips
      setAutoProduceStage('Step 4/4: Applying Cinematic Master & syncing timeline...');
      mutateActiveProject((p) => ({
        ...p,
        mastering: {
          ...p.mastering,
          ...CINEMATIC_MASTER_PROFILE,
          bypassAll: false,
          cinematicMasterActive: true,
        },
        timelineClips: buildNarrationClipsFromSegments(p),
      }));

      setStudioNotice({
        kind: 'info',
        text: 'AI Auto-Produce finished! Your voices are directed, generated, mastered, and ready on the timeline.',
      });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'AI Auto-Produce stopped with an error.',
      });
    } finally {
      setIsAutoProducing(false);
      setAutoProduceStage(null);
    }
  };

  // --- AI Stage 2: Voice Actor Speech Generation ---
  const generateSingleSegmentInternal = async (
    segmentId: string,
    opts?: { takeLabel?: string; styleOverride?: string; bypassCache?: boolean }
  ): Promise<boolean> => {
    const proj = activeProjectRef.current;
    const idx = proj.segments.findIndex((s) => s.id === segmentId);
    if (idx < 0) return false;
    const seg = proj.segments[idx];

    mutateActiveProject((p) => ({
      ...p,
      segments: p.segments.map((s) =>
        s.id === segmentId ? { ...s, status: 'generating', errorMessage: undefined } : s
      ),
    }));

    try {
      const parsed = parseInlineDirectives(seg.pronunciationText.trim() || seg.originalText);
      const spokenText = applyPronunciationDictionary(
        parsed.cleanText,
        proj.pronunciationDictionary
      );

      const narratorVoice =
        proj.narrators.find((n) => n.speaker === seg.speaker)?.voiceName ||
        proj.voiceProfile.characteristics.voiceName;

      const prevText = idx > 0 ? proj.segments[idx - 1].originalText : undefined;
      const nextText = idx < proj.segments.length - 1 ? proj.segments[idx + 1].originalText : undefined;

      const stylePrompt =
        opts?.styleOverride ??
        (proj.bypassDirector
          ? `${proj.voiceProfile.characteristics.accent} narrator`
          : compileTtsStyleDirective(
              proj.voiceProfile,
              seg,
              activePreset.directorGuidance,
              prevText,
              nextText
            ));

      const res = await studioApi.generateTts({
        model: proj.ttsModel,
        text: spokenText,
        voiceName: narratorVoice,
        stylePrompt,
        speaker: seg.speaker,
        bypassCache: opts?.bypassCache,
      });

      const takeIndex = seg.takes.length;
      const takeLetter = String.fromCharCode(65 + (takeIndex % 26));
      const newTake: AudioTake = {
        id: `take-${Date.now().toString(36)}-${takeIndex}`,
        label: opts?.takeLabel || `Take ${takeLetter}`,
        styleSummary: opts?.takeLabel
          ? opts.takeLabel
          : `${seg.direction.primaryEmotion} · ${seg.direction.pacing}${res.fromCache ? ' (Cached)' : ''}`,
        model: proj.ttsModel,
        voiceName: narratorVoice,
        createdAt: new Date().toISOString(),
        durationSec: res.durationSec,
        sampleRate: res.sampleRate,
        audioFileId: res.audioFileId,
        audioUrl: res.audioUrl,
        peaks: res.peaks,
        peakDb: res.peakDb,
        rmsDb: res.rmsDb,
        hasClipping: res.hasClipping,
      };

      mutateActiveProject((p) => {
        const nextSegments = p.segments.map((s) =>
          s.id === segmentId
            ? {
                ...s,
                status: 'ready' as const,
                errorMessage: undefined,
                takes: [...s.takes, newTake],
                activeTakeId: newTake.id,
              }
            : s
        );
        const updatedProj = { ...p, segments: nextSegments };
        return {
          ...updatedProj,
          timelineClips: buildNarrationClipsFromSegments(updatedProj),
        };
      });

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'TTS generation failed.';
      const isRateLimit = Boolean((err as { isRateLimit?: boolean }).isRateLimit);
      mutateActiveProject((p) => ({
        ...p,
        segments: p.segments.map((s) =>
          s.id === segmentId ? { ...s, status: 'error', errorMessage: msg } : s
        ),
      }));
      setStudioNotice({ kind: 'error', text: msg });
      if (isRateLimit) {
        queueControlRef.current.paused = true;
        setQueue((q) => ({ ...q, paused: true, lastError: msg }));
      }
      return false;
    } finally {
      void refreshLogsAndModels();
    }
  };

  // Generate 3 contrasting A/B/C takes for a single segment
  const handleGenerateMultipleTakes = async (segmentId: string) => {
    setSelectedSegmentId(segmentId);
    const variants = [
      {
        label: 'Take A — Deep & Suspenseful',
        style:
          'Deep baritone documentary narrator, slow deliberate suspense, hushed tension, low resonant chest tone, dramatic pauses.',
      },
      {
        label: 'Take B — Calm & Authoritative',
        style:
          'Composed, authoritative investigative documentary narrator, steady measured cadence, crisp articulation, confident objectivity.',
      },
      {
        label: 'Take C — Intense & Dramatic',
        style:
          'High-stakes cinematic thriller narrator, heightened emotional intensity, emphatic dramatic phrasing, urgent gravitas.',
      },
    ];
    for (const v of variants) {
      const ok = await generateSingleSegmentInternal(segmentId, {
        takeLabel: v.label,
        styleOverride: v.style,
        bypassCache: true,
      });
      if (!ok) break;
    }
    setCenterTab('takes');
  };

  // Long-form sequential generation queue with Pause / Resume / Cancel / Failed recovery
  const runBatchQueue = async (segmentIds: string[]) => {
    if (segmentIds.length === 0) return;
    queueControlRef.current = { paused: false, cancelled: false };
    setQueue({
      active: true,
      paused: false,
      total: segmentIds.length,
      completed: 0,
      failedIds: [],
      currentSegmentId: segmentIds[0],
      lastError: null,
    });

    const failed: string[] = [];
    let completed = 0;

    for (const segId of segmentIds) {
      while (queueControlRef.current.paused && !queueControlRef.current.cancelled) {
        await new Promise((r) => setTimeout(r, 250));
      }
      if (queueControlRef.current.cancelled) break;

      setQueue((q) => ({ ...q, currentSegmentId: segId }));
      const ok = await generateSingleSegmentInternal(segId);
      if (ok) {
        completed++;
      } else {
        failed.push(segId);
      }
      setQueue((q) => ({
        ...q,
        completed,
        failedIds: [...failed],
      }));
    }

    setQueue((q) => ({
      ...q,
      active: false,
      paused: false,
      currentSegmentId: null,
      lastError:
        failed.length > 0
          ? `${failed.length} segment(s) failed during generation. Completed audio is safely preserved.`
          : null,
    }));
  };

  const handleGenerateAllSegments = (onlyFailed = false) => {
    const ids = onlyFailed
      ? activeProject.segments.filter((s) => s.status === 'error').map((s) => s.id)
      : activeProject.segments.map((s) => s.id);
    void runBatchQueue(ids);
  };

  const handleGenerateScene = (sceneId: string) => {
    const ids = activeProject.segments
      .filter((s) => s.sceneId === sceneId)
      .map((s) => s.id);
    void runBatchQueue(ids);
  };

  // Real Gemini Voice Audition preview
  const handlePreviewVoice = async (voiceName: string) => {
    setPreviewingVoice(voiceName);
    setStudioNotice(null);
    try {
      const sampleText =
        'At zero-two hundred hours, every radar screen across the corridor went completely silent.';
      const res = await studioApi.generateTts({
        model: 'gemini-3.8-flash-lite-tts',
        text: sampleText,
        voiceName,
        stylePrompt: `Cinematic documentary voice audition for ${voiceName}, measured and articulate.`,
      });
      setIsTimelinePlaying(false);
      setPlayingSingleUrl(res.audioUrl);
      await studioAudio.playSingleUrl(res.audioUrl, activeProject.mastering, () => {
        setPlayingSingleUrl(null);
      });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Voice preview failed.',
      });
    } finally {
      setPreviewingVoice(null);
      void refreshLogsAndModels();
    }
  };

  // AI Quality Inspector handler
  const handleInspectSegment = async (segmentId: string) => {
    const seg = activeProject.segments.find((s) => s.id === segmentId);
    const activeTake = seg?.takes.find((t) => t.id === seg.activeTakeId) ?? seg?.takes[0];
    if (!seg || !activeTake) return;

    setInspectingSegId(segmentId);
    setStudioNotice(null);
    try {
      const report = await studioApi.inspectQuality({
        audioFileId: activeTake.audioFileId,
        expectedText: parseInlineDirectives(seg.originalText).cleanText,
        durationSec: activeTake.durationSec,
        targetWpm: activeProject.voiceProfile.performance.targetWpm,
        peakDb: activeTake.peakDb,
        rmsDb: activeTake.rmsDb,
      });
      mutateActiveProject((p) => ({
        ...p,
        segments: p.segments.map((s) =>
          s.id === segmentId
            ? {
                ...s,
                takes: s.takes.map((t) =>
                  t.id === activeTake.id ? { ...t, qualityReport: report } : t
                ),
              }
            : s
        ),
      }));
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Quality inspection failed.',
      });
    } finally {
      setInspectingSegId(null);
      void refreshLogsAndModels();
    }
  };

  // Audio playback handlers
  const handlePlaySingleAudioUrl = async (audioUrl: string) => {
    try {
      setIsTimelinePlaying(false);
      setPlayingSingleUrl(audioUrl);
      await studioAudio.playSingleUrl(audioUrl, activeProject.mastering, () => {
        setPlayingSingleUrl(null);
      });
    } catch (err) {
      setPlayingSingleUrl(null);
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Audio playback error.',
      });
    }
  };

  const handleStopAudio = () => {
    studioAudio.stop();
    setIsTimelinePlaying(false);
    setPlayingSingleUrl(null);
  };

  const handleTimelinePlayToggle = async () => {
    if (isTimelinePlaying) {
      setPlayheadSec(studioAudio.getCurrentTime());
      studioAudio.stop();
      setIsTimelinePlaying(false);
      return;
    }
    if (activeProject.timelineClips.filter((c) => !c.isSilence).length === 0) {
      setStudioNotice({
        kind: 'info',
        text: 'Generate at least one narration segment or upload a music/SFX clip to play the timeline.',
      });
      return;
    }
    try {
      setPlayingSingleUrl(null);
      setIsTimelinePlaying(true);
      await studioAudio.playTimeline(
        activeProject.timelineClips,
        activeProject.tracks,
        activeProject.mastering,
        playheadSec,
        () => setIsTimelinePlaying(false)
      );
    } catch (err) {
      setIsTimelinePlaying(false);
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Timeline playback failed.',
      });
    }
  };

  // Timeline editing handlers
  const handleSplitClipAtPlayhead = (clipId: string) => {
    mutateActiveProject((p) => {
      const clip = p.timelineClips.find((c) => c.id === clipId);
      if (!clip) return p;
      const effDur = Math.max(0.2, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
      const localOffset = playheadSec - clip.startSec;
      if (localOffset <= 0.15 || localOffset >= effDur - 0.15) return p;

      const leftClip: TimelineClip = {
        ...clip,
        trimEndSec: clip.durationSec - (clip.trimStartSec + localOffset),
      };
      const rightClip: TimelineClip = {
        ...clip,
        id: `${clip.id}-part-${Date.now().toString(36).slice(-4)}`,
        name: `${clip.name} (B)`,
        startSec: Math.round(playheadSec * 100) / 100,
        trimStartSec: clip.trimStartSec + localOffset,
      };
      return {
        ...p,
        timelineClips: p.timelineClips.flatMap((c) => (c.id === clipId ? [leftClip, rightClip] : [c])),
      };
    });
  };

  const handleInsertSilenceAtPlayhead = () => {
    mutateActiveProject((p) => {
      const silenceClip: TimelineClip = {
        id: `sil-${Date.now().toString(36)}`,
        trackId: 'narration',
        name: 'Silence (1.0s)',
        audioUrl: '',
        startSec: Math.round(playheadSec * 100) / 100,
        durationSec: 1.0,
        trimStartSec: 0,
        trimEndSec: 0,
        fadeInSec: 0,
        fadeOutSec: 0,
        crossfadeSec: 0,
        gainDb: 0,
        peaks: [],
        isSilence: true,
      };
      const shifted = p.timelineClips.map((c) =>
        c.trackId === 'narration' && c.startSec >= playheadSec
          ? { ...c, startSec: Math.round((c.startSec + 1.0) * 100) / 100 }
          : c
      );
      return { ...p, timelineClips: [...shifted, silenceClip] };
    });
  };

  const handleUploadTrackAudio = async (trackId: 'music' | 'sfx', file: File) => {
    setStudioNotice({ kind: 'info', text: `Importing "${file.name}" into ${trackId} track...` });
    try {
      const base64 = await fileToBase64(file);
      const ext = file.name.split('.').pop() || 'wav';
      const uploaded = await studioApi.uploadAudioClip(base64, ext);
      const newClip: TimelineClip = {
        id: `upl-${Date.now().toString(36)}`,
        trackId,
        name: file.name,
        audioUrl: uploaded.audioUrl,
        audioFileId: uploaded.audioFileId,
        startSec: Math.round(playheadSec * 100) / 100,
        durationSec: uploaded.durationSec,
        trimStartSec: 0,
        trimEndSec: 0,
        fadeInSec: trackId === 'music' ? 0.5 : 0.05,
        fadeOutSec: trackId === 'music' ? 1.0 : 0.08,
        crossfadeSec: 0,
        gainDb: 0,
        peaks: uploaded.peaks,
      };
      mutateActiveProject((p) => ({
        ...p,
        timelineClips: [...p.timelineClips, newClip],
      }));
      setStudioNotice({ kind: 'info', text: `Added "${file.name}" (${uploaded.durationSec.toFixed(1)}s) to timeline.` });
    } catch (err) {
      setStudioNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to import audio track.',
      });
    }
  };

  return (
    <HoverGuideProvider>
    <div className="h-screen w-screen flex flex-col bg-[#0c0e12] text-[#e6eaf2] overflow-hidden">
      <TopBar
        projectName={activeProject.name}
        saveStatus={saveStatus}
        studioMode={studioMode}
        onChangeStudioMode={setStudioMode}
        centerTab={centerTab}
        onChangeCenterTab={setCenterTab}
        ttsModel={activeProject.ttsModel}
        onChangeTtsModel={(m) => mutateActiveProject((p) => ({ ...p, ttsModel: m }))}
        directorModel={activeProject.directorModel}
        onChangeDirectorModel={(m) => mutateActiveProject((p) => ({ ...p, directorModel: m }))}
        apiConnected={modelsStatus ? modelsStatus.connected : null}
        showLeft={showLeft}
        showRight={showRight}
        showBottom={showBottom}
        onToggleLeft={() => setShowLeft((v) => !v)}
        onToggleRight={() => setShowRight((v) => !v)}
        onToggleBottom={() => setShowBottom((v) => !v)}
        onOpenExport={() => setExportOpen(true)}
      />

      {studioNotice && (
        <div
          role="status"
          className={`px-4 py-1.5 text-xs flex items-center justify-between gap-4 border-b ${
            studioNotice.kind === 'error'
              ? 'bg-rose-500/12 border-rose-500/30 text-rose-200'
              : 'bg-[#171e32] border-[#293456] text-[#c7d3ff]'
          }`}
        >
          <span className="truncate">{studioNotice.text}</span>
          <button
            type="button"
            onClick={() => setStudioNotice(null)}
            className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Middle 3-column DAW workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {showLeft && (
          <LeftSidebar
            studioMode={studioMode}
            projects={projects}
            activeProject={activeProject}
            customPresets={customPresets}
            favoriteVoices={favoriteVoices}
            selectedSegmentId={selectedSegmentId}
            previewingVoice={previewingVoice}
            isAutoSettingUp={isAutoSettingUp}
            onAutoSetupPreset={() => {
              void handleAutoSetupPreset();
            }}
            onSelectProject={(id) => {
              const target = projects.find((p) => p.id === id);
              if (target) {
                setActiveProjectId(target.id);
                setSelectedSegmentId(target.segments[0]?.id ?? null);
              }
            }}
            onCreateProject={handleCreateProject}
            onDuplicateProject={handleDuplicateProject}
            onRenameProject={handleRenameProject}
            onDeleteProject={handleDeleteProject}
            onImportProjectBackup={handleImportProjectBackup}
            onSelectVoice={(voiceName) =>
              mutateActiveProject((p) => ({
                ...p,
                voiceProfile: {
                  ...p.voiceProfile,
                  characteristics: { ...p.voiceProfile.characteristics, voiceName },
                },
                narrators: p.narrators.map((n, idx) => (idx === 0 ? { ...n, voiceName } : n)),
              }))
            }
            onToggleFavoriteVoice={(voiceName) =>
              setFavoriteVoices((prev) =>
                prev.includes(voiceName)
                  ? prev.filter((v) => v !== voiceName)
                  : [...prev, voiceName]
              )
            }
            onPreviewVoice={handlePreviewVoice}
            onUpdateVoiceDesignPrompt={(prompt) =>
              mutateActiveProject((p) => ({
                ...p,
                voiceProfile: {
                  ...p.voiceProfile,
                  characteristics: {
                    ...p.voiceProfile.characteristics,
                    customVoiceDesignPrompt: prompt,
                  },
                },
              }))
            }
            onApplyPreset={handleApplyPreset}
            onSaveCustomPreset={handleSaveCustomPreset}
            onDeleteCustomPreset={async (id) => {
              setCustomPresets((prev) => prev.filter((p) => p.id !== id));
              await studioApi.deleteCustomPreset(id).catch(() => {});
            }}
            onImportCustomPresets={async (imported) => {
              for (const preset of imported) {
                const clean = { ...preset, id: preset.id || `custom-${Date.now().toString(36)}`, isCustom: true };
                await studioApi.saveCustomPreset(clean).catch(() => {});
                setCustomPresets((prev) => [...prev.filter((x) => x.id !== clean.id), clean]);
              }
              setStudioNotice({ kind: 'info', text: `Imported ${imported.length} custom preset(s).` });
            }}
            onSelectSegment={(segId) => {
              setSelectedSegmentId(segId);
              setCenterTab('script');
            }}
            onGenerateScene={handleGenerateScene}
            onAddPronunciation={(entry: Omit<PronunciationEntry, 'id'>) =>
              mutateActiveProject((p) => ({
                ...p,
                pronunciationDictionary: [
                  ...p.pronunciationDictionary,
                  { ...entry, id: `dict-${Date.now().toString(36)}` },
                ],
              }))
            }
            onDeletePronunciation={(id) =>
              mutateActiveProject((p) => ({
                ...p,
                pronunciationDictionary: p.pronunciationDictionary.filter((d) => d.id !== id),
              }))
            }
            onUpdateNarratorVoice={(speaker, voiceName) =>
              mutateActiveProject((p) => ({
                ...p,
                narrators: p.narrators.map((n) =>
                  n.speaker === speaker ? { ...n, voiceName } : n
                ),
              }))
            }
            onAddNarrator={(speaker, voiceName) =>
              mutateActiveProject((p) =>
                p.narrators.some((n) => n.speaker === speaker)
                  ? p
                  : {
                      ...p,
                      narrators: [
                        ...p.narrators,
                        { speaker, voiceName, roleDescription: 'Additional Narrator' },
                      ],
                    }
              )
            }
          />
        )}

        <ScriptWorkspace
          studioMode={studioMode}
          centerTab={centerTab}
          project={activeProject}
          selectedSegmentId={selectedSegmentId}
          isDirecting={isDirecting}
          isAutoProducing={isAutoProducing}
          autoProduceStage={autoProduceStage}
          optimizingSegId={optimizingSegId}
          inspectingSegId={inspectingSegId}
          playingUrl={playingSingleUrl}
          queue={queue}
          modelsStatus={modelsStatus}
          apiLogs={apiLogs}
          checkingModels={checkingModels}
          onSelectSegment={setSelectedSegmentId}
          onChangeDirectionMode={(directionMode) =>
            mutateActiveProject((p) => ({ ...p, directionMode }))
          }
          onToggleBypassDirector={() =>
            mutateActiveProject((p) => ({ ...p, bypassDirector: !p.bypassDirector }))
          }
          onDirectFullScript={handleDirectFullScript}
          onAutoProduce={() => {
            void handleAutoProduce();
          }}
          onGenerateSegment={(segId, takeLabel, styleOverride) => {
            void generateSingleSegmentInternal(segId, { takeLabel, styleOverride });
          }}
          onGenerateMultipleTakes={(segId) => {
            void handleGenerateMultipleTakes(segId);
          }}
          onGenerateAllSegments={handleGenerateAllSegments}
          onPauseQueue={() => {
            queueControlRef.current.paused = true;
            setQueue((q) => ({ ...q, paused: true }));
          }}
          onResumeQueue={() => {
            queueControlRef.current.paused = false;
            setQueue((q) => ({ ...q, paused: false, lastError: null }));
          }}
          onCancelQueue={() => {
            queueControlRef.current.cancelled = true;
            queueControlRef.current.paused = false;
          }}
          onUpdateSegment={(segmentId, patch: Partial<ScriptSegment>) =>
            mutateActiveProject((p) => ({
              ...p,
              segments: p.segments.map((s) => {
                if (s.id !== segmentId) return s;
                if (patch.originalText !== undefined) {
                  const synced = syncSegmentTextUpdate(
                    s,
                    patch.originalText,
                    p.pronunciationDictionary
                  );
                  return { ...synced, ...patch, pronunciationText: patch.pronunciationText ?? synced.pronunciationText };
                }
                return { ...s, ...patch };
              }),
            }))
          }
          onResetPronunciation={(segmentId) =>
            mutateActiveProject((p) => ({
              ...p,
              segments: p.segments.map((s) => {
                if (s.id !== segmentId) return s;
                return syncSegmentTextUpdate(
                  { ...s, customPronunciation: false },
                  s.originalText,
                  p.pronunciationDictionary
                );
              }),
            }))
          }
          onUpdateSegmentDirection={(segmentId, patch: Partial<SegmentDirection>) =>
            mutateActiveProject((p) => ({
              ...p,
              segments: p.segments.map((s) =>
                s.id === segmentId ? { ...s, direction: { ...s.direction, ...patch } } : s
              ),
            }))
          }
          onAddSegment={(sceneId) => {
            const newId = `seg-${Date.now().toString(36)}`;
            mutateActiveProject((p) => {
              const seg: ScriptSegment = {
                id: newId,
                sceneId,
                order: p.segments.length,
                speaker: p.narrators[0]?.speaker || 'Narrator',
                originalText: '',
                pronunciationText: '',
                language: p.voiceProfile.characteristics.accent,
                direction: {
                  primaryEmotion: p.voiceProfile.emotions[0]?.emotion || 'serious',
                  intensity: p.voiceProfile.performance.emotionalIntensity,
                  pacing: 'measured',
                  emphasisWords: [],
                  breathPoints: [],
                  pauseBeforeMs: 200,
                  pauseAfterMs: p.voiceProfile.performance.pauseDurationMs,
                  narrativeRole: 'setup',
                  deliveryNote: 'Continue narrative smoothly from previous segment.',
                  continuityNote: 'Added manually.',
                  stylePrompt: 'Measured cinematic documentary narrator.',
                },
                takes: [],
                activeTakeId: null,
                status: 'idle',
              };
              return { ...p, segments: [...p.segments, seg] };
            });
            setSelectedSegmentId(newId);
          }}
          onDeleteSegment={(segmentId) =>
            mutateActiveProject((p) => ({
              ...p,
              segments: p.segments
                .filter((s) => s.id !== segmentId)
                .map((s, idx) => ({ ...s, order: idx })),
              timelineClips: p.timelineClips.filter((c) => c.segmentId !== segmentId),
            }))
          }
          onOptimizePronunciation={handleOptimizePronunciation}
          onPlayAudioUrl={handlePlaySingleAudioUrl}
          onStopAudio={handleStopAudio}
          onSelectActiveTake={(segmentId, takeId) =>
            mutateActiveProject((p) => {
              const nextSegments = p.segments.map((s) =>
                s.id === segmentId ? { ...s, activeTakeId: takeId } : s
              );
              const updated = { ...p, segments: nextSegments };
              return { ...updated, timelineClips: buildNarrationClipsFromSegments(updated) };
            })
          }
          onDeleteTake={(segmentId, takeId) =>
            mutateActiveProject((p) => {
              const nextSegments = p.segments.map((s) => {
                if (s.id !== segmentId) return s;
                const remaining = s.takes.filter((t) => t.id !== takeId);
                return {
                  ...s,
                  takes: remaining,
                  activeTakeId:
                    s.activeTakeId === takeId ? remaining[0]?.id ?? null : s.activeTakeId,
                };
              });
              const updated = { ...p, segments: nextSegments };
              return { ...updated, timelineClips: buildNarrationClipsFromSegments(updated) };
            })
          }
          onInspectSegment={handleInspectSegment}
          onApproveQuality={(segmentId, takeId, approved) =>
            mutateActiveProject((p) => ({
              ...p,
              segments: p.segments.map((s) =>
                s.id === segmentId
                  ? {
                      ...s,
                      takes: s.takes.map((t) =>
                        t.id === takeId && t.qualityReport
                          ? { ...t, qualityReport: { ...t.qualityReport, approved } }
                          : t
                      ),
                    }
                  : s
              ),
            }))
          }
          onUpdateRawScript={(rawScript) => mutateActiveProject((p) => ({ ...p, rawScript }))}
          onSyncRawScriptToSegments={(maxWords) => {
            mutateActiveProject((p) => {
              const { scenes, segments } = segmentScriptIntoScenes(
                p.rawScript,
                maxWords,
                p.pronunciationDictionary
              );
              return { ...p, maxSegmentWords: maxWords, scenes, segments };
            });
            setStudioNotice({
              kind: 'info',
              text: `Segmented long-form script into context-aware documentary beats (max ${maxWords} words/segment).`,
            });
          }}
          onRefreshModelsStatus={refreshLogsAndModels}
          onUpdateRateLimit={async (patch) => {
            const saved = await studioApi.saveRateLimitConfig(patch).catch(() => null);
            if (saved) {
              setModelsStatus((prev) => (prev ? { ...prev, rateLimit: saved } : prev));
            }
          }}
          onClearCache={async () => {
            const res = await studioApi.clearAudioCache().catch(() => ({ cleared: 0 }));
            setStudioNotice({ kind: 'info', text: `Cleared ${res.cleared} cached TTS audio entries.` });
            void refreshLogsAndModels();
          }}
          onSwitchToLiteTts={() => {
            mutateActiveProject((p) => ({ ...p, ttsModel: 'gemini-3.8-flash-lite-tts' }));
            setStudioNotice({ kind: 'info', text: 'Switched TTS engine to gemini-3.8-flash-lite-tts for faster free-tier previews.' });
          }}
        />

        {showRight && (
          <RightControlPanel
            studioMode={studioMode}
            activePresetName={activePreset.name}
            voiceProfile={activeProject.voiceProfile || createDefaultVoiceProfile()}
            mastering={activeProject.mastering || DEFAULT_MASTERING}
            onUpdateVoiceProfile={(voiceProfile: VoiceProfile) =>
              mutateActiveProject((p) => ({ ...p, voiceProfile }))
            }
            onUpdateMastering={(mastering: MasteringSettings) =>
              mutateActiveProject((p) => ({ ...p, mastering }))
            }
            onSwitchToPro={() => setStudioMode('pro')}
          />
        )}
      </div>

      {/* Bottom Multi-Track Audio Timeline */}
      {showBottom && (
        <AudioTimeline
          clips={activeProject.timelineClips}
          markers={activeProject.timelineMarkers}
          tracks={activeProject.tracks}
          isPlaying={isTimelinePlaying}
          playheadSec={playheadSec}
          meterDb={meterDb}
          onPlayToggle={() => {
            void handleTimelinePlayToggle();
          }}
          onStop={() => {
            handleStopAudio();
            setPlayheadSec(0);
          }}
          onSeek={(sec) => {
            setPlayheadSec(sec);
            if (isTimelinePlaying) {
              void studioAudio.playTimeline(
                activeProject.timelineClips,
                activeProject.tracks,
                activeProject.mastering,
                sec,
                () => setIsTimelinePlaying(false)
              );
            }
          }}
          onSyncFromSegments={() =>
            mutateActiveProject((p) => ({
              ...p,
              timelineClips: buildNarrationClipsFromSegments(p),
            }))
          }
          onUpdateClip={(clipId, patch) =>
            mutateActiveProject((p) => ({
              ...p,
              timelineClips: p.timelineClips.map((c) =>
                c.id === clipId ? { ...c, ...patch } : c
              ),
            }))
          }
          onDeleteClip={(clipId) =>
            mutateActiveProject((p) => ({
              ...p,
              timelineClips: p.timelineClips.filter((c) => c.id !== clipId),
            }))
          }
          onSplitClipAtPlayhead={handleSplitClipAtPlayhead}
          onInsertSilenceAtPlayhead={handleInsertSilenceAtPlayhead}
          onAddMarkerAtPlayhead={() =>
            mutateActiveProject((p) => ({
              ...p,
              timelineMarkers: [
                ...p.timelineMarkers,
                {
                  id: `m-${Date.now().toString(36)}`,
                  timeSec: Math.round(playheadSec * 100) / 100,
                  label: `Cue ${p.timelineMarkers.length + 1}`,
                  kind: 'cue',
                },
              ],
            }))
          }
          onUpdateTrack={(trackId, patch: Partial<TrackState>) =>
            mutateActiveProject((p) => ({
              ...p,
              tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
            }))
          }
          onUploadTrackAudio={handleUploadTrackAudio}
        />
      )}

      {/* Multi-Format Export Modal */}
      <ExportModal
        open={exportOpen}
        project={activeProject}
        selectedSegmentId={selectedSegmentId}
        onClose={() => setExportOpen(false)}
        onRenderExport={async (params) => {
          const result = await studioApi.renderExport({
            clips: params.clips,
            mastering: activeProject.mastering,
            format: params.format,
            sampleRate: params.sampleRate,
            bitDepth: params.bitDepth,
            mastered: params.mastered,
            outputFilename: params.outputFilename,
          });
          const record: ExportRecord = {
            id: `exp-${Date.now().toString(36)}`,
            createdAt: new Date().toISOString(),
            filename: params.outputFilename,
            format: params.format,
            sampleRate: params.sampleRate,
            bitDepth: params.bitDepth,
            scope: params.scope,
            mastered: params.mastered,
            nleConvention: params.nleConvention,
            includeSubtitles: params.includeSubtitles,
          };
          mutateActiveProject((p) => ({
            ...p,
            exportHistory: [record, ...p.exportHistory].slice(0, 30),
          }));
          return result;
        }}
      />
      {/* Interactive Hover Guide Footer */}
      <HoverGuideBar studioMode={studioMode} />
    </div>
    </HoverGuideProvider>
  );
}
