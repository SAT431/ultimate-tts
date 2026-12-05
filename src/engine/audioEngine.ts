import type { MasteringSettings, TimelineClip, TrackState } from '../types/studio';

function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

// Deterministic seeded PRNG for studio reverb impulse response (no Math.random jitter)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 2048;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const drive = 1 + (amount / 100) * 3.5;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeSources: AudioBufferSourceNode[] = [];
  private analyser: AnalyserNode | null = null;
  private meterBuffer = new Float32Array(1024);

  // DSP nodes for live mastering updates
  private highPass: BiquadFilterNode | null = null;
  private lowPass: BiquadFilterNode | null = null;
  private eqLow: BiquadFilterNode | null = null;
  private eqMid: BiquadFilterNode | null = null;
  private eqHigh: BiquadFilterNode | null = null;
  private deEsser: BiquadFilterNode | null = null;
  private saturator: WaveShaperNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private dryGain: GainNode | null = null;
  private wetGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private bypassDryGain: GainNode | null = null;
  private processedOutGain: GainNode | null = null;
  private narrationInput: GainNode | null = null;
  private musicInput: GainNode | null = null;
  private sfxInput: GainNode | null = null;

  private isPlayingState = false;
  private startCtxTime = 0;
  private startOffsetSec = 0;
  private playbackTotalSec = 0;
  private playbackSpeed = 1.0;
  private lastReverbDecaySec = 0.9;
  private playbackToken = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.buildGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildImpulseResponse(ctx: AudioContext, decaySec: number): AudioBuffer {
    const length = Math.max(1024, Math.floor(ctx.sampleRate * Math.max(0.2, Math.min(3.5, decaySec))));
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    const rng = mulberry32(90210);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const decay = Math.pow(1 - i / length, 2.6);
        data[i] = (rng() * 2 - 1) * decay * 0.4;
      }
    }
    return impulse;
  }

  private buildGraph(ctx: AudioContext): void {
    this.narrationInput = ctx.createGain();
    this.musicInput = ctx.createGain();
    this.sfxInput = ctx.createGain();

    this.highPass = ctx.createBiquadFilter();
    this.highPass.type = 'highpass';

    this.lowPass = ctx.createBiquadFilter();
    this.lowPass.type = 'lowpass';

    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 140;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 850;
    this.eqMid.Q.value = 1.1;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3600;

    this.deEsser = ctx.createBiquadFilter();
    this.deEsser.type = 'peaking';
    this.deEsser.frequency.value = 6600;
    this.deEsser.Q.value = 2.4;

    this.saturator = ctx.createWaveShaper();
    this.saturator.oversample = '2x';

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.attack.value = 0.012;
    this.compressor.release.value = 0.14;

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.buildImpulseResponse(ctx, 0.9);

    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.05;

    this.bypassDryGain = ctx.createGain();
    this.processedOutGain = ctx.createGain();

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.72;

    // Narration passes through Mastering DSP chain (and parallel bypass branch)
    this.narrationInput.connect(this.bypassDryGain);
    this.bypassDryGain.connect(this.analyser);

    this.narrationInput
      .connect(this.highPass)
      .connect(this.lowPass)
      .connect(this.eqLow)
      .connect(this.eqMid)
      .connect(this.eqHigh)
      .connect(this.deEsser)
      .connect(this.saturator)
      .connect(this.compressor);

    this.compressor.connect(this.dryGain);
    this.compressor.connect(this.reverbNode);
    this.reverbNode.connect(this.wetGain);

    this.dryGain.connect(this.limiter);
    this.wetGain.connect(this.limiter);
    this.limiter.connect(this.processedOutGain);
    this.processedOutGain.connect(this.analyser);

    // Music & SFX mix cleanly into master analyser
    this.musicInput.connect(this.analyser);
    this.sfxInput.connect(this.analyser);

    this.analyser.connect(ctx.destination);
  }

  public applyMastering(m: MasteringSettings): void {
    if (!this.ctx || !this.highPass || !this.lowPass || !this.eqLow || !this.eqMid || !this.eqHigh || !this.deEsser || !this.saturator || !this.compressor || !this.dryGain || !this.wetGain || !this.limiter || !this.bypassDryGain || !this.processedOutGain) {
      return;
    }

    const now = this.ctx.currentTime;
    this.playbackSpeed = Math.max(0.7, Math.min(1.4, m.speedAdjust || 1));

    if (m.bypassAll) {
      this.bypassDryGain.gain.setTargetAtTime(1, now, 0.015);
      this.processedOutGain.gain.setTargetAtTime(0, now, 0.015);
      return;
    }

    this.bypassDryGain.gain.setTargetAtTime(0, now, 0.015);
    this.processedOutGain.gain.setTargetAtTime(
      m.loudnessNormalizeEnabled ? dbToGain((m.loudnessTargetLufs + 18) * 0.4) : 1,
      now,
      0.02
    );

    this.highPass.frequency.setTargetAtTime(Math.max(20, Math.min(220, m.highPassHz)), now, 0.02);
    this.lowPass.frequency.setTargetAtTime(Math.max(5000, Math.min(20000, m.lowPassHz)), now, 0.02);

    const lowTotal = m.eqLowGainDb + (m.bassEnhancement / 100) * 3.0 + (m.vocalWarmth / 100) * 2.0;
    const highTotal = m.eqHighGainDb + (m.presenceBoost / 100) * 3.2;

    this.eqLow.gain.setTargetAtTime(Math.max(-12, Math.min(12, lowTotal)), now, 0.02);
    this.eqMid.gain.setTargetAtTime(Math.max(-12, Math.min(12, m.eqMidGainDb)), now, 0.02);
    this.eqHigh.gain.setTargetAtTime(Math.max(-12, Math.min(12, highTotal)), now, 0.02);

    const deCut = m.deEsserEnabled ? -(m.deEsserAmount / 100) * 5.0 : 0;
    this.deEsser.gain.setTargetAtTime(deCut, now, 0.02);

    this.saturator.curve = makeSaturationCurve(m.harmonicSaturation);

    this.compressor.threshold.setTargetAtTime(
      m.compressorEnabled ? Math.max(-40, Math.min(0, m.compressorThresholdDb)) : 0,
      now,
      0.02
    );
    this.compressor.ratio.setTargetAtTime(
      m.compressorEnabled ? Math.max(1, Math.min(12, m.compressorRatio)) : 1,
      now,
      0.02
    );

    if (this.reverbNode && Math.abs((m.reverbDecaySec || 0.9) - this.lastReverbDecaySec) > 0.04) {
      this.lastReverbDecaySec = m.reverbDecaySec || 0.9;
      this.reverbNode.buffer = this.buildImpulseResponse(this.ctx, this.lastReverbDecaySec);
    }

    const wet = m.reverbEnabled ? Math.max(0, Math.min(0.45, m.reverbMix / 100)) : 0;
    this.dryGain.gain.setTargetAtTime(1 - wet * 0.35, now, 0.02);
    this.wetGain.gain.setTargetAtTime(wet, now, 0.02);

    this.limiter.threshold.setTargetAtTime(
      m.limiterEnabled ? Math.max(-3, Math.min(-0.1, m.limiterCeilingDb)) : 0,
      now,
      0.02
    );
  }

  private async loadBuffer(url: string): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;
    const ctx = this.ensureContext();
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load audio stream (${res.status}).`);
    const arr = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arr.slice(0));
    this.bufferCache.set(url, decoded);
    return decoded;
  }

  public stop(): void {
    this.playbackToken++;
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
    this.isPlayingState = false;
  }

  public async playSingleUrl(
    audioUrl: string,
    mastering: MasteringSettings,
    onEnded?: () => void
  ): Promise<void> {
    this.stop();
    const token = ++this.playbackToken;
    const ctx = this.ensureContext();
    this.applyMastering(mastering);
    const buffer = await this.loadBuffer(audioUrl);
    if (token !== this.playbackToken) return;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = mastering.bypassAll ? 1 : Math.max(0.7, Math.min(1.4, mastering.speedAdjust || 1));
    if (!mastering.bypassAll && mastering.pitchShiftSemitones) {
      source.detune.value = Math.max(-600, Math.min(600, mastering.pitchShiftSemitones * 100));
    }
    source.connect(this.narrationInput!);

    this.activeSources = [source];
    this.isPlayingState = true;
    this.startCtxTime = ctx.currentTime;
    this.startOffsetSec = 0;
    this.playbackTotalSec = buffer.duration / source.playbackRate.value;

    source.onended = () => {
      if (token === this.playbackToken && this.activeSources.includes(source)) {
        this.isPlayingState = false;
        this.activeSources = [];
        onEnded?.();
      }
    };
    source.start(0);
  }

  public async playTimeline(
    clips: TimelineClip[],
    tracks: TrackState[],
    mastering: MasteringSettings,
    fromSec: number,
    onEnded?: () => void
  ): Promise<number> {
    this.stop();
    const token = ++this.playbackToken;
    const ctx = this.ensureContext();
    this.applyMastering(mastering);

    const playable = clips.filter((c) => !c.isSilence && c.audioUrl);
    if (playable.length === 0) return 0;

    const anySolo = tracks.some((t) => t.solo);
    const trackMap = new Map(tracks.map((t) => [t.id, t]));

    const isTrackAudible = (trackId: TrackState['id']) => {
      const tr = trackMap.get(trackId);
      if (!tr) return true;
      if (anySolo) return tr.solo;
      return !tr.muted;
    };

    const buffers = await Promise.all(
      playable.map(async (c) => ({ clip: c, buffer: await this.loadBuffer(c.audioUrl) }))
    );
    if (token !== this.playbackToken) return 0;

    const now = ctx.currentTime + 0.04;
    let maxEnd = fromSec;

    // Schedule auto-ducking on music track wherever narration clips overlap
    const musicTrack = trackMap.get('music');
    const baseMusicGain = musicTrack ? dbToGain(musicTrack.volumeDb) : 0.2;
    if (this.musicInput) {
      this.musicInput.gain.cancelScheduledValues(now);
      this.musicInput.gain.setValueAtTime(baseMusicGain, now);
    }

    const narrationWindows: Array<{ start: number; end: number }> = [];

    for (const { clip, buffer } of buffers) {
      if (!isTrackAudible(clip.trackId)) continue;
      const effDur = Math.max(0.05, clip.durationSec - clip.trimStartSec - clip.trimEndSec);
      const clipEnd = clip.startSec + effDur;
      if (clipEnd <= fromSec) continue;

      if (clip.trackId === 'narration') {
        narrationWindows.push({ start: clip.startSec, end: clipEnd });
      }

      const whenOffset = Math.max(0, clip.startSec - fromSec);
      const offsetIntoClip = Math.max(0, fromSec - clip.startSec);
      const bufferOffset = clip.trimStartSec + offsetIntoClip;
      const playDuration = Math.max(0.05, effDur - offsetIntoClip);

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      if (clip.trackId === 'narration' && !mastering.bypassAll) {
        src.playbackRate.value = Math.max(0.7, Math.min(1.4, mastering.speedAdjust || 1));
        if (mastering.pitchShiftSemitones) {
          src.detune.value = Math.max(-600, Math.min(600, mastering.pitchShiftSemitones * 100));
        }
      }

      const clipGain = ctx.createGain();
      const tr = trackMap.get(clip.trackId);
      const targetLinear = dbToGain(clip.gainDb + (clip.trackId === 'narration' ? (tr?.volumeDb ?? 0) : 0));

      const startAt = now + whenOffset;
      const endAt = startAt + playDuration;
      clipGain.gain.setValueAtTime(clip.fadeInSec > 0.01 && offsetIntoClip === 0 ? 0.0001 : targetLinear, startAt);
      if (clip.fadeInSec > 0.01 && offsetIntoClip === 0) {
        clipGain.gain.linearRampToValueAtTime(targetLinear, startAt + Math.min(clip.fadeInSec, playDuration / 2));
      }
      if (clip.fadeOutSec > 0.01) {
        const fadeStart = Math.max(startAt, endAt - Math.min(clip.fadeOutSec, playDuration / 2));
        clipGain.gain.setValueAtTime(targetLinear, fadeStart);
        clipGain.gain.linearRampToValueAtTime(0.0001, endAt);
      }

      src.connect(clipGain);
      if (clip.trackId === 'narration') {
        clipGain.connect(this.narrationInput!);
      } else if (clip.trackId === 'music') {
        clipGain.connect(this.musicInput!);
      } else {
        clipGain.connect(this.sfxInput!);
      }

      src.start(startAt, bufferOffset, playDuration);
      this.activeSources.push(src);
      if (clipEnd > maxEnd) maxEnd = clipEnd;
    }

    // Apply smooth auto-ducking envelopes on music track during narration speech
    if (mastering.autoDuckingEnabled && !mastering.bypassAll && this.musicInput) {
      const duckedGain = baseMusicGain * dbToGain(mastering.autoDuckingDb);
      for (const win of narrationWindows) {
        const duckStart = now + Math.max(0, win.start - fromSec);
        const duckEnd = now + Math.max(0, win.end - fromSec);
        this.musicInput.gain.setTargetAtTime(duckedGain, duckStart, 0.06);
        this.musicInput.gain.setTargetAtTime(baseMusicGain, duckEnd, 0.18);
      }
    }

    this.isPlayingState = this.activeSources.length > 0;
    this.startCtxTime = now;
    this.startOffsetSec = fromSec;
    this.playbackTotalSec = maxEnd;

    const remainingMs = Math.max(100, (maxEnd - fromSec) * 1000 + 80);
    window.setTimeout(() => {
      if (token === this.playbackToken && this.isPlayingState && this.getCurrentTime() >= maxEnd - 0.05) {
        this.stop();
        onEnded?.();
      }
    }, remainingMs);

    return maxEnd;
  }

  public isPlaying(): boolean {
    return this.isPlayingState;
  }

  public getCurrentTime(): number {
    if (!this.ctx || !this.isPlayingState) return this.startOffsetSec;
    const elapsed = Math.max(0, this.ctx.currentTime - this.startCtxTime);
    return Math.min(this.playbackTotalSec, this.startOffsetSec + elapsed);
  }

  public getLiveMeter(): { peakDb: number; rmsDb: number } {
    if (!this.analyser || !this.isPlayingState) {
      return { peakDb: -60, rmsDb: -60 };
    }
    this.analyser.getFloatTimeDomainData(this.meterBuffer);
    let maxAbs = 0;
    let sumSq = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const v = Math.abs(this.meterBuffer[i]);
      if (v > maxAbs) maxAbs = v;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this.meterBuffer.length);
    const peakDb = maxAbs > 1e-4 ? Math.max(-60, 20 * Math.log10(maxAbs)) : -60;
    const rmsDb = rms > 1e-4 ? Math.max(-60, 20 * Math.log10(rms)) : -60;
    return { peakDb, rmsDb };
  }
}

export const studioAudio = new StudioAudioEngine();
