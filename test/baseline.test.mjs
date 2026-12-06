import test from "node:test";
import assert from "node:assert/strict";
import { beatAt, makeScore, phrases } from "../src/score/phrases.mjs";
import { backgroundSignal, backgrounds, sampleRate, scoreSignal, takeSignal } from "../src/signals/samples.mjs";
import { calibrate, estimatePitch, gradeTake, pitchTrack } from "../src/analysis/pitch.mjs";
import { compareBeats, reviewCsv, summarize } from "../src/review/results.mjs";
import { sampleRange } from "../src/audio/transport.mjs";
import { captureReview, readJournal, recordsKey, saveReview } from "../src/session/practice.mjs";

const [willow, tide] = phrases;
const [first, second] = willow.takes;

function close(actual, expected, within) {
  assert.ok(Math.abs(actual - expected) < within, actual + " outside " + expected + " ± " + within);
}

test("half-open beats preserve rest and each phrase's meter", () => {
  const score = makeScore(willow, 440);
  assert.equal(beatAt(score, score[1].start).index, 1);
  assert.equal(beatAt(score, score.at(-1).end), null);
  assert.equal(score[3].targetHz, null);
  assert.equal(score[4].bar, 2);
  assert.equal(makeScore(tide, 440)[3].number, 1);
  close(score[0].targetHz, 261.6256, 0.001);
});

test("period estimation works on PCM with harmonics and rejects silence", () => {
  const pcm = Float32Array.from({ length: 768 }, (_, index) => {
    const phase = 2 * Math.PI * 293.7 * index / sampleRate;
    return 0.30 * Math.sin(phase) + 0.08 * Math.sin(2 * phase);
  });
  close(estimatePitch(pcm, sampleRate).hz, 293.7, 0.6);
  assert.equal(estimatePitch(new Float32Array(768), sampleRate), null);
});

test("different background recordings are measured and noise-only calibration is rejected", () => {
  for (const background of backgrounds.slice(0, 2)) {
    const result = calibrate(backgroundSignal(background));
    close(result.hz, background.hz, 0.6);
    assert.ok(result.frames >= 12);
  }
  assert.equal(calibrate(backgroundSignal(backgrounds[2])), null);
});

test("take feedback derives signed cents from PCM and recalibration changes their reference only", () => {
  const signal = takeSignal(willow, first);
  const initial = gradeTake(signal, makeScore(willow, 440));
  const corrected = gradeTake(signal, makeScore(willow, 442));
  close(corrected.beats[1].cents, -27, 4);
  close(corrected.beats[4].cents, 36, 4);
  close(initial.beats[1].cents - corrected.beats[1].cents, 7.85, 0.06);
  assert.ok(corrected.track.some(frame => frame.beat === 1 && frame.hz !== null));
  assert.equal(corrected.beats[3].status, "rest");
  assert.equal(corrected.beats[3].cents, null);
});

test("an omitted target beat is distinct from a rest and counts in the denominator", () => {
  const { beats } = gradeTake(takeSignal(tide, tide.takes[0]), makeScore(tide, 438));
  assert.equal(beats[2].status, "missing");
  assert.equal(beats[2].coverage, 0);
  assert.equal(beats[4].status, "rest");
  assert.deepEqual(summarize(beats), { measured: 4, expected: 5, within: 2 });
});

test("two takes can differ on the same beat while rests remain unpaired", () => {
  const score = makeScore(willow, 442);
  const primary = gradeTake(takeSignal(willow, first), score).beats;
  const alternate = gradeTake(takeSignal(willow, second), score).beats;
  const compared = compareBeats(primary, alternate);
  close(compared[1].difference, -20, 4);
  assert.equal(compared[3].difference, null);
});

test("guide contains calibrated target PCM and a metronome click on a rest", () => {
  const score = makeScore(willow, 442);
  const withClicks = scoreSignal(score, true);
  const withoutClicks = scoreSignal(score, false);
  const frame = pitchTrack(withoutClicks).find(frame => frame.time > 0.20);
  close(frame.hz, score[0].targetHz, 0.6);
  const start = Math.round(score[3].start * sampleRate);
  assert.ok(withClicks.pcm.slice(start, start + 640).some(value => Math.abs(value) > 0.15));
  assert.ok(withoutClicks.pcm.slice(start, start + 640).every(value => value === 0));
  assert.deepEqual(sampleRange(withClicks, score[1].start, score[1].end), { offset: 0.6, duration: 0.6 });
  assert.equal(sampleRange(withClicks, -1, 10).duration, withClicks.pcm.length / sampleRate);
});

test("the journal reopens the captured reference, measurements and focus for export", () => {
  const map = new Map();
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  const reference = { hz: 442, backgroundId: "room", frames: 57 };
  const beats = gradeTake(takeSignal(willow, first), makeScore(willow, reference.hz)).beats;
  const record = captureReview({ phrase: willow, take: first, reference, focusBeat: 1, beats }, "one", 1);
  saveReview(storage, record);
  reference.hz = 440;
  beats[1].cents = 0;
  const [saved] = readJournal(storage);
  assert.equal(saved.reference.hz, 442);
  assert.equal(saved.focusBeat, 1);
  assert.ok(saved.beats[1].cents < -20);
  const rows = reviewCsv(saved).trimEnd().split("\r\n");
  assert.equal(rows.length, 9);
  assert.match(rows[2], /^willow,willow-first,442\.000,2,1,2,0\.6000,1\.2000,.*,-\d+\.\d,voiced,yes$/);
  assert.match(rows[4], /,,0\.000,,rest,$/);
  map.set(recordsKey, "invalid");
  assert.throws(() => saveReview(storage, saved));
  assert.equal(map.get(recordsKey), "invalid");
});
