import React, { useState } from 'react';
import {
  Activity,
  Plus,
  RotateCcw,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  ALL_EMOTIONS,
  CINEMATIC_MASTER_PROFILE,
  DEFAULT_CHARACTERISTICS,
  DEFAULT_MASTERING,
  DEFAULT_PERFORMANCE,
} from '../data/presets';
import type {
  EmotionId,
  MasteringSettings,
  PerformanceControls,
  StudioExperienceMode,
  VoiceCharacteristics,
  VoiceProfile,
} from '../types/studio';
import { StudioTooltip } from './StudioTooltip';

interface RightControlPanelProps {
  studioMode: StudioExperienceMode;
  activePresetName: string;
  voiceProfile: VoiceProfile;
  mastering: MasteringSettings;
  onUpdateVoiceProfile: (next: VoiceProfile) => void;
  onUpdateMastering: (next: MasteringSettings) => void;
  onSwitchToPro: () => void;
}

interface PrecisionSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  layer?: 'AI Prompt' | 'Local DSP' | 'Native';
  description?: string;
  effect?: string;
  onChange: (val: number) => void;
}

const PrecisionSlider: React.FC<PrecisionSliderProps> = ({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  layer,
  description,
  effect,
  onChange,
}) => {
  const content = (
    <div className="space-y-1 w-full">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <label htmlFor={id} className="text-[#c8d0e0] truncate cursor-help">
          {label}
          {layer && <span className="text-[#646f85] ml-1.5">· {layer}</span>}
        </label>
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            aria-label={`${label} numeric value`}
            value={Number.isInteger(step) ? Math.round(value) : Number(value.toFixed(2))}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) onChange(Math.max(min, Math.min(max, v)));
            }}
            className="w-14 bg-[#171b24] border border-[#282f3e] rounded px-1.5 py-0.5 text-right font-mono text-[11px] text-[#e6eaf2] tabular-nums focus:outline-none focus:border-[#5b6cf9]"
          />
          {unit && <span className="text-[10px] font-mono text-[#768299] w-6">{unit}</span>}
        </div>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full studio-slider"
      />
    </div>
  );

  if (!description) return content;

  return (
    <StudioTooltip
      title={label}
      description={description}
      effect={effect}
      className="block w-full"
    >
      {content}
    </StudioTooltip>
  );
};

export const RightControlPanel: React.FC<RightControlPanelProps> = ({
  studioMode,
  activePresetName,
  voiceProfile,
  mastering,
  onUpdateVoiceProfile,
  onUpdateMastering,
  onSwitchToPro,
}) => {
  const [tab, setTab] = useState<'voice' | 'mastering'>('voice');
  const [emotionToAdd, setEmotionToAdd] = useState<EmotionId>('dramatic');

  const updateChar = <K extends keyof VoiceCharacteristics>(
    key: K,
    val: VoiceCharacteristics[K]
  ) => {
    onUpdateVoiceProfile({
      ...voiceProfile,
      characteristics: { ...voiceProfile.characteristics, [key]: val },
    });
  };

  const updatePerf = <K extends keyof PerformanceControls>(
    key: K,
    val: PerformanceControls[K]
  ) => {
    onUpdateVoiceProfile({
      ...voiceProfile,
      performance: { ...voiceProfile.performance, [key]: val },
    });
    // Sync Pitch Offset directly with live Web Audio / FFmpeg mastering pitchShiftSemitones
    if (key === 'pitchSemitones') {
      onUpdateMastering({
        ...mastering,
        pitchShiftSemitones: Number(val),
      });
    }
  };

  const updateMaster = <K extends keyof MasteringSettings>(
    key: K,
    val: MasteringSettings[K]
  ) => {
    onUpdateMastering({ ...mastering, [key]: val });
  };

  const toggleCinematicMaster = () => {
    if (mastering.cinematicMasterActive) {
      onUpdateMastering({ ...DEFAULT_MASTERING, cinematicMasterActive: false });
    } else {
      onUpdateMastering({
        ...mastering,
        ...CINEMATIC_MASTER_PROFILE,
        cinematicMasterActive: true,
        bypassAll: false,
      });
    }
  };

  const addEmotion = () => {
    if (voiceProfile.emotions.some((e) => e.emotion === emotionToAdd)) return;
    onUpdateVoiceProfile({
      ...voiceProfile,
      emotions: [...voiceProfile.emotions, { emotion: emotionToAdd, intensity: 65 }],
    });
  };

  const primaryEmotion = voiceProfile.emotions[0] ?? { emotion: 'serious' as EmotionId, intensity: 70 };

  return (
    <aside
      aria-label="Voice, Emotion, and Mastering Controls"
      className="w-80 shrink-0 bg-[#12151b] border-l border-[#242a37] flex flex-col min-h-0"
    >
      {/* Panel Mode Tabs */}
      <div className="grid grid-cols-2 border-b border-[#242a37] bg-[#101319]">
        <StudioTooltip
          title={studioMode === 'easy' ? 'Voice & Mood' : 'Voice & Acting'}
          description="Control how the narrator acts, feels, and speaks your script."
          effect="Changes apply the next time you generate voiceover audio."
          placement="bottom"
          className="block w-full"
        >
          <button
            type="button"
            onClick={() => setTab('voice')}
            className={`w-full py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              tab === 'voice'
                ? 'border-[#5b6cf9] text-white bg-[#161a23]'
                : 'border-transparent text-[#8590a6] hover:text-[#cfd6e6]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{studioMode === 'easy' ? 'Voice & Mood' : 'Voice & Acting'}</span>
          </button>
        </StudioTooltip>

        <StudioTooltip
          title={studioMode === 'easy' ? 'Sound Polish' : 'Mastering DSP'}
          description="Instant studio audio polish (EQ, warmth, clarity, loudness) applied live."
          effect="You hear these changes immediately on playback without re-generating AI speech."
          placement="bottom"
          className="block w-full"
        >
          <button
            type="button"
            onClick={() => setTab('mastering')}
            className={`w-full py-2.5 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              tab === 'mastering'
                ? 'border-[#5b6cf9] text-white bg-[#161a23]'
                : 'border-transparent text-[#8590a6] hover:text-[#cfd6e6]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>{studioMode === 'easy' ? 'Sound Polish' : 'Mastering DSP'}</span>
          </button>
        </StudioTooltip>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0 p-3.5 space-y-5">
        {studioMode === 'easy' ? (
          /* ===================== EASY MODE (CLEAN, BEGINNER-FRIENDLY) ===================== */
          tab === 'voice' ? (
            <>
              {/* Active Style Summary */}
              <div className="p-3 bg-[#161b26] border border-[#262e42] rounded space-y-1">
                <div className="text-[11px] text-[#7f8ba3]">Active Style</div>
                <div className="text-xs font-semibold text-white truncate">
                  {activePresetName}
                </div>
                <div className="text-[11px] text-[#9aa7c0]">
                  Voice: <span className="text-[#b6c2ff] font-medium">{voiceProfile.characteristics.voiceName}</span> · {voiceProfile.characteristics.accent}
                </div>
              </div>

              {/* Essential 5 Easy Controls */}
              <section className="space-y-3.5 pb-4 border-b border-[#202633]">
                <StudioTooltip
                  title="Main Emotion"
                  description="Sets the overall emotional feeling of the narrator's voice."
                  effect="Change from Suspenseful to Warm, Dramatic, Terrifying, or Inspirational depending on your video."
                  className="block w-full"
                >
                  <div>
                    <label htmlFor="easy-emotion" className="block text-[11px] text-[#b4bfd4] mb-1">
                      Main Emotion / Mood
                    </label>
                    <select
                      id="easy-emotion"
                      value={primaryEmotion.emotion}
                      onChange={(e) => {
                        const nextEmotion = e.target.value as EmotionId;
                        const rest = voiceProfile.emotions.slice(1).filter((em) => em.emotion !== nextEmotion);
                        onUpdateVoiceProfile({
                          ...voiceProfile,
                          emotions: [{ emotion: nextEmotion, intensity: primaryEmotion.intensity }, ...rest],
                        });
                      }}
                      className="w-full bg-[#181c24] border border-[#2a3140] rounded px-2.5 py-1.5 text-xs text-white"
                    >
                      {ALL_EMOTIONS.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label} ({em.group})
                        </option>
                      ))}
                    </select>
                  </div>
                </StudioTooltip>

                <PrecisionSlider
                  id="easy-emotion-strength"
                  label="Emotion Strength"
                  value={primaryEmotion.intensity}
                  min={0}
                  max={100}
                  unit="%"
                  description="Controls how strongly the narrator expresses the chosen emotion."
                  effect="Lower = calm and subtle. Higher = intense, dramatic movie-style acting."
                  onChange={(v) => {
                    onUpdateVoiceProfile({
                      ...voiceProfile,
                      emotions: voiceProfile.emotions.map((em, idx) =>
                        idx === 0 ? { ...em, intensity: v } : em
                      ),
                      performance: { ...voiceProfile.performance, emotionalIntensity: v },
                    });
                  }}
                />

                <StudioTooltip
                  title="Accent & Language"
                  description="Guides pronunciation style and natural accent for your script."
                  effect="Choose Telugu or Indian English for Indian names, history, and Romanized Telugu scripts."
                  className="block w-full"
                >
                  <div>
                    <label htmlFor="easy-accent" className="block text-[11px] text-[#b4bfd4] mb-1">
                      Accent & Language
                    </label>
                    <select
                      id="easy-accent"
                      value={voiceProfile.characteristics.accent}
                      onChange={(e) =>
                        updateChar('accent', e.target.value as VoiceCharacteristics['accent'])
                      }
                      className="w-full bg-[#181c24] border border-[#2a3140] rounded px-2.5 py-1.5 text-xs text-white"
                    >
                      <option value="Standard English">Standard English</option>
                      <option value="Indian English">Indian English</option>
                      <option value="American English">American English</option>
                      <option value="British English">British English</option>
                      <option value="Telugu">Telugu</option>
                      <option value="Hindi">Hindi</option>
                      <option value="Tamil">Tamil</option>
                      <option value="Malayalam">Malayalam</option>
                    </select>
                  </div>
                </StudioTooltip>

                <PrecisionSlider
                  id="easy-speed"
                  label="Speaking Speed"
                  value={voiceProfile.performance.speakingSpeed}
                  min={0.65}
                  max={1.45}
                  step={0.02}
                  unit="x"
                  description="Controls how fast or slow the narrator reads your script."
                  effect="Below 1.0x = slower, cinematic suspense. Above 1.0x = faster, upbeat YouTube pace."
                  onChange={(v) => {
                    const estWpm = Math.round(v * 138);
                    onUpdateVoiceProfile({
                      ...voiceProfile,
                      performance: {
                        ...voiceProfile.performance,
                        speakingSpeed: v,
                        targetWpm: Math.max(90, Math.min(200, estWpm)),
                      },
                    });
                  }}
                />

                <PrecisionSlider
                  id="easy-deep"
                  label="Voice Deepness"
                  value={voiceProfile.characteristics.deepness}
                  min={0}
                  max={100}
                  description="Controls how deep and heavy the narrator's voice feels."
                  effect="Higher = deep movie-trailer bass gravitas. Lower = lighter, brighter everyday voice."
                  onChange={(v) => updateChar('deepness', v)}
                />

                <PrecisionSlider
                  id="easy-warm"
                  label="Voice Warmth"
                  value={voiceProfile.characteristics.warmth}
                  min={0}
                  max={100}
                  description="Controls how friendly and comforting vs. cold and sharp the voice sounds."
                  effect="Higher = warm storytelling feel. Lower = cold, serious, investigative tone."
                  onChange={(v) => updateChar('warmth', v)}
                />
              </section>

              {/* Quick Pro Mode Link */}
              <div className="space-y-2">
                <p className="text-[11px] text-[#7c879f] leading-relaxed">
                  Tip: Hover over any button or slider anywhere in the studio to see what it changes.
                </p>
                <StudioTooltip
                  title="Unlock Pro Mode"
                  description="Reveals all 40+ fine-grained voice controls, multi-emotion blending, inline script tags, and the full 20-knob audio mastering rack."
                  effect="You can switch back to Easy Mode at any time."
                  className="block w-full"
                >
                  <button
                    type="button"
                    onClick={onSwitchToPro}
                    className="w-full py-2 px-3 bg-[#171c28] hover:bg-[#202738] border border-[#2b344a] rounded text-xs text-[#b5c2ff] font-medium cursor-pointer transition-colors"
                  >
                    Switch to Pro Mode (40+ Controls)
                  </button>
                </StudioTooltip>
              </div>
            </>
          ) : (
            /* EASY MODE: SOUND POLISH TAB */
            <>
              <section className="space-y-2.5 pb-4 border-b border-[#202633]">
                <StudioTooltip
                  title="One-Click Cinematic Master"
                  description="Automatically applies a Netflix-style broadcast studio mastering chain to your narration."
                  effect="Cleans low rumble, boosts rich voice clarity, balances loudness to -14 LUFS, and prevents clipping."
                  className="block w-full"
                >
                  <button
                    type="button"
                    onClick={toggleCinematicMaster}
                    className={`w-full py-2.5 px-3 rounded text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      mastering.cinematicMasterActive
                        ? 'bg-[#5b6cf9] text-white'
                        : 'bg-[#1b2030] hover:bg-[#242b40] text-[#e6eaf2] border border-[#343e59]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {mastering.cinematicMasterActive
                        ? 'Cinematic Master: ON'
                        : 'Turn On Cinematic Master'}
                    </span>
                  </button>
                </StudioTooltip>

                <StudioTooltip
                  title="Compare Original vs. Polished"
                  description="Switch instantly between the raw AI recording and your mastered studio sound while listening."
                  effect="Hear the exact difference your audio polish makes without changing any files."
                  className="block w-full"
                >
                  <button
                    type="button"
                    aria-pressed={mastering.bypassAll}
                    onClick={() => updateMaster('bypassAll', !mastering.bypassAll)}
                    className={`w-full py-1.5 px-2.5 rounded text-xs font-medium border transition-colors cursor-pointer ${
                      mastering.bypassAll
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-[#171b24] border-[#282f3e] text-[#b4bfd4] hover:text-white'
                    }`}
                  >
                    {mastering.bypassAll ? 'Hearing: Original Raw Voice' : 'Hearing: Polished Studio Sound'}
                  </button>
                </StudioTooltip>
              </section>

              <section className="space-y-3.5 pb-4 border-b border-[#202633]">
                <PrecisionSlider
                  id="easy-dsp-warm"
                  label="Studio Bass & Warmth"
                  value={mastering.vocalWarmth}
                  min={0}
                  max={100}
                  unit="%"
                  description="Adds rich, full-bodied studio microphone warmth to the voice."
                  effect="Higher = fuller cinema voice. Lower = thinner, radio-style sound."
                  onChange={(v) => updateMaster('vocalWarmth', v)}
                />

                <PrecisionSlider
                  id="easy-dsp-clarity"
                  label="Voice Clarity"
                  value={mastering.presenceBoost}
                  min={0}
                  max={100}
                  unit="%"
                  description="Brings the narrator's words forward so every syllable cuts clearly through background music."
                  effect="Higher = crisper, clearer speech on phone speakers and headphones."
                  onChange={(v) => updateMaster('presenceBoost', v)}
                />

                <PrecisionSlider
                  id="easy-dsp-pitch"
                  label="Live Pitch Shift"
                  value={mastering.pitchShiftSemitones}
                  min={-6}
                  max={6}
                  step={0.5}
                  unit="st"
                  description="Raises or lowers the voice pitch immediately during playback and export."
                  effect="Negative (-1 to -2 st) makes the voice deeper instantly; positive makes it higher."
                  onChange={(v) => updatePerf('pitchSemitones', v)}
                />

                <StudioTooltip
                  title="Studio Room Echo (Reverb)"
                  description="Adds a subtle acoustic room feel around the voice."
                  effect="Keep off for tight podcasts, or turn on lightly (8–15%) for epic trailers and horror."
                  className="block w-full"
                >
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Subtle Room Echo (Reverb)</span>
                    <input
                      type="checkbox"
                      checked={mastering.reverbEnabled}
                      onChange={(e) => updateMaster('reverbEnabled', e.target.checked)}
                      className="accent-[#5b6cf9]"
                    />
                  </label>
                </StudioTooltip>

                {mastering.reverbEnabled && (
                  <PrecisionSlider
                    id="easy-dsp-rmix"
                    label="Echo Amount"
                    value={mastering.reverbMix}
                    min={0}
                    max={45}
                    unit="%"
                    description="Controls how noticeable the room echo is."
                    effect="5–12% = realistic studio room. 25%+ = dramatic cinema hall."
                    onChange={(v) => updateMaster('reverbMix', v)}
                  />
                )}

                <StudioTooltip
                  title="Auto-Lower Music When Speaking"
                  description="Automatically lowers your background music track whenever the narrator talks."
                  effect="Keeps your voice easy to understand without manually editing music volume."
                  className="block w-full"
                >
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Auto-Lower Music During Voice</span>
                    <input
                      type="checkbox"
                      checked={mastering.autoDuckingEnabled}
                      onChange={(e) => updateMaster('autoDuckingEnabled', e.target.checked)}
                      className="accent-[#5b6cf9]"
                    />
                  </label>
                </StudioTooltip>
              </section>

              <button
                type="button"
                onClick={onSwitchToPro}
                className="w-full py-2 px-3 bg-[#171c28] hover:bg-[#202738] border border-[#2b344a] rounded text-xs text-[#b5c2ff] font-medium cursor-pointer transition-colors"
              >
                Open Full Pro Mastering Rack
              </button>
            </>
          )
        ) : (
          /* ===================== PRO MODE (FULL 40+ STUDIO CONTROLS + TOOLTIPS) ===================== */
          tab === 'voice' ? (
            <>
              {/* Multi-Emotion & Intra-Sentence Acting System */}
              <section className="space-y-3 pb-4 border-b border-[#202633]">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white">Emotion & Acting System</h3>
                  <span className="text-[11px] text-[#737e96]">AI Direction</span>
                </div>

                <div className="flex gap-1.5">
                  <StudioTooltip
                    title="Blend Multiple Emotions"
                    description="Pick a second or third emotion to mix together (for example, Suspenseful + Whispering)."
                    effect="Click Blend to add it to your active emotion mix below."
                    className="flex-1 block"
                  >
                    <select
                      aria-label="Select emotion to blend"
                      value={emotionToAdd}
                      onChange={(e) => setEmotionToAdd(e.target.value as EmotionId)}
                      className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                    >
                      {ALL_EMOTIONS.map((em) => (
                        <option key={em.id} value={em.id}>
                          {em.label} ({em.group})
                        </option>
                      ))}
                    </select>
                  </StudioTooltip>
                  <button
                    type="button"
                    onClick={addEmotion}
                    className="px-2.5 py-1 bg-[#242b3c] hover:bg-[#313a50] text-white text-xs rounded inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Blend
                  </button>
                </div>

                <div className="space-y-2.5">
                  {voiceProfile.emotions.map((item) => {
                    const meta = ALL_EMOTIONS.find((e) => e.id === item.emotion);
                    return (
                      <StudioTooltip
                        key={item.emotion}
                        title={`${meta?.label ?? item.emotion} Emotion`}
                        description={`Controls how much "${meta?.label ?? item.emotion}" feeling is blended into the narrator's acting.`}
                        effect="Higher % = stronger emotion; 0% = turned off."
                        className="block w-full"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#dce2ee] font-medium">
                              {meta?.label ?? item.emotion}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[#9ea9c0] tabular-nums">
                                {item.intensity}%
                              </span>
                              {voiceProfile.emotions.length > 1 && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${item.emotion}`}
                                  onClick={() =>
                                    onUpdateVoiceProfile({
                                      ...voiceProfile,
                                      emotions: voiceProfile.emotions.filter(
                                        (e) => e.emotion !== item.emotion
                                      ),
                                    })
                                  }
                                  className="text-[#667188] hover:text-rose-400 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            type="range"
                            aria-label={`${item.emotion} intensity`}
                            min={0}
                            max={100}
                            value={item.intensity}
                            onChange={(e) =>
                              onUpdateVoiceProfile({
                                ...voiceProfile,
                                emotions: voiceProfile.emotions.map((em) =>
                                  em.emotion === item.emotion
                                    ? { ...em, intensity: parseInt(e.target.value, 10) }
                                    : em
                                ),
                              })
                            }
                            className="w-full studio-slider"
                          />
                        </div>
                      </StudioTooltip>
                    );
                  })}
                </div>

                {/* Intra-Sentence Emotional Progression */}
                <div className="pt-2 border-t border-[#1e2430] space-y-2">
                  <StudioTooltip
                    title="Intra-Sentence Emotional Arc"
                    description="Makes the narrator shift emotion smoothly inside a single sentence (Start -> Build -> Climax)."
                    effect="Example: begin Calm, build Suspenseful, and finish Dramatic or Chilling."
                    className="block w-full"
                  >
                    <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                      <span>Intra-Sentence Emotional Arc</span>
                      <input
                        type="checkbox"
                        checked={voiceProfile.arc.enabled}
                        onChange={(e) =>
                          onUpdateVoiceProfile({
                            ...voiceProfile,
                            arc: { ...voiceProfile.arc, enabled: e.target.checked },
                          })
                        }
                        className="accent-[#5b6cf9]"
                      />
                    </label>
                  </StudioTooltip>
                  {voiceProfile.arc.enabled && (
                    <div className="grid grid-cols-3 gap-1.5 pt-1">
                      {(['openingEmotion', 'buildEmotion', 'climaxEmotion'] as const).map((field, i) => (
                        <div key={field}>
                          <label className="block text-[10px] text-[#7c879f] mb-0.5">
                            {i === 0 ? 'Start' : i === 1 ? 'Build' : 'Climax'}
                          </label>
                          <select
                            value={voiceProfile.arc[field]}
                            onChange={(e) =>
                              onUpdateVoiceProfile({
                                ...voiceProfile,
                                arc: { ...voiceProfile.arc, [field]: e.target.value as EmotionId },
                              })
                            }
                            className="w-full bg-[#171b24] border border-[#282f3e] rounded px-1 py-1 text-[11px] text-[#e6eaf2]"
                          >
                            {ALL_EMOTIONS.map((em) => (
                              <option key={em.id} value={em.id}>
                                {em.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Voice Characteristics */}
              <section className="space-y-3 pb-4 border-b border-[#202633]">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white">Voice Characteristics</h3>
                  <StudioTooltip
                    title="Reset Voice Characteristics"
                    description="Restores deepness, warmth, roughness, and accent back to studio defaults."
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateVoiceProfile({
                          ...voiceProfile,
                          characteristics: {
                            ...DEFAULT_CHARACTERISTICS,
                            voiceName: voiceProfile.characteristics.voiceName,
                          },
                        })
                      }
                      className="text-[11px] text-[#838fa6] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </StudioTooltip>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <StudioTooltip
                    title="Accent & Language"
                    description="Guides regional pronunciation and cadence."
                    effect="Select Telugu or Indian English for Indian names and bilingual scripts."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="vc-accent" className="block text-[11px] text-[#96a1b8] mb-1">
                        Accent & Language
                      </label>
                      <select
                        id="vc-accent"
                        value={voiceProfile.characteristics.accent}
                        onChange={(e) =>
                          updateChar('accent', e.target.value as VoiceCharacteristics['accent'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="Standard English">Standard English</option>
                        <option value="Indian English">Indian English</option>
                        <option value="American English">American English</option>
                        <option value="British English">British English</option>
                        <option value="Telugu">Telugu</option>
                        <option value="Hindi">Hindi</option>
                        <option value="Tamil">Tamil</option>
                        <option value="Malayalam">Malayalam</option>
                      </select>
                    </div>
                  </StudioTooltip>

                  <StudioTooltip
                    title="Age Character"
                    description="Shapes vocal maturity and tone weight."
                    effect="Mature / Elder adds gravity for documentaries; Young Adult feels fresher for YouTube."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="vc-age" className="block text-[11px] text-[#96a1b8] mb-1">
                        Age Character
                      </label>
                      <select
                        id="vc-age"
                        value={voiceProfile.characteristics.age}
                        onChange={(e) =>
                          updateChar('age', e.target.value as VoiceCharacteristics['age'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="young">Young Adult</option>
                        <option value="adult">Adult</option>
                        <option value="mature">Mature</option>
                        <option value="elder">Elder / Gravitas</option>
                      </select>
                    </div>
                  </StudioTooltip>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <StudioTooltip
                    title="Vocal Texture"
                    description="Sets the surface feel of the voice."
                    effect="Gravelly/Smoky = gritty thriller; Velvety/Smooth = calm, luxury storytelling."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="vc-texture" className="block text-[11px] text-[#96a1b8] mb-1">
                        Vocal Texture
                      </label>
                      <select
                        id="vc-texture"
                        value={voiceProfile.characteristics.vocalTexture}
                        onChange={(e) =>
                          updateChar('vocalTexture', e.target.value as VoiceCharacteristics['vocalTexture'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="cinematic">Cinematic</option>
                        <option value="smooth">Smooth</option>
                        <option value="velvety">Velvety</option>
                        <option value="gravelly">Gravelly</option>
                        <option value="crisp">Crisp</option>
                        <option value="smoky">Smoky</option>
                      </select>
                    </div>
                  </StudioTooltip>

                  <StudioTooltip
                    title="Voice Gender"
                    description="Directs vocal timbre framing alongside the chosen voice actor."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="vc-gender" className="block text-[11px] text-[#96a1b8] mb-1">
                        Voice Gender
                      </label>
                      <select
                        id="vc-gender"
                        value={voiceProfile.characteristics.gender}
                        onChange={(e) =>
                          updateChar('gender', e.target.value as VoiceCharacteristics['gender'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="neutral">Neutral</option>
                      </select>
                    </div>
                  </StudioTooltip>
                </div>

                <PrecisionSlider id="vc-deep" label="Deepness" layer="AI Prompt" value={voiceProfile.characteristics.deepness} min={0} max={100} description="How low and heavy the narrator's voice feels." effect="Higher = deeper trailer bass; Lower = lighter tone." onChange={(v) => updateChar('deepness', v)} />
                <PrecisionSlider id="vc-warm" label="Warmth" layer="AI Prompt" value={voiceProfile.characteristics.warmth} min={0} max={100} description="Richness and human friendliness in the voice." effect="Higher = cozy storytelling; Lower = cold clinical delivery." onChange={(v) => updateChar('warmth', v)} />
                <PrecisionSlider id="vc-rough" label="Roughness" layer="AI Prompt" value={voiceProfile.characteristics.roughness} min={0} max={100} description="Adds subtle gravelly rasp to the voice." effect="Higher = weathered thriller grit; Lower = clean and smooth." onChange={(v) => updateChar('roughness', v)} />
                <PrecisionSlider id="vc-breath" label="Breathiness" layer="AI Prompt" value={voiceProfile.characteristics.breathiness} min={0} max={100} description="Adds airy, close-to-the-microphone intimacy." effect="Higher = hushed ASMR/horror feel; Lower = crisp broadcast." onChange={(v) => updateChar('breathiness', v)} />
                <PrecisionSlider id="vc-res" label="Resonance" layer="AI Prompt" value={voiceProfile.characteristics.resonance} min={0} max={100} description="Chest-voice fullness and theatrical projection." effect="Higher = booming cinema voice; Lower = casual conversational." onChange={(v) => updateChar('resonance', v)} />
                <PrecisionSlider id="vc-soft" label="Softness" layer="AI Prompt" value={voiceProfile.characteristics.softness} min={0} max={100} description="Gentleness of vocal attack on words." effect="Higher = soothing and delicate; Lower = punchy and firm." onChange={(v) => updateChar('softness', v)} />
                <PrecisionSlider id="vc-energy" label="Vocal Energy" layer="AI Prompt" value={voiceProfile.characteristics.vocalEnergy} min={0} max={100} description="Overall drive, enthusiasm, and forward momentum." effect="Higher = hype/action energy; Lower = calm and restrained." onChange={(v) => updateChar('vocalEnergy', v)} />
                <PrecisionSlider id="vc-auth" label="Authoritative Delivery" layer="AI Prompt" value={voiceProfile.characteristics.authoritativeDelivery} min={0} max={100} description="Commanding, trustworthy documentary presence." effect="Higher = news anchor / war doc authority; Lower = casual friend." onChange={(v) => updateChar('authoritativeDelivery', v)} />
                <PrecisionSlider id="vc-nat" label="Naturalness" layer="AI Prompt" value={voiceProfile.characteristics.naturalness} min={0} max={100} description="Human-like micro-inflections and relaxed flow." effect="Keep high (80–95) for realistic human speech." onChange={(v) => updateChar('naturalness', v)} />
              </section>

              {/* Performance Controls */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white">Performance Controls</h3>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateVoiceProfile({
                        ...voiceProfile,
                        performance: { ...DEFAULT_PERFORMANCE },
                      })
                    }
                    className="text-[11px] text-[#838fa6] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <StudioTooltip
                    title="Speaking Rhythm"
                    description="Controls the timing pattern between phrases."
                    effect="Cinematic Slow = dramatic pauses; Staccato = punchy breaking-news energy."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="pc-rhythm" className="block text-[11px] text-[#96a1b8] mb-1">
                        Speaking Rhythm
                      </label>
                      <select
                        id="pc-rhythm"
                        value={voiceProfile.performance.speakingRhythm}
                        onChange={(e) =>
                          updatePerf('speakingRhythm', e.target.value as PerformanceControls['speakingRhythm'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="measured">Measured</option>
                        <option value="cinematic-slow">Cinematic Slow</option>
                        <option value="flowing">Flowing</option>
                        <option value="conversational">Conversational</option>
                        <option value="staccato">Staccato</option>
                      </select>
                    </div>
                  </StudioTooltip>

                  <StudioTooltip
                    title="Sentence Ending"
                    description="Controls how the narrator's voice finishes each sentence."
                    effect="Falling = decisive authority; Lingering Suspense = leaves tension hanging."
                    className="block w-full"
                  >
                    <div>
                      <label htmlFor="pc-ending" className="block text-[11px] text-[#96a1b8] mb-1">
                        Sentence Ending
                      </label>
                      <select
                        id="pc-ending"
                        value={voiceProfile.performance.sentenceEnding}
                        onChange={(e) =>
                          updatePerf('sentenceEnding', e.target.value as PerformanceControls['sentenceEnding'])
                        }
                        className="w-full bg-[#181c24] border border-[#282f3e] rounded px-2 py-1 text-xs text-[#e6eaf2]"
                      >
                        <option value="falling-authoritative">Falling Authority</option>
                        <option value="lingering-suspense">Lingering Suspense</option>
                        <option value="neutral">Neutral</option>
                        <option value="rising-inquisitive">Rising Inquisitive</option>
                      </select>
                    </div>
                  </StudioTooltip>
                </div>

                <PrecisionSlider id="pc-speed" label="Speaking Speed" layer="AI Prompt" value={voiceProfile.performance.speakingSpeed} min={0.65} max={1.45} step={0.01} unit="x" description="Directs the narrator's speaking tempo." effect="Lower = slower dramatic weight; Higher = faster energetic read." onChange={(v) => updatePerf('speakingSpeed', v)} />
                <PrecisionSlider id="pc-wpm" label="Target Pace" layer="AI Prompt" value={voiceProfile.performance.targetWpm} min={90} max={200} unit="wpm" description="Target Words Per Minute for script duration estimates and AI pacing." effect="115–130 WPM = cinema documentary; 150–170 WPM = YouTube / news." onChange={(v) => updatePerf('targetWpm', v)} />
                <PrecisionSlider id="pc-pitch" label="Pitch Offset" layer="Local DSP" value={voiceProfile.performance.pitchSemitones} min={-6} max={6} step={0.5} unit="st" description="Shifts vocal pitch up or down in real-time playback and export." effect="Negative = deeper voice immediately; Positive = higher pitch." onChange={(v) => updatePerf('pitchSemitones', v)} />
                <PrecisionSlider id="pc-int" label="Emotional Intensity" layer="AI Prompt" value={voiceProfile.performance.emotionalIntensity} min={0} max={100} description="Overall expressive intensity of the acting." effect="Higher = dramatic swings; Lower = steady, restrained." onChange={(v) => updatePerf('emotionalIntensity', v)} />
                <PrecisionSlider id="pc-emph" label="Dramatic Emphasis" layer="AI Prompt" value={voiceProfile.performance.dramaticEmphasis} min={0} max={100} description="How strongly key words are stressed." effect="Higher = punchy highlights on important facts or reveals." onChange={(v) => updatePerf('dramaticEmphasis', v)} />
                <PrecisionSlider id="pc-whisp" label="Whispering" layer="AI Prompt" value={voiceProfile.performance.whispering} min={0} max={100} description="Blends hushed whispering into the delivery." effect="Above 45 = intimate close-mic whisper." onChange={(v) => updatePerf('whispering', v)} />
                <PrecisionSlider id="pc-loud" label="Loudness Projection" layer="AI Prompt" value={voiceProfile.performance.loudness} min={0} max={100} description="How forcefully the actor projects their voice." effect="Higher = commanding announcement; Lower = quiet storytelling." onChange={(v) => updatePerf('loudness', v)} />
                <PrecisionSlider id="pc-art" label="Articulation" layer="AI Prompt" value={voiceProfile.performance.articulation} min={0} max={100} description="Crispness of consonants and word endings." effect="Keep high (80+) for clear documentary narration." onChange={(v) => updatePerf('articulation', v)} />
                <PrecisionSlider id="pc-pron" label="Pronunciation Clarity" layer="AI Prompt" value={voiceProfile.performance.pronunciationClarity} min={0} max={100} description="Careful enunciation of technical, foreign, or Telugu words." effect="Higher = cleaner pronunciation on names and acronyms." onChange={(v) => updatePerf('pronunciationClarity', v)} />
                <PrecisionSlider id="pc-pfreq" label="Pause Frequency" layer="AI Prompt" value={voiceProfile.performance.pauseFrequency} min={0} max={100} description="How often the narrator takes natural dramatic breaths." effect="Higher = more suspenseful beats between clauses." onChange={(v) => updatePerf('pauseFrequency', v)} />
                <PrecisionSlider id="pc-pdur" label="Pause Duration" layer="Local DSP" value={voiceProfile.performance.pauseDurationMs} min={150} max={2500} step={50} unit="ms" description="Default silence gap placed after each segment on the timeline." effect="Higher = longer cinematic breathing room between paragraphs." onChange={(v) => updatePerf('pauseDurationMs', v)} />
                <PrecisionSlider id="pc-var" label="Emotional Variation" layer="AI Prompt" value={voiceProfile.performance.emotionalVariation} min={0} max={100} description="Dynamic pitch and mood variety across sentences." effect="Higher = expressive storytelling; Lower = monotone / hypnotic." onChange={(v) => updatePerf('emotionalVariation', v)} />
              </section>
            </>
          ) : (
            /* PRO MODE: FULL MASTERING DSP TAB */
            <>
              <section className="space-y-2.5 pb-4 border-b border-[#202633]">
                <StudioTooltip
                  title="One-Click Cinematic Master"
                  description="Applies a studio-calibrated broadcast EQ, compression, de-esser, warmth, and -14 LUFS loudness chain."
                  effect="Works live during playback and during FFmpeg export—never damages raw recordings."
                  className="block w-full"
                >
                  <button
                    type="button"
                    onClick={toggleCinematicMaster}
                    className={`w-full py-2.5 px-3 rounded text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      mastering.cinematicMasterActive
                        ? 'bg-[#5b6cf9] text-white'
                        : 'bg-[#1b2030] hover:bg-[#242b40] text-[#e6eaf2] border border-[#343e59]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {mastering.cinematicMasterActive ? 'Cinematic Master Active' : 'Apply Cinematic Master'}
                    </span>
                  </button>
                </StudioTooltip>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <StudioTooltip
                    title="A/B Bypass Comparison"
                    description="Temporarily bypasses all mastering effects so you can compare raw audio against mastered audio."
                    className="flex-1 block"
                  >
                    <button
                      type="button"
                      aria-pressed={mastering.bypassAll}
                      onClick={() => updateMaster('bypassAll', !mastering.bypassAll)}
                      className={`w-full py-1.5 px-2 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                        mastering.bypassAll
                          ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                          : 'bg-[#171b24] border-[#282f3e] text-[#a5b0c7] hover:text-white'
                      }`}
                    >
                      {mastering.bypassAll ? 'A/B: Raw Unprocessed' : 'A/B: Mastered Chain'}
                    </button>
                  </StudioTooltip>
                  <StudioTooltip
                    title="Reset DSP"
                    description="Resets all EQ, compression, reverb, and loudness sliders to flat neutral defaults."
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateMastering({ ...DEFAULT_MASTERING })}
                      className="py-1.5 px-2.5 bg-[#171b24] hover:bg-[#202634] border border-[#282f3e] rounded text-[11px] text-[#9aa5bc] hover:text-white cursor-pointer"
                    >
                      Reset DSP
                    </button>
                  </StudioTooltip>
                </div>
                <p className="text-[11px] text-[#758098] leading-snug">
                  Live Web Audio DSP preview & FFmpeg broadcast export. Original raw recordings remain untouched.
                </p>
              </section>

              {/* EQ & Filters */}
              <section className="space-y-2.5 pb-4 border-b border-[#202633]">
                <h3 className="text-xs font-semibold text-white">Parametric EQ & Filters</h3>
                <PrecisionSlider id="dsp-hpf" label="High-Pass Filter" value={mastering.highPassHz} min={20} max={200} unit="Hz" description="Cuts muddy sub-bass rumble below this frequency." effect="65–85 Hz removes low rumble without thinning the voice." onChange={(v) => updateMaster('highPassHz', v)} />
                <PrecisionSlider id="dsp-lpf" label="Low-Pass Filter" value={mastering.lowPassHz} min={6000} max={20000} step={100} unit="Hz" description="Smooths harsh ultra-high hiss above this frequency." effect="Lower (8–12 kHz) creates a softer vintage radio feel." onChange={(v) => updateMaster('lowPassHz', v)} />
                <PrecisionSlider id="dsp-low" label="EQ Low (135 Hz)" value={mastering.eqLowGainDb} min={-12} max={12} step={0.2} unit="dB" description="Boosts or cuts chest-voice bass warmth." effect="Positive = deeper, richer voice; Negative = lighter, cleaner." onChange={(v) => updateMaster('eqLowGainDb', v)} />
                <PrecisionSlider id="dsp-mid" label="EQ Mid (850 Hz)" value={mastering.eqMidGainDb} min={-12} max={12} step={0.2} unit="dB" description="Shapes mid-range body; cutting slightly removes boxy room tone." effect="-1 to -2 dB cleans muddiness; positive adds nasal punch." onChange={(v) => updateMaster('eqMidGainDb', v)} />
                <PrecisionSlider id="dsp-high" label="EQ High (3.8 kHz)" value={mastering.eqHighGainDb} min={-12} max={12} step={0.2} unit="dB" description="Boosts vocal sparkle and intelligibility." effect="+1 to +3 dB makes words crisp and studio-polished." onChange={(v) => updateMaster('eqHighGainDb', v)} />
              </section>

              {/* Dynamics & Cleanup */}
              <section className="space-y-2.5 pb-4 border-b border-[#202633]">
                <h3 className="text-xs font-semibold text-white">Dynamics, De-Esser & Cleanup</h3>
                <StudioTooltip title="Dynamic Range Compressor" description="Evens out quiet whispers and loud peaks so narration stays consistently audible." effect="Essential for Netflix/YouTube clarity." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Dynamic Range Compressor</span>
                    <input type="checkbox" checked={mastering.compressorEnabled} onChange={(e) => updateMaster('compressorEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.compressorEnabled && (
                  <>
                    <PrecisionSlider id="dsp-cthr" label="Comp Threshold" value={mastering.compressorThresholdDb} min={-40} max={0} unit="dB" description="Volume level where compression starts smoothing loud peaks." effect="Lower (more negative) = tighter, punchier broadcast voice." onChange={(v) => updateMaster('compressorThresholdDb', v)} />
                    <PrecisionSlider id="dsp-crat" label="Comp Ratio" value={mastering.compressorRatio} min={1} max={12} step={0.2} unit=":1" description="How strongly loud parts are tamed." effect="2.5–4:1 = smooth documentary; 6:1+ = aggressive radio trailer." onChange={(v) => updateMaster('compressorRatio', v)} />
                  </>
                )}
                <StudioTooltip title="Multiband Broadcast Smoothing" description="Balances bass, mids, and highs independently during export." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Multiband Broadcast Smoothing</span>
                    <input type="checkbox" checked={mastering.multibandEnabled} onChange={(e) => updateMaster('multibandEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                <StudioTooltip title="De-Esser (6.6 kHz)" description="Tames sharp 'S' and 'SH' sibilance sounds." effect="Makes narration easier on the ears with headphones." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>De-Esser (6.6 kHz)</span>
                    <input type="checkbox" checked={mastering.deEsserEnabled} onChange={(e) => updateMaster('deEsserEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.deEsserEnabled && (
                  <PrecisionSlider id="dsp-deess" label="De-Esser Reduction" value={mastering.deEsserAmount} min={0} max={100} unit="%" description="Strength of sibilance smoothing." effect="25–45% softens harsh 'S' sounds cleanly." onChange={(v) => updateMaster('deEsserAmount', v)} />
                )}
                <StudioTooltip title="Noise Reduction & Gate" description="Cleans background hiss between spoken sentences." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Noise Reduction & Gate</span>
                    <input type="checkbox" checked={mastering.noiseReductionEnabled} onChange={(e) => updateMaster('noiseReductionEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.noiseReductionEnabled && (
                  <PrecisionSlider id="dsp-nr" label="Noise Reduction" value={mastering.noiseReductionAmount} min={0} max={100} unit="%" description="Removes subtle background noise floor during export." onChange={(v) => updateMaster('noiseReductionAmount', v)} />
                )}
                <PrecisionSlider id="dsp-gate" label="Noise Gate Threshold" value={mastering.noiseGateThresholdDb} min={-70} max={-20} unit="dB" description="Silences quiet room noise below this level." effect="Keep around -48 to -55 dB so soft words aren't cut off." onChange={(v) => updateMaster('noiseGateThresholdDb', v)} />
                <PrecisionSlider id="dsp-breath" label="Breath Reduction" value={mastering.breathReduction} min={0} max={100} unit="%" description="Softens loud intake breaths between phrases." onChange={(v) => updateMaster('breathReduction', v)} />
              </section>

              {/* Tone, Warmth & Space */}
              <section className="space-y-2.5 pb-4 border-b border-[#202633]">
                <h3 className="text-xs font-semibold text-white">Cinematic Tone & Space</h3>
                <PrecisionSlider id="dsp-bass" label="Bass Enhancement" value={mastering.bassEnhancement} min={0} max={100} unit="%" description="Adds cinematic low-end authority to the narrator's voice." effect="Great for trailers, war docs, and deep narration." onChange={(v) => updateMaster('bassEnhancement', v)} />
                <PrecisionSlider id="dsp-warm" label="Vocal Warmth" value={mastering.vocalWarmth} min={0} max={100} unit="%" description="Adds tube-microphone analog fullness." onChange={(v) => updateMaster('vocalWarmth', v)} />
                <PrecisionSlider id="dsp-pres" label="Presence Enhancement" value={mastering.presenceBoost} min={0} max={100} unit="%" description="Boosts vocal clarity so speech cuts cleanly over music." onChange={(v) => updateMaster('presenceBoost', v)} />
                <PrecisionSlider id="dsp-sat" label="Harmonic Saturation" value={mastering.harmonicSaturation} min={0} max={100} unit="%" description="Adds subtle analog warmth and harmonic density." effect="Keep 10–25% for rich cinema texture; high values add grit." onChange={(v) => updateMaster('harmonicSaturation', v)} />
                <StudioTooltip title="Studio Room Reverb" description="Places the voice in a subtle studio or cinema hall acoustic space." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Studio Room Reverb</span>
                    <input type="checkbox" checked={mastering.reverbEnabled} onChange={(e) => updateMaster('reverbEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.reverbEnabled && (
                  <>
                    <PrecisionSlider id="dsp-rmix" label="Reverb Wet Mix" value={mastering.reverbMix} min={0} max={45} unit="%" description="Blend of room echo vs. dry voice." effect="8–14% = natural room; 25%+ = dramatic cinematic space." onChange={(v) => updateMaster('reverbMix', v)} />
                    <PrecisionSlider id="dsp-rdec" label="Reverb Decay" value={mastering.reverbDecaySec} min={0.2} max={3.0} step={0.1} unit="s" description="How long the room echo tail lasts." effect="Short (0.5s) = tight studio; Long (2.0s+) = epic hall." onChange={(v) => updateMaster('reverbDecaySec', v)} />
                  </>
                )}
              </section>

              {/* Output, Speed, Loudness & Auto-Ducking */}
              <section className="space-y-2.5">
                <div className="flex items-center gap-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-[#8894ac]" />
                  <h3 className="text-xs font-semibold text-white">Time, Loudness & Auto-Ducking</h3>
                </div>
                <PrecisionSlider id="dsp-spd" label="Playback Speed (Live)" value={mastering.speedAdjust} min={0.75} max={1.35} step={0.01} unit="x" description="Speeds up or slows down already-generated audio immediately without re-generating." onChange={(v) => updateMaster('speedAdjust', v)} />
                <PrecisionSlider id="dsp-pitch" label="Pitch Shift (Live)" value={mastering.pitchShiftSemitones} min={-6} max={6} step={0.5} unit="st" description="Shifts pitch in semitones during live playback and export." onChange={(v) => updatePerf('pitchSemitones', v)} />
                <PrecisionSlider id="dsp-lim" label="True-Peak Limiter" value={mastering.limiterCeilingDb} min={-3} max={-0.1} step={0.1} unit="dB" description="Hard ceiling that prevents digital distortion and clipping." effect="-1.0 dB is the standard broadcast safe ceiling." onChange={(v) => updateMaster('limiterCeilingDb', v)} />
                <StudioTooltip title="Loudness Normalization" description="Automatically hits broadcast/YouTube loudness standards (LUFS)." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Loudness Normalization</span>
                    <input type="checkbox" checked={mastering.loudnessNormalizeEnabled} onChange={(e) => updateMaster('loudnessNormalizeEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.loudnessNormalizeEnabled && (
                  <PrecisionSlider id="dsp-lufs" label="Target Loudness" value={mastering.loudnessTargetLufs} min={-24} max={-12} unit="LUFS" description="Target loudness standard." effect="-14 LUFS = YouTube/Spotify; -16 LUFS = Podcasts; -23 LUFS = TV." onChange={(v) => updateMaster('loudnessTargetLufs', v)} />
                )}
                <StudioTooltip title="Auto Music Ducking" description="Automatically lowers your background music track whenever the narrator speaks." className="block w-full">
                  <label className="flex items-center justify-between text-xs text-[#cfd6e6] cursor-pointer">
                    <span>Auto Music Ducking</span>
                    <input type="checkbox" checked={mastering.autoDuckingEnabled} onChange={(e) => updateMaster('autoDuckingEnabled', e.target.checked)} className="accent-[#5b6cf9]" />
                  </label>
                </StudioTooltip>
                {mastering.autoDuckingEnabled && (
                  <PrecisionSlider id="dsp-duck" label="Ducking Depth" value={mastering.autoDuckingDb} min={-24} max={-3} unit="dB" description="How many decibels the background music drops during speech." effect="-12 to -16 dB gives clear voice separation." onChange={(v) => updateMaster('autoDuckingDb', v)} />
                )}
              </section>
            </>
          )
        )}
      </div>
    </aside>
  );
};
