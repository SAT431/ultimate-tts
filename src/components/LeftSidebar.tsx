import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Copy,
  Download,
  FolderOpen,
  Layers,
  Mic,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { CINEMATIC_PRESETS, GEMINI_VOICE_LIBRARY } from '../data/presets';
import type {
  CinematicPreset,
  Project,
  PronunciationEntry,
  StudioExperienceMode,
} from '../types/studio';
import { triggerTextDownload } from '../engine/fileImport';
import { StudioTooltip } from './StudioTooltip';

type LeftTab = 'projects' | 'voices' | 'presets' | 'scenes';

const PRESET_CATEGORY_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'Documentary', label: 'Documentary' },
  { id: 'Multilingual & Telugu', label: 'Telugu / Indian' },
  { id: 'Mystery', label: 'Mystery' },
  { id: 'Promo & Cinema', label: 'Trailers' },
  { id: 'Creator & Education', label: 'YouTube' },
  { id: 'Human Interest', label: 'Stories' },
  { id: 'Dark Fiction', label: 'Horror & Sci-Fi' },
  { id: 'Custom', label: 'Custom' },
] as const;

interface LeftSidebarProps {
  studioMode: StudioExperienceMode;
  projects: Project[];
  activeProject: Project;
  customPresets: CinematicPreset[];
  favoriteVoices: string[];
  selectedSegmentId: string | null;
  previewingVoice: string | null;
  isAutoSettingUp: boolean;
  onAutoSetupPreset: () => void;
  onSelectProject: (id: string) => void;
  onCreateProject: (name: string) => void;
  onDuplicateProject: (id: string) => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (id: string) => void;
  onImportProjectBackup: (project: Project) => void;
  onSelectVoice: (voiceName: string) => void;
  onToggleFavoriteVoice: (voiceName: string) => void;
  onPreviewVoice: (voiceName: string) => void;
  onUpdateVoiceDesignPrompt: (prompt: string) => void;
  onApplyPreset: (preset: CinematicPreset) => void;
  onSaveCustomPreset: (name: string, description: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportCustomPresets: (presets: CinematicPreset[]) => void;
  onSelectSegment: (segmentId: string) => void;
  onGenerateScene: (sceneId: string) => void;
  onAddPronunciation: (entry: Omit<PronunciationEntry, 'id'>) => void;
  onDeletePronunciation: (id: string) => void;
  onUpdateNarratorVoice: (speaker: string, voiceName: string) => void;
  onAddNarrator: (speaker: string, voiceName: string) => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  studioMode,
  projects,
  activeProject,
  customPresets,
  favoriteVoices,
  selectedSegmentId,
  previewingVoice,
  isAutoSettingUp,
  onAutoSetupPreset,
  onSelectProject,
  onCreateProject,
  onDuplicateProject,
  onRenameProject,
  onDeleteProject,
  onImportProjectBackup,
  onSelectVoice,
  onToggleFavoriteVoice,
  onPreviewVoice,
  onUpdateVoiceDesignPrompt,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onImportCustomPresets,
  onSelectSegment,
  onGenerateScene,
  onAddPronunciation,
  onDeletePronunciation,
  onUpdateNarratorVoice,
  onAddNarrator,
}) => {
  const [tab, setTab] = useState<LeftTab>('presets');
  const [searchQuery, setSearchQuery] = useState('');
  const [presetCategory, setPresetCategory] = useState<string>('all');
  const [voiceFilter, setVoiceFilter] = useState<'all' | 'male' | 'female' | 'favorites'>('all');
  const [newProjectName, setNewProjectName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [presetDescDraft, setPresetDescDraft] = useState('');
  const [showNewPresetForm, setShowNewPresetForm] = useState(false);

  const [dictTerm, setDictTerm] = useState('');
  const [dictReplacement, setDictReplacement] = useState('');
  const [dictLang, setDictLang] = useState('Telugu / Indian English');
  const [newSpeaker, setNewSpeaker] = useState('');

  const backupInputRef = useRef<HTMLInputElement>(null);
  const presetImportRef = useRef<HTMLInputElement>(null);

  const allPresets = useMemo(
    () => [...CINEMATIC_PRESETS, ...customPresets],
    [customPresets]
  );

  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GEMINI_VOICE_LIBRARY.filter((v) => {
      if (voiceFilter === 'male' && v.gender !== 'male') return false;
      if (voiceFilter === 'female' && v.gender !== 'female') return false;
      if (voiceFilter === 'favorites' && !favoriteVoices.includes(v.voiceName)) return false;
      if (!q) return true;
      return (
        v.displayName.toLowerCase().includes(q) ||
        v.timbre.toLowerCase().includes(q) ||
        v.suitability.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, voiceFilter, favoriteVoices]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPresets.filter((p) => {
      if (presetCategory !== 'all' && p.category !== presetCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [allPresets, searchQuery, presetCategory]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, searchQuery]);

  const handleBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as Project;
      if (parsed && parsed.name && Array.isArray(parsed.segments)) {
        onImportProjectBackup(parsed);
      }
    } finally {
      e.target.value = '';
    }
  };

  const handlePresetImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as CinematicPreset | CinematicPreset[];
      const list = Array.isArray(parsed) ? parsed : [parsed];
      onImportCustomPresets(list.filter((p) => p && p.name));
    } finally {
      e.target.value = '';
    }
  };

  const tabs: { id: LeftTab; label: string; icon: React.ReactNode; tip: string; effect: string }[] = [
    {
      id: 'presets',
      label: 'Presets',
      icon: <Sparkles className="w-3.5 h-3.5" />,
      tip: '26 ready-made voice & mastering styles (Crime, Telugu, Trailers, YouTube, Horror, etc.).',
      effect: 'Click any preset to instantly configure voice mood, pace, and studio mastering.',
    },
    {
      id: 'voices',
      label: 'Voices',
      icon: <Mic className="w-3.5 h-3.5" />,
      tip: 'Browse and audition male and female AI voice actors.',
      effect: 'Pick the speaker voice that best fits your story.',
    },
    {
      id: 'scenes',
      label: 'Scenes',
      icon: <Layers className="w-3.5 h-3.5" />,
      tip: 'Jump between scenes, assign multiple speakers, and fix tricky word pronunciations.',
      effect: 'Great for organizing long documentaries or adding custom pronunciation rules.',
    },
    {
      id: 'projects',
      label: 'Projects',
      icon: <FolderOpen className="w-3.5 h-3.5" />,
      tip: 'Create, switch, duplicate, or back up your voiceover projects.',
      effect: 'Everything auto-saves locally so you never lose your work.',
    },
  ];

  return (
    <aside
      aria-label="Studio Library and Navigation"
      className="w-72 shrink-0 bg-[#12151b] border-r border-[#242a37] flex flex-col min-h-0"
    >
      {/* Tab bar */}
      <div className="grid grid-cols-4 border-b border-[#242a37] bg-[#101319]">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <StudioTooltip
              key={t.id}
              title={t.label}
              description={t.tip}
              effect={t.effect}
              placement="bottom"
              className="block w-full"
            >
              <button
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setSearchQuery('');
                }}
                className={`w-full py-2.5 text-[11px] font-medium flex flex-col items-center gap-1 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#5b6cf9] text-white bg-[#161a23]'
                    : 'border-transparent text-[#8590a6] hover:text-[#cfd6e6]'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            </StudioTooltip>
          );
        })}
      </div>

      {/* Search bar for Projects, Voices, Presets */}
      {tab !== 'scenes' && (
        <div className="p-2.5 border-b border-[#202633]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#677289] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label={`Search ${tab}`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${tab}...`}
              className="w-full bg-[#181c24] border border-[#282f3e] rounded pl-8 pr-2.5 py-1.5 text-xs text-[#e6eaf2] placeholder-[#677289] focus:outline-none focus:border-[#5b6cf9]"
            />
          </div>
        </div>
      )}

      {/* Scrollable panel body */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {tab === 'projects' && (
          <div className="p-3 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newProjectName.trim()) return;
                onCreateProject(newProjectName.trim());
                setNewProjectName('');
              }}
              className="flex gap-1.5"
            >
              <input
                type="text"
                aria-label="New project name"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="New project name..."
                className="flex-1 min-w-0 bg-[#181c24] border border-[#282f3e] rounded px-2.5 py-1.5 text-xs text-[#e6eaf2] placeholder-[#646f85] focus:outline-none focus:border-[#5b6cf9]"
              />
              <StudioTooltip
                title="Create New Project"
                description="Starts a fresh empty voiceover project saved to your studio library."
                effect="Your current project stays safely saved."
              >
                <button
                  type="submit"
                  aria-label="Create project"
                  className="px-2.5 py-1.5 bg-[#5b6cf9] hover:bg-[#6c7cfa] text-white rounded text-xs font-medium cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </StudioTooltip>
            </form>

            <div className="flex items-center gap-1.5">
              <StudioTooltip
                title="Backup Project JSON"
                description="Downloads a complete backup copy of this project (script, settings, and timeline)."
                effect="Use this to archive or move a project to another computer."
                className="flex-1 block"
              >
                <button
                  type="button"
                  onClick={() =>
                    triggerTextDownload(
                      `${activeProject.name.replace(/[^a-zA-Z0-9]+/g, '_')}_backup.json`,
                      JSON.stringify(activeProject, null, 2),
                      'application/json'
                    )
                  }
                  className="w-full py-1.5 px-2 bg-[#181c24] hover:bg-[#202634] border border-[#282f3e] rounded text-[11px] text-[#c2cbd9] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Backup JSON</span>
                </button>
              </StudioTooltip>
              <StudioTooltip
                title="Restore Backup"
                description="Loads a previously saved Nebullyte .json project backup file."
                effect="Adds it as a new project without overwriting your current work."
                className="flex-1 block"
              >
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="w-full py-1.5 px-2 bg-[#181c24] hover:bg-[#202634] border border-[#282f3e] rounded text-[11px] text-[#c2cbd9] flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Restore</span>
                </button>
              </StudioTooltip>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handleBackupImport}
              />
            </div>

            <div className="divide-y divide-[#1f2532] border-t border-[#1f2532]">
              {filteredProjects.map((proj) => {
                const isActive = proj.id === activeProject.id;
                return (
                  <div
                    key={proj.id}
                    className={`py-2.5 px-2 transition-colors ${
                      isActive ? 'bg-[#1a2030]' : 'hover:bg-[#161a22]'
                    }`}
                  >
                    {renamingId === proj.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameDraft.trim()) onRenameProject(proj.id, renameDraft.trim());
                          setRenamingId(null);
                        }}
                        className="flex gap-1"
                      >
                        <input
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          autoFocus
                          className="flex-1 bg-[#0f1218] border border-[#5b6cf9] rounded px-2 py-1 text-xs text-white"
                        />
                        <button
                          type="submit"
                          className="px-2 py-1 bg-[#5b6cf9] text-white text-[11px] rounded cursor-pointer"
                        >
                          Save
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onSelectProject(proj.id)}
                          className="w-full text-left cursor-pointer"
                        >
                          <div className="text-xs font-medium text-[#e6eaf2] truncate">
                            {proj.name}
                          </div>
                          <div className="text-[11px] text-[#7c879d] mt-0.5 tabular-nums">
                            {proj.segments.length} segments · {proj.scenes.length} scenes
                          </div>
                        </button>
                        <div className="flex items-center gap-2 mt-1.5 text-[11px] text-[#7d889e]">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(proj.id);
                              setRenameDraft(proj.name);
                            }}
                            className="hover:text-white cursor-pointer"
                          >
                            Rename
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => onDuplicateProject(proj.id)}
                            className="hover:text-white cursor-pointer inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" /> Duplicate
                          </button>
                          {projects.length > 1 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => onDeleteProject(proj.id)}
                                className="hover:text-rose-400 cursor-pointer"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'voices' && (
          <div className="p-3 space-y-3">
            {/* Gender / Favorites Filter */}
            <div className="grid grid-cols-4 gap-1 bg-[#171b24] p-1 rounded border border-[#242a37]">
              {(['all', 'male', 'female', 'favorites'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setVoiceFilter(f)}
                  className={`py-1 text-[11px] capitalize rounded transition-colors cursor-pointer ${
                    voiceFilter === f
                      ? 'bg-[#2a3142] text-white font-medium'
                      : 'text-[#8490a6] hover:text-white'
                  }`}
                >
                  {f === 'favorites' ? 'Saved' : f}
                </button>
              ))}
            </div>

            {/* Natural-Language Voice Design Persona (Pro Mode or expandable) */}
            {studioMode === 'pro' && (
              <StudioTooltip
                title="Custom Voice Description"
                description="Describe the exact voice character you want in plain English."
                effect="Overrides the default voice traits with your custom description when generating speech."
                className="block w-full"
              >
                <div className="pb-3 border-b border-[#222836]">
                  <label
                    htmlFor="voice-design-prompt"
                    className="block text-[11px] font-medium text-[#b5bfd3] mb-1"
                  >
                    Natural-Language Voice Design (3.8 Flash TTS)
                  </label>
                  <textarea
                    id="voice-design-prompt"
                    rows={3}
                    value={activeProject.voiceProfile.characteristics.customVoiceDesignPrompt}
                    onChange={(e) => onUpdateVoiceDesignPrompt(e.target.value)}
                    placeholder="e.g. A mature male narrator with a deep, textured voice, natural Indian English accent, and serious documentary delivery."
                    className="w-full bg-[#171b24] border border-[#282f3e] rounded p-2 text-xs text-[#e6eaf2] placeholder-[#5e687d] focus:outline-none focus:border-[#5b6cf9] resize-none leading-relaxed"
                  />
                </div>
              </StudioTooltip>
            )}

            {/* Gemini Voice Library List */}
            <div className="divide-y divide-[#1f2532]">
              {filteredVoices.map((voice) => {
                const selected = activeProject.voiceProfile.characteristics.voiceName === voice.voiceName;
                const isFav = favoriteVoices.includes(voice.voiceName);
                const isPreviewing = previewingVoice === voice.voiceName;
                return (
                  <div
                    key={voice.voiceName}
                    className={`py-2.5 px-2 transition-colors ${
                      selected ? 'bg-[#1a2031]' : 'hover:bg-[#161a22]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <StudioTooltip
                        title={`${voice.displayName} (${voice.gender})`}
                        description={voice.description}
                        effect={`Best for: ${voice.suitability.join(', ')}. Click to use this voice for your script.`}
                        className="flex-1 min-w-0 block"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectVoice(voice.voiceName)}
                          className="text-left w-full cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-white">
                              {voice.displayName}
                            </span>
                            <span className="text-[11px] text-[#838fa6]">
                              · {voice.ageTone}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#96a1b8] mt-0.5 leading-snug">
                            {voice.timbre}
                          </p>
                        </button>
                      </StudioTooltip>

                      <div className="flex items-center gap-1 shrink-0">
                        <StudioTooltip
                          title={isFav ? 'Remove from Saved Voices' : 'Save Voice to Favorites'}
                          description="Bookmark your favorite voices for quick access."
                          effect="Saved voices appear in the Saved filter above."
                        >
                          <button
                            type="button"
                            aria-label={`Favorite voice ${voice.displayName}`}
                            onClick={() => onToggleFavoriteVoice(voice.voiceName)}
                            className={`p-1 rounded cursor-pointer ${
                              isFav ? 'text-amber-400' : 'text-[#5b657a] hover:text-[#aab5cb]'
                            }`}
                          >
                            <Star className="w-3.5 h-3.5" fill={isFav ? 'currentColor' : 'none'} />
                          </button>
                        </StudioTooltip>
                        <StudioTooltip
                          title={`Audition ${voice.displayName}`}
                          description="Plays a quick real AI voice sample so you can hear how this narrator sounds."
                          effect="Does not change your project until you click the voice name."
                        >
                          <button
                            type="button"
                            aria-label={`Preview voice ${voice.displayName}`}
                            disabled={isPreviewing}
                            onClick={() => onPreviewVoice(voice.voiceName)}
                            className="px-2 py-1 text-[11px] bg-[#1e2432] hover:bg-[#293145] text-[#dce2ee] rounded border border-[#2f374a] flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Play className="w-3 h-3" />
                            <span>{isPreviewing ? '...' : 'Listen'}</span>
                          </button>
                        </StudioTooltip>
                      </div>
                    </div>
                    <div className="mt-1.5 text-[11px] text-[#6d788f] tabular-nums">
                      Depth {voice.depth} · Warmth {voice.warmth} · Energy {voice.energy}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'presets' && (
          <div className="p-3 space-y-2.5">
            {/* One-Click AI Auto-Pick Preset & Voice */}
            <StudioTooltip
              title="AI Auto-Pick Preset & Voice"
              description="Not sure which preset or voice to choose? Let AI read your script and configure everything for you."
              effect="Automatically selects the best genre preset, voice actor, accent, and mood."
              className="block w-full"
            >
              <button
                type="button"
                disabled={isAutoSettingUp}
                onClick={onAutoSetupPreset}
                className="w-full py-2 px-2.5 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-55 text-white rounded text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{isAutoSettingUp ? 'AI Picking Style...' : 'AI Auto-Pick Preset & Voice'}</span>
              </button>
            </StudioTooltip>

            {/* Preset Category Filter Buttons */}
            <div className="flex flex-wrap gap-1 pt-0.5">
              {PRESET_CATEGORY_FILTERS.map((cat) => {
                const active = presetCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setPresetCategory(cat.id)}
                    className={`px-2 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#262e42] border-[#5b6cf9] text-white font-medium'
                        : 'bg-[#151922] border-[#242b3a] text-[#8d98b0] hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              <StudioTooltip
                title="Save Current Settings as Preset"
                description="Saves your current voice, emotion, speed, and mastering polish as a reusable preset."
                effect="Lets you get the exact same sound on future videos in one click."
                className="flex-1 block"
              >
                <button
                  type="button"
                  onClick={() => setShowNewPresetForm((v) => !v)}
                  className="w-full py-1.5 px-2 bg-[#1c2130] hover:bg-[#252c3f] border border-[#2d3548] rounded text-[11px] text-[#e6eaf2] font-medium flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Save Custom</span>
                </button>
              </StudioTooltip>
              <StudioTooltip
                title="Export Presets"
                description="Download your preset settings as a JSON file to share or back up."
              >
                <button
                  type="button"
                  onClick={() =>
                    triggerTextDownload(
                      'nebullyte_custom_presets.json',
                      JSON.stringify(customPresets.length > 0 ? customPresets : CINEMATIC_PRESETS, null, 2),
                      'application/json'
                    )
                  }
                  aria-label="Export presets JSON"
                  className="py-1.5 px-2 bg-[#181c24] hover:bg-[#222836] border border-[#282f3e] rounded text-[11px] text-[#aeb8cc] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </StudioTooltip>
              <StudioTooltip
                title="Import Presets"
                description="Load custom preset packs from a JSON file."
              >
                <button
                  type="button"
                  onClick={() => presetImportRef.current?.click()}
                  aria-label="Import presets JSON"
                  className="py-1.5 px-2 bg-[#181c24] hover:bg-[#222836] border border-[#282f3e] rounded text-[11px] text-[#aeb8cc] cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
              </StudioTooltip>
              <input
                ref={presetImportRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handlePresetImport}
              />
            </div>

            {showNewPresetForm && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!presetNameDraft.trim()) return;
                  onSaveCustomPreset(
                    presetNameDraft.trim(),
                    presetDescDraft.trim() || 'Custom studio narration preset'
                  );
                  setPresetNameDraft('');
                  setPresetDescDraft('');
                  setShowNewPresetForm(false);
                }}
                className="p-2.5 bg-[#171b24] border border-[#2c3447] rounded space-y-2"
              >
                <input
                  type="text"
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  placeholder="Preset name..."
                  className="w-full bg-[#101319] border border-[#2a3140] rounded px-2 py-1 text-xs text-white"
                />
                <input
                  type="text"
                  value={presetDescDraft}
                  onChange={(e) => setPresetDescDraft(e.target.value)}
                  placeholder="Tone & pacing summary..."
                  className="w-full bg-[#101319] border border-[#2a3140] rounded px-2 py-1 text-xs text-white"
                />
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowNewPresetForm(false)}
                    className="px-2 py-1 text-[11px] text-[#929cb2] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-[#5b6cf9] text-white text-[11px] font-medium rounded cursor-pointer"
                  >
                    Save Preset
                  </button>
                </div>
              </form>
            )}

            <div className="text-[10.5px] text-[#737f97] tabular-nums">
              Showing {filteredPresets.length} of {allPresets.length} presets
            </div>

            <div className="divide-y divide-[#1f2532]">
              {filteredPresets.map((preset) => {
                const active = activeProject.presetId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className={`py-2.5 px-2 transition-colors ${
                      active ? 'bg-[#1a2031]' : 'hover:bg-[#161a22]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <StudioTooltip
                        title={`Preset: ${preset.name}`}
                        description={preset.description}
                        effect={`Click to apply: sets voice to ${preset.characteristics.voiceName ?? 'default'}, pace to ${preset.pacingLabel}, and optimizes studio mastering.`}
                        className="flex-1 min-w-0 block"
                      >
                        <button
                          type="button"
                          onClick={() => onApplyPreset(preset)}
                          className="text-left w-full cursor-pointer"
                        >
                          <div className="text-xs font-semibold text-[#edf0f7] leading-snug">
                            {preset.name}
                          </div>
                          <div className="text-[11px] text-[#7e89a1] mt-0.5">
                            {preset.category} · {preset.pacingLabel}
                          </div>
                          <p className="text-[11px] text-[#97a2b8] mt-1 leading-relaxed">
                            {preset.description}
                          </p>
                        </button>
                      </StudioTooltip>
                      {preset.isCustom && (
                        <button
                          type="button"
                          aria-label={`Delete preset ${preset.name}`}
                          onClick={() => onDeleteCustomPreset(preset.id)}
                          className="p-1 text-[#6d788f] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'scenes' && (
          <div className="p-3 space-y-4">
            {/* Scene Navigator */}
            <div>
              <h3 className="text-xs font-semibold text-[#dce2ee] mb-2">Scenes & Segments</h3>
              <div className="space-y-2.5">
                {activeProject.scenes.map((scene) => {
                  const segs = activeProject.segments.filter((s) => s.sceneId === scene.id);
                  return (
                    <div key={scene.id} className="border-b border-[#202633] pb-2.5">
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <span className="text-xs font-medium text-white truncate">
                          {scene.title}
                        </span>
                        <StudioTooltip
                          title="Generate This Scene Only"
                          description="Generates voiceover audio only for the segments inside this scene."
                          effect="Saves time and quota when updating one section of a long video."
                        >
                          <button
                            type="button"
                            onClick={() => onGenerateScene(scene.id)}
                            className="text-[11px] text-[#8d9bff] hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Render Scene
                          </button>
                        </StudioTooltip>
                      </div>
                      <div className="space-y-1">
                        {segs.map((seg, idx) => (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() => onSelectSegment(seg.id)}
                            className={`w-full text-left px-2 py-1.5 rounded text-[11px] transition-colors cursor-pointer ${
                              selectedSegmentId === seg.id
                                ? 'bg-[#1f2639] text-white'
                                : 'text-[#96a1b8] hover:bg-[#171b24]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="font-mono text-[#7c88a1]">S{idx + 1} · {seg.speaker}</span>
                              <span className="text-[10px] text-[#8591a8]">
                                {seg.takes.length > 0 ? `${seg.takes.length} take${seg.takes.length > 1 ? 's' : ''}` : seg.direction.primaryEmotion}
                              </span>
                            </div>
                            <div className="truncate mt-0.5 text-[#c5cedf]">
                              {seg.originalText.replace(/\[[^\]]+\]/g, '').trim()}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Multiple Narrators Mapping */}
            <div className="pt-1 border-t border-[#222836]">
              <StudioTooltip
                title="Multiple Narrators"
                description="Assign different AI voices to different speakers or characters in your script."
                effect="Each segment uses the voice assigned to its selected speaker."
                className="block w-full"
              >
                <h3 className="text-xs font-semibold text-[#dce2ee] mb-2">Multiple Narrators</h3>
              </StudioTooltip>
              <div className="space-y-1.5">
                {activeProject.narrators.map((n) => (
                  <div key={n.speaker} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#c5cedf] truncate">{n.speaker}</span>
                    <select
                      aria-label={`Voice for ${n.speaker}`}
                      value={n.voiceName}
                      onChange={(e) => onUpdateNarratorVoice(n.speaker, e.target.value)}
                      className="bg-[#181c24] border border-[#2a3140] rounded px-1.5 py-1 text-[11px] text-[#e6eaf2]"
                    >
                      {GEMINI_VOICE_LIBRARY.map((v) => (
                        <option key={v.voiceName} value={v.voiceName}>
                          {v.displayName} ({v.gender})
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newSpeaker.trim()) return;
                    onAddNarrator(newSpeaker.trim(), 'Orus');
                    setNewSpeaker('');
                  }}
                  className="flex gap-1.5 pt-1"
                >
                  <input
                    type="text"
                    value={newSpeaker}
                    onChange={(e) => setNewSpeaker(e.target.value)}
                    placeholder="Add speaker name..."
                    className="flex-1 bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-[11px] text-white"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 bg-[#242b3b] hover:bg-[#313a4f] text-white text-[11px] rounded cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              </div>
            </div>

            {/* Pronunciation Dictionary */}
            <div className="pt-2 border-t border-[#222836]">
              <StudioTooltip
                title="Pronunciation Dictionary"
                description="Teach the AI how to pronounce tricky names, acronyms (like ISRO or CIA), or Telugu words."
                effect="Automatically replaces the spoken version while keeping your visible script clean."
                className="block w-full"
              >
                <div className="flex items-center gap-1.5 mb-2">
                  <BookOpen className="w-3.5 h-3.5 text-[#8c98b0]" />
                  <h3 className="text-xs font-semibold text-[#dce2ee]">Pronunciation Dictionary</h3>
                </div>
              </StudioTooltip>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!dictTerm.trim() || !dictReplacement.trim()) return;
                  onAddPronunciation({
                    term: dictTerm.trim(),
                    replacement: dictReplacement.trim(),
                    language: dictLang,
                  });
                  setDictTerm('');
                  setDictReplacement('');
                }}
                className="space-y-1.5 mb-2.5"
              >
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    aria-label="Dictionary term"
                    value={dictTerm}
                    onChange={(e) => setDictTerm(e.target.value)}
                    placeholder="Term (e.g. ISRO)"
                    className="bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-[11px] text-white"
                  />
                  <input
                    type="text"
                    aria-label="Pronunciation replacement"
                    value={dictReplacement}
                    onChange={(e) => setDictReplacement(e.target.value)}
                    placeholder="Spoken as..."
                    className="bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-[11px] text-white"
                  />
                </div>
                <div className="flex gap-1.5">
                  <select
                    aria-label="Dictionary language"
                    value={dictLang}
                    onChange={(e) => setDictLang(e.target.value)}
                    className="flex-1 bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-[11px] text-[#cfd6e6]"
                  >
                    <option value="Telugu / Indian English">Telugu / Indian English</option>
                    <option value="English">English</option>
                    <option value="Hindi">Hindi</option>
                  </select>
                  <button
                    type="submit"
                    className="px-2.5 py-1 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white text-[11px] font-medium rounded cursor-pointer"
                  >
                    Add Rule
                  </button>
                </div>
              </form>
              <div className="divide-y divide-[#1f2532]">
                {activeProject.pronunciationDictionary.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-1.5 flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="font-mono text-[#e6eaf2]">{entry.term}</span>
                      <span className="text-[#69748b] mx-1.5">-&gt;</span>
                      <span className="text-[#9fb0ff]">{entry.replacement}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove pronunciation ${entry.term}`}
                      onClick={() => onDeletePronunciation(entry.id)}
                      className="text-[#667188] hover:text-rose-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
