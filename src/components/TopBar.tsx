import React from 'react';
import {
  Download,
  PanelBottom,
  PanelLeft,
  PanelRight,
} from 'lucide-react';
import type { DirectorModelId, StudioExperienceMode, TtsModelId } from '../types/studio';
import { StudioTooltip } from './StudioTooltip';

export type CenterTab = 'script' | 'takes' | 'inspector' | 'api';

interface TopBarProps {
  projectName: string;
  saveStatus: 'saved' | 'saving' | 'error';
  studioMode: StudioExperienceMode;
  onChangeStudioMode: (mode: StudioExperienceMode) => void;
  centerTab: CenterTab;
  onChangeCenterTab: (tab: CenterTab) => void;
  ttsModel: TtsModelId;
  onChangeTtsModel: (m: TtsModelId) => void;
  directorModel: DirectorModelId;
  onChangeDirectorModel: (m: DirectorModelId) => void;
  apiConnected: boolean | null;
  showLeft: boolean;
  showRight: boolean;
  showBottom: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onToggleBottom: () => void;
  onOpenExport: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  projectName,
  saveStatus,
  studioMode,
  onChangeStudioMode,
  centerTab,
  onChangeCenterTab,
  ttsModel,
  onChangeTtsModel,
  directorModel,
  onChangeDirectorModel,
  apiConnected,
  showLeft,
  showRight,
  showBottom,
  onToggleLeft,
  onToggleRight,
  onToggleBottom,
  onOpenExport,
}) => {
  const navTabs: { id: CenterTab; label: string; tip: string; effect: string }[] = [
    {
      id: 'script',
      label: 'Script',
      tip: 'Write or paste your narration script and generate cinematic voiceovers.',
      effect: 'Shows your scenes, one-click AI Auto-Produce, and segment cards.',
    },
    {
      id: 'takes',
      label: 'Takes',
      tip: 'Compare multiple voice performances (Take A, B, C) side by side.',
      effect: 'Audition different acting styles and pick the best take for your timeline.',
    },
    {
      id: 'inspector',
      label: 'Quality Check',
      tip: 'AI Quality Inspector verifies your generated audio against your script.',
      effect: 'Catches missing words, stutters, speed issues, or audio clipping.',
    },
    {
      id: 'api',
      label: apiConnected === true ? 'API Ready' : apiConnected === false ? 'API Offline' : 'API & Queue',
      tip: 'Check Gemini AI connection, free-tier rate limits, and audio cache.',
      effect: 'View live model availability and manage local cached voice clips.',
    },
  ];

  return (
    <header className="h-12 shrink-0 bg-[#101319] border-b border-[#242a37] px-3.5 flex items-center justify-between gap-2.5 select-none overflow-hidden">
      {/* Zone 1: Brand & Active Project */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <span className="font-display text-sm font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
          Nebullyte Voice Studio
        </span>
        <span className="text-[#3a4356] shrink-0" aria-hidden="true">/</span>
        <span
          className="text-xs text-[#9aa5bc] truncate max-w-[150px]"
          title={projectName}
        >
          {projectName}
        </span>
        <span className="text-[11px] text-[#646f85] whitespace-nowrap shrink-0 hidden 2xl:inline">
          · {saveStatus === 'saving' ? 'Saving' : saveStatus === 'error' ? 'Error' : 'Saved'}
        </span>
      </div>

      {/* Zone 2: Primary Workspace Navigation */}
      <nav aria-label="Studio workspace views" className="flex items-center gap-1 shrink-0">
        {navTabs.map((tab) => {
          const active = centerTab === tab.id;
          return (
            <StudioTooltip
              key={tab.id}
              title={tab.label}
              description={tab.tip}
              effect={tab.effect}
              placement="bottom"
            >
              <button
                type="button"
                onClick={() => onChangeCenterTab(tab.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1f2533] text-white border border-[#343d52]'
                    : 'text-[#8e99b0] hover:text-[#dce2ee] border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            </StudioTooltip>
          );
        })}
      </nav>

      {/* Zone 3: Easy/Pro Switch, Models (Pro), Layout Toggles, Export CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Easy vs Pro Mode Segmented Switch */}
        <StudioTooltip
          title="Easy Mode vs. Pro Mode"
          description="Easy Mode hides technical audio jargon and shows only the essential sliders and one-click AI automation."
          effect="Switch to Pro Mode anytime to unlock all 40+ voice acting, tag inserter, and mastering DSP controls."
          placement="bottom"
        >
          <div
            role="group"
            aria-label="Studio complexity mode"
            className="flex items-center bg-[#151923] border border-[#2a3245] rounded p-0.5 shrink-0"
          >
            <button
              type="button"
              aria-pressed={studioMode === 'easy'}
              onClick={() => onChangeStudioMode('easy')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                studioMode === 'easy'
                  ? 'bg-[#5b6cf9] text-white'
                  : 'text-[#8e99b0] hover:text-white'
              }`}
            >
              Easy
            </button>
            <button
              type="button"
              aria-pressed={studioMode === 'pro'}
              onClick={() => onChangeStudioMode('pro')}
              className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                studioMode === 'pro'
                  ? 'bg-[#2a3348] text-white'
                  : 'text-[#8e99b0] hover:text-white'
              }`}
            >
              Pro
            </button>
          </div>
        </StudioTooltip>

        {/* Model dropdowns shown cleanly in Pro Mode */}
        {studioMode === 'pro' && (
          <div className="hidden xl:flex items-center gap-1.5">
            <StudioTooltip
              title="Voice Generator Model (TTS)"
              description="Chooses which Gemini AI voice engine speaks your narration."
              effect="3.8 Flash TTS = richest cinema voice quality. 3.8 Lite TTS = faster previews and lighter quota use."
              placement="bottom"
            >
              <select
                id="tts-model-select"
                aria-label="TTS Model"
                value={ttsModel}
                onChange={(e) => onChangeTtsModel(e.target.value as TtsModelId)}
                className="bg-[#171b24] border border-[#2a3140] text-[11px] text-[#dce2ee] rounded px-2 py-1 focus:outline-none focus:border-[#5b6cf9] font-mono"
              >
                <option value="gemini-3.8-flash-tts">3.8 Flash TTS</option>
                <option value="gemini-3.8-flash-lite-tts">3.8 Lite TTS</option>
              </select>
            </StudioTooltip>

            <StudioTooltip
              title="AI Voice Director Model"
              description="Chooses the AI brain that reads your script to plan emotions, pauses, and Telugu pronunciation."
              effect="4 Hydrogen = smartest storytelling direction. 3.1 Lite = faster, lighter analysis."
              placement="bottom"
            >
              <select
                id="director-model-select"
                aria-label="Director Model"
                value={directorModel}
                onChange={(e) => onChangeDirectorModel(e.target.value as DirectorModelId)}
                className="bg-[#171b24] border border-[#2a3140] text-[11px] text-[#dce2ee] rounded px-2 py-1 focus:outline-none focus:border-[#5b6cf9] font-mono"
              >
                <option value="gemini-4-hydrogen">4 Hydrogen</option>
                <option value="gemini-3.1-flash-lite">3.1 Lite</option>
              </select>
            </StudioTooltip>
          </div>
        )}

        <div className="flex items-center border border-[#262d3c] rounded bg-[#141820] p-0.5 shrink-0">
          <StudioTooltip
            title="Show / Hide Presets & Voices Panel"
            description="Toggles the left library sidebar for more screen space."
            effect="Hide when focusing on writing your script."
            placement="bottom"
          >
            <button
              type="button"
              onClick={onToggleLeft}
              aria-label="Toggle left sidebar"
              aria-pressed={showLeft}
              className={`p-1 rounded transition-colors cursor-pointer ${
                showLeft ? 'bg-[#252c3b] text-white' : 'text-[#6c778f] hover:text-[#c7d0e0]'
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Show / Hide Audio Timeline"
            description="Toggles the bottom multi-track timeline where voice clips, music, and SFX are mixed."
            effect="Keep open to play, trim, or add background music."
            placement="bottom"
          >
            <button
              type="button"
              onClick={onToggleBottom}
              aria-label="Toggle bottom timeline"
              aria-pressed={showBottom}
              className={`p-1 rounded transition-colors cursor-pointer ${
                showBottom ? 'bg-[#252c3b] text-white' : 'text-[#6c778f] hover:text-[#c7d0e0]'
              }`}
            >
              <PanelBottom className="w-3.5 h-3.5" />
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Show / Hide Voice & Sound Controls"
            description="Toggles the right panel where you tune mood, speed, depth, and studio mastering."
            effect="Hide for a distraction-free script view."
            placement="bottom"
          >
            <button
              type="button"
              onClick={onToggleRight}
              aria-label="Toggle right inspector"
              aria-pressed={showRight}
              className={`p-1 rounded transition-colors cursor-pointer ${
                showRight ? 'bg-[#252c3b] text-white' : 'text-[#6c778f] hover:text-[#c7d0e0]'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
            </button>
          </StudioTooltip>
        </div>

        <StudioTooltip
          title="Export Finished Audio"
          description="Download your complete voiceover as WAV, MP3, FLAC, AAC, or OGG plus ready-to-use .SRT subtitles."
          effect="Applies your studio mastering polish automatically for YouTube, DaVinci Resolve, or Premiere Pro."
          placement="bottom"
        >
          <button
            type="button"
            onClick={onOpenExport}
            className="px-3 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white text-xs font-semibold rounded transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </StudioTooltip>
      </div>
    </header>
  );
};
