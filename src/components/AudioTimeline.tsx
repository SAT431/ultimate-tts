import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Film,
  Flag,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  SkipBack,
  Square,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { TimelineClip, TimelineMarker, TrackState } from '../types/studio';
import { StudioTooltip } from './StudioTooltip';

interface AudioTimelineProps {
  clips: TimelineClip[];
  markers: TimelineMarker[];
  tracks: TrackState[];
  isPlaying: boolean;
  playheadSec: number;
  meterDb: { peakDb: number; rmsDb: number };
  onPlayToggle: () => void;
  onStop: () => void;
  onSeek: (sec: number) => void;
  onSyncFromSegments: () => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>) => void;
  onDeleteClip: (clipId: string) => void;
  onSplitClipAtPlayhead: (clipId: string) => void;
  onInsertSilenceAtPlayhead: () => void;
  onAddMarkerAtPlayhead: () => void;
  onUpdateTrack: (trackId: TrackState['id'], patch: Partial<TrackState>) => void;
  onUploadTrackAudio: (trackId: 'music' | 'sfx', file: File) => void;
}

const WaveformClipCanvas: React.FC<{
  peaks: number[];
  color: string;
  isSilence?: boolean;
}> = ({ peaks, color, isSilence }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth || 120;
    const h = canvas.clientHeight || 30;
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (isSilence || peaks.length === 0) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    ctx.fillStyle = color;
    const barCount = Math.max(8, Math.min(peaks.length, Math.floor(w / 2.5)));
    const barW = w / barCount;
    const mid = h / 2;

    for (let i = 0; i < barCount; i++) {
      const pIdx = Math.floor((i / barCount) * peaks.length);
      const amp = Math.max(0.06, Math.min(1, peaks[pIdx] ?? 0.1));
      const barH = amp * (h - 6);
      ctx.fillRect(i * barW + 0.5, mid - barH / 2, Math.max(1, barW - 1), barH);
    }
  }, [peaks, color, isSilence]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="waveform-canvas"
      className="w-full h-full block pointer-events-none"
    />
  );
};

function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export const AudioTimeline: React.FC<AudioTimelineProps> = ({
  clips,
  markers,
  tracks,
  isPlaying,
  playheadSec,
  meterDb,
  onPlayToggle,
  onStop,
  onSeek,
  onSyncFromSegments,
  onUpdateClip,
  onDeleteClip,
  onSplitClipAtPlayhead,
  onInsertSilenceAtPlayhead,
  onAddMarkerAtPlayhead,
  onUpdateTrack,
  onUploadTrackAudio,
}) => {
  const [zoomPxPerSec, setZoomPxPerSec] = useState(44);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{
    clipId: string;
    startClientX: number;
    initialStartSec: number;
  } | null>(null);
  const [showRefVideo, setShowRefVideo] = useState(false);
  const [refVideoUrl, setRefVideoUrl] = useState<string | null>(null);

  const musicInputRef = useRef<HTMLInputElement>(null);
  const sfxInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const videoElRef = useRef<HTMLVideoElement>(null);
  const lanesScrollRef = useRef<HTMLDivElement>(null);

  const totalDurationSec = useMemo(() => {
    let maxEnd = 30;
    for (const c of clips) {
      const eff = Math.max(0.1, c.durationSec - c.trimStartSec - c.trimEndSec);
      if (c.startSec + eff + 4 > maxEnd) maxEnd = c.startSec + eff + 4;
    }
    return Math.ceil(maxEnd);
  }, [clips]);

  const selectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipId) ?? null,
    [clips, selectedClipId]
  );

  // Sync reference video with playhead
  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid || !refVideoUrl) return;
    if (Math.abs(vid.currentTime - playheadSec) > 0.25) {
      vid.currentTime = playheadSec;
    }
    if (isPlaying && vid.paused) {
      void vid.play().catch(() => {});
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [playheadSec, isPlaying, refVideoUrl]);

  // Drag clip repositioning
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const deltaPx = e.clientX - dragging.startClientX;
      const nextStart = Math.max(0, Math.round((dragging.initialStartSec + deltaPx / zoomPxPerSec) * 20) / 20);
      onUpdateClip(dragging.clipId, { startSec: nextStart });
    };
    const onUp = () => setDragging(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, zoomPxPerSec, onUpdateClip]);

  const timelineWidthPx = Math.max(900, Math.ceil(totalDurationSec * zoomPxPerSec));
  const meterPercent = Math.max(0, Math.min(100, ((meterDb.peakDb + 60) / 60) * 100));

  const rulerTicks = useMemo(() => {
    const step = zoomPxPerSec >= 60 ? 1 : zoomPxPerSec >= 28 ? 2 : 5;
    const arr: number[] = [];
    for (let s = 0; s <= totalDurationSec; s += step) {
      arr.push(s);
    }
    return arr;
  }, [totalDurationSec, zoomPxPerSec]);

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const sec = Math.max(0, x / zoomPxPerSec);
    onSeek(Math.round(sec * 20) / 20);
  };

  return (
    <section
      aria-label="Multi-Track Audio Timeline"
      className="h-60 shrink-0 bg-[#101319] border-t border-[#242a37] flex flex-col select-none"
    >
      {/* Transport & Timeline Editing Bar */}
      <div className="h-10 px-3 border-b border-[#202633] flex items-center justify-between gap-3 bg-[#131720]">
        {/* Transport buttons & Timecode */}
        <div className="flex items-center gap-1.5">
          <StudioTooltip title="Jump to Start" description="Moves the playhead back to 00:00.00.">
            <button
              type="button"
              aria-label="Return playhead to start"
              onClick={() => onSeek(0)}
              className="p-1.5 bg-[#1a1f2b] hover:bg-[#242b3c] border border-[#2a3244] rounded text-[#cfd7ea] cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
          </StudioTooltip>
          <StudioTooltip
            title={isPlaying ? 'Pause Playback' : 'Play Full Timeline'}
            description="Plays your narration together with background music, SFX, and live mastering polish."
            effect="Tip: You can also press Spacebar anytime."
          >
            <button
              type="button"
              aria-label={isPlaying ? 'Pause timeline playback' : 'Play timeline'}
              onClick={onPlayToggle}
              className="px-2.5 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] text-white rounded text-xs font-medium flex items-center gap-1 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
          </StudioTooltip>
          <StudioTooltip title="Stop & Rewind" description="Stops playback and returns the playhead to the start.">
            <button
              type="button"
              aria-label="Stop timeline playback"
              onClick={onStop}
              className="p-1.5 bg-[#1a1f2b] hover:bg-[#242b3c] border border-[#2a3244] rounded text-[#cfd7ea] cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          </StudioTooltip>

          <div className="ml-2 px-2.5 py-1 bg-[#0c0e13] border border-[#232937] rounded font-mono text-xs text-[#e8ecf4] tabular-nums">
            {formatTimecode(playheadSec)} <span className="text-[#5e687e]">/</span>{' '}
            <span className="text-[#8a95ad]">{formatTimecode(totalDurationSec)}</span>
          </div>

          {/* Real-time Audio Peak Meter */}
          <StudioTooltip
            title="Live Loudness Meter"
            description="Shows your audio volume level in real time during playback."
            effect="Blue/amber is clean studio loudness; red means audio is hitting the peak limiter."
          >
            <div className="hidden md:flex items-center gap-2 ml-2">
              <div className="w-24 h-2 bg-[#0c0e13] border border-[#232937] rounded overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    meterDb.peakDb > -1.5
                      ? 'bg-rose-500'
                      : meterDb.peakDb > -9
                        ? 'bg-amber-400'
                        : 'bg-[#5b6cf9]'
                  }`}
                  style={{ width: `${meterPercent}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-[#7e89a1] tabular-nums w-14">
                {meterDb.peakDb <= -59 ? '-inf dB' : `${meterDb.peakDb.toFixed(1)} dB`}
              </span>
            </div>
          </StudioTooltip>
        </div>

        {/* Editing & Sync Actions */}
        <div className="flex items-center gap-1.5">
          <StudioTooltip
            title="Sync Voice Clips"
            description="Re-aligns all generated script segments neatly onto the timeline in order with their pause gaps."
            effect="Keeps your background music and sound effects intact."
          >
            <button
              type="button"
              onClick={onSyncFromSegments}
              className="px-2 py-1 bg-[#191e29] hover:bg-[#242b3c] border border-[#293143] rounded text-[11px] text-[#cfd7ea] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3" /> Sync VO Clips
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Split Selected Clip"
            description="Cuts the clicked audio clip into two pieces right at the blue playhead line."
            effect="Click a clip first, place the playhead where you want to cut, then click Split."
          >
            <button
              type="button"
              disabled={!selectedClip}
              onClick={() => selectedClip && onSplitClipAtPlayhead(selectedClip.id)}
              className="px-2 py-1 bg-[#191e29] hover:bg-[#242b3c] disabled:opacity-40 border border-[#293143] rounded text-[11px] text-[#cfd7ea] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Scissors className="w-3 h-3" /> Split
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Insert 1-Second Dramatic Silence"
            description="Adds a 1-second silent pause at the playhead and shifts later voice clips forward automatically."
            effect="Great for giving big revelations breathing room."
          >
            <button
              type="button"
              onClick={onInsertSilenceAtPlayhead}
              className="px-2 py-1 bg-[#191e29] hover:bg-[#242b3c] border border-[#293143] rounded text-[11px] text-[#cfd7ea] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3 h-3" /> 1s Silence
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Add Timeline Marker"
            description="Drops a yellow cue flag on the ruler at the current time."
            effect="Helps you remember scene cuts or music swells."
          >
            <button
              type="button"
              onClick={onAddMarkerAtPlayhead}
              className="px-2 py-1 bg-[#191e29] hover:bg-[#242b3c] border border-[#293143] rounded text-[11px] text-[#cfd7ea] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Flag className="w-3 h-3" /> Marker
            </button>
          </StudioTooltip>

          <StudioTooltip
            title="Reference Video Sync"
            description="Opens a mini video monitor so you can load your rough video cut and play your narration in sync with picture."
          >
            <button
              type="button"
              onClick={() => setShowRefVideo((v) => !v)}
              className={`px-2 py-1 border rounded text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                showRefVideo
                  ? 'bg-[#252d44] border-[#5b6cf9] text-white'
                  : 'bg-[#191e29] border-[#293143] text-[#cfd7ea] hover:bg-[#242b3c]'
              }`}
            >
              <Film className="w-3 h-3" /> Ref Video
            </button>
          </StudioTooltip>

          <div className="flex items-center border border-[#262d3c] rounded bg-[#151922] ml-1">
            <StudioTooltip title="Zoom Out Timeline" description="Shows more seconds on screen at once.">
              <button
                type="button"
                aria-label="Zoom out timeline"
                onClick={() => setZoomPxPerSec((z) => Math.max(16, z - 10))}
                className="p-1 text-[#8f9bb4] hover:text-white cursor-pointer"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
            </StudioTooltip>
            <StudioTooltip title="Zoom In Timeline" description="Zooms closer into waveforms for precise trimming and splits.">
              <button
                type="button"
                aria-label="Zoom in timeline"
                onClick={() => setZoomPxPerSec((z) => Math.min(120, z + 10))}
                className="p-1 text-[#8f9bb4] hover:text-white cursor-pointer"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </StudioTooltip>
          </div>
        </div>
      </div>

      {/* Selected Clip Inspector Strip (Non-Destructive Trim, Fade, Crossfade, Gain) */}
      {selectedClip && (
        <div className="px-3 py-1.5 border-b border-[#202633] bg-[#141822] flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="flex items-center gap-2">
            <span className="font-medium text-white truncate max-w-[180px]">
              {selectedClip.name}
            </span>
            <span className="font-mono text-[#7c879f] tabular-nums">
              Start {selectedClip.startSec.toFixed(2)}s · Dur{' '}
              {Math.max(0.1, selectedClip.durationSec - selectedClip.trimStartSec - selectedClip.trimEndSec).toFixed(2)}s
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <label className="flex items-center gap-1 text-[#9ca7be]">
              Trim In
              <input
                type="number"
                min={0}
                max={Math.max(0, selectedClip.durationSec - 0.2)}
                step={0.1}
                value={selectedClip.trimStartSec}
                onChange={(e) => onUpdateClip(selectedClip.id, { trimStartSec: Math.max(0, Number(e.target.value) || 0) })}
                className="w-12 bg-[#0e1117] border border-[#2a3140] rounded px-1 py-0.5 text-white text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#9ca7be]">
              Trim Out
              <input
                type="number"
                min={0}
                max={Math.max(0, selectedClip.durationSec - 0.2)}
                step={0.1}
                value={selectedClip.trimEndSec}
                onChange={(e) => onUpdateClip(selectedClip.id, { trimEndSec: Math.max(0, Number(e.target.value) || 0) })}
                className="w-12 bg-[#0e1117] border border-[#2a3140] rounded px-1 py-0.5 text-white text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#9ca7be]">
              Fade In
              <input
                type="number"
                min={0}
                max={4}
                step={0.05}
                value={selectedClip.fadeInSec}
                onChange={(e) => onUpdateClip(selectedClip.id, { fadeInSec: Math.max(0, Number(e.target.value) || 0) })}
                className="w-12 bg-[#0e1117] border border-[#2a3140] rounded px-1 py-0.5 text-white text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#9ca7be]">
              Fade Out
              <input
                type="number"
                min={0}
                max={4}
                step={0.05}
                value={selectedClip.fadeOutSec}
                onChange={(e) => onUpdateClip(selectedClip.id, { fadeOutSec: Math.max(0, Number(e.target.value) || 0) })}
                className="w-12 bg-[#0e1117] border border-[#2a3140] rounded px-1 py-0.5 text-white text-right"
              />
            </label>
            <label className="flex items-center gap-1 text-[#9ca7be]">
              Gain dB
              <input
                type="number"
                min={-24}
                max={12}
                step={0.5}
                value={selectedClip.gainDb}
                onChange={(e) => onUpdateClip(selectedClip.id, { gainDb: Number(e.target.value) || 0 })}
                className="w-12 bg-[#0e1117] border border-[#2a3140] rounded px-1 py-0.5 text-white text-right"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                onDeleteClip(selectedClip.id);
                setSelectedClipId(null);
              }}
              className="text-rose-400 hover:text-rose-300 inline-flex items-center gap-1 cursor-pointer font-sans"
            >
              <Trash2 className="w-3 h-3" /> Remove
            </button>
          </div>
        </div>
      )}

      {/* Multi-Track Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Track Controls Column */}
        <div className="w-48 shrink-0 bg-[#12161f] border-r border-[#242a37] flex flex-col">
          <div className="h-10 border-b border-[#202633] px-2.5 flex flex-col justify-center">
            <span className="text-[10px] font-mono text-[#6a758c]">TIMECODE / MARKERS</span>
          </div>
          <div className="flex-1 divide-y divide-[#1d2330]">
            {tracks.map((tr) => (
              <div key={tr.id} className="h-11 px-2.5 flex flex-col justify-center gap-0.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-medium text-[#dce2ee] truncate">
                    {tr.name}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {tr.id !== 'narration' && (
                      <StudioTooltip
                        title={`Upload ${tr.name}`}
                        description={`Import an MP3 or WAV file from your computer onto the ${tr.name} track.`}
                        effect="Background music automatically ducks quieter when narration plays."
                      >
                        <button
                          type="button"
                          aria-label={`Upload ${tr.name} audio`}
                          onClick={() =>
                            tr.id === 'music'
                              ? musicInputRef.current?.click()
                              : sfxInputRef.current?.click()
                          }
                          className="p-0.5 text-[#8a96ae] hover:text-white cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                        </button>
                      </StudioTooltip>
                    )}
                    <StudioTooltip title={`Mute ${tr.name}`} description="Silences this track during playback.">
                      <button
                        type="button"
                        aria-label={`Mute ${tr.name}`}
                        onClick={() => onUpdateTrack(tr.id, { muted: !tr.muted })}
                        className={`w-5 h-4 text-[10px] font-mono rounded cursor-pointer ${
                          tr.muted
                            ? 'bg-rose-500/25 text-rose-300 border border-rose-500/40'
                            : 'bg-[#1a1f2b] text-[#838fa6] hover:text-white'
                        }`}
                      >
                        M
                      </button>
                    </StudioTooltip>
                    <StudioTooltip title={`Solo ${tr.name}`} description="Plays ONLY this track so you can hear it clearly by itself.">
                      <button
                        type="button"
                        aria-label={`Solo ${tr.name}`}
                        onClick={() => onUpdateTrack(tr.id, { solo: !tr.solo })}
                        className={`w-5 h-4 text-[10px] font-mono rounded cursor-pointer ${
                          tr.solo
                            ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40'
                            : 'bg-[#1a1f2b] text-[#838fa6] hover:text-white'
                        }`}
                      >
                        S
                      </button>
                    </StudioTooltip>
                  </div>
                </div>
                <StudioTooltip
                  title={`${tr.name} Volume`}
                  description={`Adjusts loudness of the ${tr.name} track in decibels (dB).`}
                  effect="Slide left to make quieter; slide right to boost."
                  className="block w-full"
                >
                  <div className="flex items-center gap-1.5">
                    <input
                      type="range"
                      aria-label={`${tr.name} volume`}
                      min={-30}
                      max={6}
                      step={0.5}
                      value={tr.volumeDb}
                      onChange={(e) => onUpdateTrack(tr.id, { volumeDb: parseFloat(e.target.value) })}
                      className="flex-1 studio-slider"
                    />
                    <span className="font-mono text-[10px] text-[#7c879f] tabular-nums w-9 text-right">
                      {tr.volumeDb > 0 ? `+${tr.volumeDb}` : tr.volumeDb}dB
                    </span>
                  </div>
                </StudioTooltip>
              </div>
            ))}
          </div>
          <input
            ref={musicInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadTrackAudio('music', f);
              e.target.value = '';
            }}
          />
          <input
            ref={sfxInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadTrackAudio('sfx', f);
              e.target.value = '';
            }}
          />
        </div>

        {/* Scrollable Ruler + Multi-Track Waveform Canvas Lanes */}
        <div ref={lanesScrollRef} className="flex-1 overflow-x-auto overflow-y-hidden relative bg-[#0c0f14]">
          <div style={{ width: `${timelineWidthPx}px` }} className="relative h-full flex flex-col">
            {/* Two-Tier Header: Timecode Ruler (top) + Scene Markers Lane (bottom) */}
            <div onClick={handleRulerClick} className="h-10 border-b border-[#222836] bg-[#11151d] cursor-pointer flex flex-col">
              <div className="h-5 relative border-b border-[#1c222e]">
                {rulerTicks.map((s) => (
                  <div
                    key={s}
                    style={{ left: `${s * zoomPxPerSec}px` }}
                    className="absolute top-0 bottom-0 border-l border-[#262d3d] pl-1 text-[10px] font-mono text-[#6c778f] tabular-nums leading-5"
                  >
                    {formatTimecode(s).slice(0, 5)}
                  </div>
                ))}
              </div>
              <div className="h-5 relative bg-[#0e1218]">
                {markers.map((m) => (
                  <div
                    key={m.id}
                    style={{ left: `${m.timeSec * zoomPxPerSec}px` }}
                    className="absolute top-0.5 bottom-0.5 border-l-2 border-amber-400/80 pl-1.5 pr-2 text-[10px] text-amber-200/95 bg-[#191d27]/90 whitespace-nowrap pointer-events-none flex items-center"
                  >
                    {m.label}
                  </div>
                ))}
              </div>
            </div>

            {/* Track Clip Lanes */}
            <div className="flex-1 divide-y divide-[#1b202c] relative">
              {tracks.map((tr) => {
                const trackClips = clips.filter((c) => c.trackId === tr.id);
                const waveColor =
                  tr.id === 'narration'
                    ? '#7f8eff'
                    : tr.id === 'music'
                      ? '#38bdf8'
                      : '#f59e0b';

                return (
                  <div key={tr.id} className="h-11 relative">
                    {trackClips.length === 0 && tr.id === 'narration' && (
                      <div className="absolute inset-0 flex items-center pl-4 text-[11px] text-[#5c677d] pointer-events-none">
                        Generate narration segments above to populate interactive waveform clips here.
                      </div>
                    )}
                    {trackClips.map((clip) => {
                      const effDur = Math.max(0.2, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
                      const leftPx = clip.startSec * zoomPxPerSec;
                      const widthPx = Math.max(24, effDur * zoomPxPerSec);
                      const isSel = clip.id === selectedClipId;
                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setSelectedClipId(clip.id);
                            setDragging({
                              clipId: clip.id,
                              startClientX: e.clientX,
                              initialStartSec: clip.startSec,
                            });
                          }}
                          className={`absolute top-1 bottom-1 rounded border overflow-hidden cursor-grab active:cursor-grabbing ${
                            clip.isSilence
                              ? 'bg-[#171b23] border-[#2c3445]'
                              : isSel
                                ? 'bg-[#1d253d] border-[#6b7bff]'
                                : 'bg-[#161c2c] border-[#2b344d] hover:border-[#435075]'
                          }`}
                        >
                          <div className="absolute inset-0">
                            <WaveformClipCanvas
                              peaks={clip.peaks}
                              color={waveColor}
                              isSilence={clip.isSilence}
                            />
                          </div>
                          <div className="relative z-10 px-1.5 py-0.5 text-[10px] font-medium text-white/90 truncate bg-gradient-to-b from-black/55 to-transparent">
                            {clip.name}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Playhead Needle */}
              <div
                style={{ left: `${playheadSec * zoomPxPerSec}px` }}
                className="absolute top-0 bottom-0 w-px bg-[#8392ff] pointer-events-none z-20"
              >
                <div className="w-2.5 h-2.5 -ml-[5px] -mt-1 bg-[#8392ff] rotate-45" />
              </div>
            </div>
          </div>
        </div>

        {/* Optional Reference Video Sync Monitor */}
        {showRefVideo && (
          <div className="w-60 shrink-0 bg-[#11151d] border-l border-[#242a37] p-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-[#dce2ee]">Reference Video Sync</span>
              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="text-[#8e9cff] hover:text-white cursor-pointer"
              >
                Load MP4/WebM
              </button>
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    if (refVideoUrl) URL.revokeObjectURL(refVideoUrl);
                    setRefVideoUrl(URL.createObjectURL(file));
                  }
                  e.target.value = '';
                }}
              />
            </div>
            {refVideoUrl ? (
              <video
                ref={videoElRef}
                src={refVideoUrl}
                muted
                className="w-full flex-1 bg-black rounded object-contain"
              />
            ) : (
              <div className="flex-1 bg-[#0b0e13] border border-dashed border-[#272f40] rounded flex items-center justify-center text-[11px] text-[#6d7890] text-center px-3">
                Load a documentary cut to sync voiceover playback to picture.
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
