import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPronunciationDictionary,
  compileTtsStyleDirective,
  computeScriptMetrics,
  detectRomanizedTelugu,
  evaluateQualityInspection,
  formatNleExportFilename,
  generateSubtitlesFromTimeline,
  parseInlineDirectives,
  parseSrtContent,
  segmentScriptIntoScenes,
  syncSegmentTextUpdate,
} from './scriptEngine';
import { createSeedProject } from '../data/presets';

test('parseInlineDirectives strips internal tags so narrator never speaks them', () => {
  const input =
    '[emotion:suspense] [speed:slow] The corridor went silent. [pause:1500ms] [whisper] Nobody answered. [intensity:85]';
  const parsed = parseInlineDirectives(input);
  assert.equal(parsed.cleanText, 'The corridor went silent. Nobody answered.');
  assert.equal(parsed.detectedEmotion, 'suspenseful');
  assert.equal(parsed.detectedSpeed, 'slow');
  assert.equal(parsed.totalInlinePauseMs, 1500);
  assert.equal(parsed.hasWhisper, true);
  assert.equal(parsed.detectedIntensity, 85);
  assert.equal(parsed.directives.length, 5);
});

test('applyPronunciationDictionary replaces whole terms without mutating substrings', () => {
  const text = 'The CIA briefed ISRO near Pokhran while special specialists watched.';
  const out = applyPronunciationDictionary(text, [
    { id: '1', term: 'CIA', replacement: 'C.I.A.', language: 'English' },
    { id: '2', term: 'ISRO', replacement: 'Is-ro', language: 'Indian English' },
    { id: '3', term: 'Pokhran', replacement: 'పోఖ్రాన్', language: 'Telugu' },
  ]);
  assert.equal(
    out,
    'The C.I.A. briefed Is-ro near పోఖ్రాన్ while special specialists watched.'
  );
});

test('segmentScriptIntoScenes preserves sentence boundaries and detects headings', () => {
  const script = `# Scene 1: Intro
Sentence one is short. Sentence two is also short. Sentence three pushes the limit so it splits cleanly into a new segment without breaking words.

# Scene 2: Reveal
[speaker:Witness] [emotion:fearful] I saw the lights vanish at midnight.`;

  const { scenes, segments } = segmentScriptIntoScenes(script, 14, []);
  assert.equal(scenes.length, 2);
  assert.equal(scenes[0].title, 'Scene 1: Intro');
  assert.equal(scenes[1].title, 'Scene 2: Reveal');
  assert.ok(segments.length >= 3);
  assert.equal(segments[segments.length - 1].speaker, 'Witness');
  assert.equal(segments[segments.length - 1].direction.primaryEmotion, 'fearful');
});

test('computeScriptMetrics includes explicit pauses in estimated duration', () => {
  const metrics = computeScriptMetrics(
    '[emotion:serious] One two three four five six. [pause:2000ms]',
    120
  );
  assert.equal(metrics.words, 6);
  assert.equal(metrics.explicitPauseSec, 2);
  assert.equal(metrics.estimatedDurationSec, 5);
});

test('compileTtsStyleDirective includes intra-sentence arc and voice persona', () => {
  const project = createSeedProject();
  project.voiceProfile.arc.enabled = true;
  const style = compileTtsStyleDirective(
    project.voiceProfile,
    project.segments[0],
    'Prestige espionage documentary'
  );
  assert.match(style, /Intra-sentence emotional arc/i);
  assert.match(style, /suspenseful/i);
  assert.match(style, /Prestige espionage documentary/);
});

test('generateSubtitlesFromTimeline emits valid SRT and VTT timestamps', () => {
  const project = createSeedProject();
  const clips = [
    {
      id: 'c1',
      trackId: 'narration' as const,
      segmentId: project.segments[0].id,
      name: 'Seg 1',
      audioUrl: '/api/audio/a1',
      startSec: 0,
      durationSec: 4.5,
      trimStartSec: 0,
      trimEndSec: 0,
      fadeInSec: 0.05,
      fadeOutSec: 0.05,
      crossfadeSec: 0,
      gainDb: 0,
      peaks: [0.5],
    },
  ];
  const srt = generateSubtitlesFromTimeline(clips, project.segments, 'srt');
  assert.match(srt, /^1\n00:00:00,000 --> 00:00:04,500/);
  assert.ok(!srt.includes('[emotion:'));

  const vtt = generateSubtitlesFromTimeline(clips, project.segments, 'vtt');
  assert.match(vtt, /^WEBVTT\n\n00:00:00\.000 --> 00:00:04\.500/);
});

test('parseSrtContent extracts clean script lines', () => {
  const srt = `1\n00:00:00,000 --> 00:00:03,000\nHello world.\n\n2\n00:00:03,200 --> 00:00:06,000\n<i>The signal vanished.</i>`;
  assert.equal(parseSrtContent(srt), 'Hello world.\n\nThe signal vanished.');
});

test('formatNleExportFilename builds DaVinci, Premiere, Blender, and Unreal names', () => {
  assert.equal(
    formatNleExportFilename('Silent Corridor', 'davinci', 'Scene 1', 'wav', true),
    'VO_Silent_Corridor_Scene_1_MASTER_24bit.wav'
  );
  assert.equal(
    formatNleExportFilename('Silent Corridor', 'unreal', 'Scene 1', 'wav', false),
    'A_VO_Silent_Corridor_Scene_1_RAW.wav'
  );
  assert.equal(
    formatNleExportFilename('Silent Corridor', 'blender', 'Full', 'flac', true),
    'seq_audio_silent_corridor_full_master.flac'
  );
});

test('evaluateQualityInspection flags missing words and digital clipping', () => {
  const report = evaluateQualityInspection(
    'At midnight the listening station went completely dark forever.',
    'At midnight the station went dark.',
    3.5,
    130,
    -0.1,
    -18
  );
  assert.ok(report.wordMatchPercent < 80);
  assert.ok(report.issues.some((i) => i.type === 'missing_word'));
  assert.ok(report.issues.some((i) => i.type === 'clipping'));
  assert.equal(report.approved, false);
});

test('syncSegmentTextUpdate automatically keeps pronunciationText synced unless customPronunciation is set', () => {
  const project = createSeedProject();
  const baseSeg = { ...project.segments[0], customPronunciation: false };
  const updated = syncSegmentTextUpdate(
    baseSeg,
    '[emotion:dramatic] The CIA tracked the ISRO launch.',
    project.pronunciationDictionary
  );
  assert.equal(updated.pronunciationText, 'The C.I.A. tracked the Is-ro launch.');

  const customized = {
    ...updated,
    pronunciationText: 'Custom manual pronunciation line.',
    customPronunciation: true,
  };
  const afterEdit = syncSegmentTextUpdate(
    customized,
    'Completely different original text.',
    project.pronunciationDictionary
  );
  assert.equal(afterEdit.pronunciationText, 'Custom manual pronunciation line.');
});

test('detectRomanizedTelugu identifies Romanized Telugu sentences without false positives on English', () => {
  assert.equal(
    detectRomanizedTelugu('Ee secret mission jarigina roju mana desha charitra maripoindi.'),
    true
  );
  assert.equal(
    detectRomanizedTelugu('The satellite passed silently over the desert at midnight.'),
    false
  );
});
