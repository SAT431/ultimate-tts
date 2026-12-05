import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, FileText, X } from 'lucide-react';
import {
  formatNleExportFilename,
  generateSubtitlesFromTimeline,
} from '../engine/scriptEngine';
import { triggerTextDownload } from '../engine/fileImport';
import type { ExportRecord, Project, TimelineClip } from '../types/studio';
import { StudioTooltip } from './StudioTooltip';

interface ExportModalProps {
  open: boolean;
  project: Project;
  selectedSegmentId: string | null;
  onClose: () => void;
  onRenderExport: (params: {
    clips: TimelineClip[];
    format: 'wav' | 'mp3' | 'flac' | 'aac' | 'ogg';
    sampleRate: number;
    bitDepth: 16 | 24;
    scope: ExportRecord['scope'];
    mastered: boolean;
    nleConvention: ExportRecord['nleConvention'];
    includeSubtitles: boolean;
    outputFilename: string;
  }) => Promise<{ downloadUrl: string; nativeSourceRate: number }>;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  project,
  selectedSegmentId,
  onClose,
  onRenderExport,
}) => {
  const [format, setFormat] = useState<'wav' | 'mp3' | 'flac' | 'aac' | 'ogg'>('wav');
  const [sampleRate, setSampleRate] = useState<number>(48000);
  const [bitDepth, setBitDepth] = useState<16 | 24>(24);
  const [scope, setScope] = useState<ExportRecord['scope']>('full');
  const [mastered, setMastered] = useState(true);
  const [nleConvention, setNleConvention] = useState<ExportRecord['nleConvention']>('davinci');
  const [includeSubtitles, setIncludeSubtitles] = useState(true);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastDownloadUrl, setLastDownloadUrl] = useState<string | null>(null);

  const scopeClips = useMemo(() => {
    if (scope === 'segment' && selectedSegmentId) {
      return project.timelineClips.filter((c) => c.segmentId === selectedSegmentId);
    }
    if (scope === 'scene' && selectedSegmentId) {
      const seg = project.segments.find((s) => s.id === selectedSegmentId);
      if (seg) {
        const sceneSegIds = new Set(
          project.segments.filter((s) => s.sceneId === seg.sceneId).map((s) => s.id)
        );
        return project.timelineClips.filter((c) => c.segmentId && sceneSegIds.has(c.segmentId));
      }
    }
    return project.timelineClips;
  }, [project.timelineClips, project.segments, scope, selectedSegmentId]);

  const previewFilename = useMemo(
    () =>
      formatNleExportFilename(
        project.name,
        nleConvention,
        scope === 'full' ? 'Master' : scope === 'scene' ? 'Scene' : scope === 'stems' ? 'VO_Stem' : 'Segment',
        format,
        mastered
      ),
    [project.name, nleConvention, scope, format, mastered]
  );

  if (!open) return null;

  const handleExport = async () => {
    setError(null);
    setRendering(true);
    try {
      const result = await onRenderExport({
        clips: scope === 'stems' ? scopeClips.filter((c) => c.trackId === 'narration') : scopeClips,
        format,
        sampleRate,
        bitDepth,
        scope,
        mastered,
        nleConvention,
        includeSubtitles,
        outputFilename: previewFilename,
      });
      setLastDownloadUrl(result.downloadUrl);

      // Trigger file download cleanly
      const a = document.createElement('a');
      a.href = result.downloadUrl;
      a.download = previewFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      if (includeSubtitles) {
        const srt = generateSubtitlesFromTimeline(project.timelineClips, project.segments, 'srt');
        triggerTextDownload(previewFilename.replace(/\.[^.]+$/, '.srt'), srt);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setRendering(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Master Audio"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-[#131720] border border-[#2a3142] rounded-md shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-[#222938] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Export Audio & Subtitles</h2>
            <p className="text-xs text-[#8894ac] mt-0.5">
              Powered by local FFmpeg broadcast rendering with NLE-ready naming and measured subtitle timestamps.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close export modal"
            onClick={onClose}
            className="p-1.5 text-[#8590a6] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Format & Encoding */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <StudioTooltip
              title="Audio Format"
              description="WAV is uncompressed best quality for video editors; MP3 is smaller and easy to share."
              className="block w-full"
            >
              <div>
                <label htmlFor="exp-format" className="block text-xs text-[#9aa5bc] mb-1">
                  Audio Format
                </label>
                <select
                  id="exp-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value as typeof format)}
                  className="w-full bg-[#181c26] border border-[#2c3447] rounded px-2.5 py-1.5 text-xs text-white font-mono"
                >
                  <option value="wav">WAV (Uncompressed PCM)</option>
                  <option value="flac">FLAC (Lossless)</option>
                  <option value="mp3">MP3 (320 kbps)</option>
                  <option value="aac">AAC (256 kbps)</option>
                  <option value="ogg">OGG Vorbis (Q7)</option>
                </select>
              </div>
            </StudioTooltip>

            <StudioTooltip
              title="Sample Rate"
              description="Use 48,000 Hz for YouTube/DaVinci/Premiere video timelines, or 44,100 Hz for podcasts."
              className="block w-full"
            >
              <div>
                <label htmlFor="exp-rate" className="block text-xs text-[#9aa5bc] mb-1">
                  Sample Rate
                </label>
                <select
                  id="exp-rate"
                  value={sampleRate}
                  onChange={(e) => setSampleRate(Number(e.target.value))}
                  className="w-full bg-[#181c26] border border-[#2c3447] rounded px-2.5 py-1.5 text-xs text-white font-mono"
                >
                  <option value={24000}>24,000 Hz (Native Gemini)</option>
                  <option value={44100}>44,100 Hz (CD / Podcast)</option>
                  <option value={48000}>48,000 Hz (Film / NLE)</option>
                </select>
              </div>
            </StudioTooltip>

            <StudioTooltip
              title="Bit Depth"
              description="24-bit gives extra editing headroom in DaVinci Resolve and Premiere Pro."
              className="block w-full"
            >
              <div>
                <label htmlFor="exp-bit" className="block text-xs text-[#9aa5bc] mb-1">
                  Bit Depth (WAV/FLAC)
                </label>
                <select
                  id="exp-bit"
                  value={bitDepth}
                  onChange={(e) => setBitDepth(Number(e.target.value) as 16 | 24)}
                  className="w-full bg-[#181c26] border border-[#2c3447] rounded px-2.5 py-1.5 text-xs text-white font-mono"
                >
                  <option value={16}>16-bit PCM</option>
                  <option value={24}>24-bit Studio PCM</option>
                </select>
              </div>
            </StudioTooltip>
          </div>

          <p className="text-[11px] text-[#7c88a1] bg-[#0f1219] border border-[#202634] rounded px-3 py-2">
            Source transparency: Gemini 3.8 TTS outputs native 24 kHz 16-bit mono WAV. Selecting 44.1 kHz or 48 kHz resamples cleanly for video timeline compatibility without inventing new high-frequency detail.
          </p>

          {/* Scope, Mastering & NLE Naming */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <StudioTooltip
              title="Export Scope"
              description="Export the complete mixed project, only the narrator voice track, one scene, or a single line."
              className="block w-full"
            >
              <div>
                <label htmlFor="exp-scope" className="block text-xs text-[#9aa5bc] mb-1">
                  Export Scope
                </label>
                <select
                  id="exp-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ExportRecord['scope'])}
                  className="w-full bg-[#181c26] border border-[#2c3447] rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="full">Complete Mixed Voiceover Timeline</option>
                  <option value="stems">Narration VO Stem Only</option>
                  <option value="scene">Active Scene Only</option>
                  <option value="segment">Selected Segment Only</option>
                </select>
              </div>
            </StudioTooltip>

            <StudioTooltip
              title="Editor Filename Style"
              description="Formats the exported filename automatically for DaVinci Resolve, Premiere Pro, Blender, or Unreal Engine."
              className="block w-full"
            >
              <div>
                <label htmlFor="exp-nle" className="block text-xs text-[#9aa5bc] mb-1">
                  NLE Naming Convention
                </label>
                <select
                  id="exp-nle"
                  value={nleConvention}
                  onChange={(e) => setNleConvention(e.target.value as ExportRecord['nleConvention'])}
                  className="w-full bg-[#181c26] border border-[#2c3447] rounded px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="davinci">DaVinci Resolve</option>
                  <option value="premiere">Adobe Premiere Pro</option>
                  <option value="blender">Blender Video Sequencer</option>
                  <option value="unreal">Unreal Engine Audio Asset</option>
                  <option value="standard">Standard Naming</option>
                </select>
              </div>
            </StudioTooltip>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <StudioTooltip
              title="Apply Mastering Polish"
              description="Bakes your EQ, warmth, clarity, and -14 LUFS broadcast loudness into the exported file."
              effect="Uncheck if you prefer to master the raw voice yourself in an external DAW."
            >
              <label className="flex items-center gap-2 text-xs text-[#dce2ee] cursor-pointer">
                <input
                  type="checkbox"
                  checked={mastered}
                  onChange={(e) => setMastered(e.target.checked)}
                  className="accent-[#5b6cf9]"
                />
                <span>Apply Mastering DSP Chain (uncheck for Raw Audio)</span>
              </label>
            </StudioTooltip>

            <StudioTooltip
              title="Auto-Download .SRT Subtitles"
              description="Downloads a perfectly timed .SRT caption file matching your timeline clips."
              effect="Drop straight into YouTube, Premiere Pro, or DaVinci Resolve."
            >
              <label className="flex items-center gap-2 text-xs text-[#dce2ee] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSubtitles}
                  onChange={(e) => setIncludeSubtitles(e.target.checked)}
                  className="accent-[#5b6cf9]"
                />
                <span>Bundle .SRT Subtitles</span>
              </label>
            </StudioTooltip>
          </div>

          {/* Live filename & direct subtitle downloads */}
          <div className="p-3 bg-[#0e1117] border border-[#222836] rounded flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] text-[#7c879f]">Output Filename</div>
              <div className="font-mono text-xs text-[#b7c4ff] truncate">{previewFilename}</div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    previewFilename.replace(/\.[^.]+$/, '.srt'),
                    generateSubtitlesFromTimeline(project.timelineClips, project.segments, 'srt')
                  )
                }
                className="px-2.5 py-1 bg-[#1a1f2c] hover:bg-[#242b3d] border border-[#2c3448] rounded text-[11px] text-[#dce2ee] inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3 h-3" /> Download SRT
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerTextDownload(
                    previewFilename.replace(/\.[^.]+$/, '.vtt'),
                    generateSubtitlesFromTimeline(project.timelineClips, project.segments, 'vtt')
                  )
                }
                className="px-2.5 py-1 bg-[#1a1f2c] hover:bg-[#242b3d] border border-[#2c3448] rounded text-[11px] text-[#dce2ee] inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3 h-3" /> Download VTT
              </button>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded text-xs text-rose-200">
              {error}
            </div>
          )}

          {lastDownloadUrl && !error && (
            <div className="p-3 bg-emerald-500/10 border border-emerald-500/30 rounded text-xs text-emerald-200 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Export rendered successfully.
              </span>
              <a
                href={lastDownloadUrl}
                download={previewFilename}
                className="underline font-medium text-emerald-100"
              >
                Download again
              </a>
            </div>
          )}

          {/* Export History */}
          {project.exportHistory.length > 0 && (
            <div className="space-y-1.5 pt-2 border-t border-[#202633]">
              <h3 className="text-xs font-semibold text-[#dce2ee]">Export History</h3>
              <div className="divide-y divide-[#1d2330] text-[11px] font-mono tabular-nums">
                {project.exportHistory.slice(0, 5).map((rec) => (
                  <div key={rec.id} className="py-1.5 flex items-center justify-between text-[#9aa5bc]">
                    <span className="truncate">{rec.filename}</span>
                    <span className="shrink-0 ml-2">
                      {rec.format.toUpperCase()} · {rec.sampleRate / 1000}kHz · {rec.mastered ? 'Mastered' : 'Raw'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#222938] bg-[#101319] flex items-center justify-between">
          <span className="text-xs text-[#7d88a0] font-mono tabular-nums">
            {scopeClips.filter((c) => !c.isSilence).length} audio clip(s) ready
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-[#1b202d] hover:bg-[#252c3e] text-xs text-[#cfd7ea] rounded cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={rendering}
              onClick={handleExport}
              className="px-4 py-1.5 bg-[#5b6cf9] hover:bg-[#6a7afa] disabled:opacity-50 text-white text-xs font-semibold rounded flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{rendering ? 'Rendering with FFmpeg...' : `Render ${format.toUpperCase()}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
