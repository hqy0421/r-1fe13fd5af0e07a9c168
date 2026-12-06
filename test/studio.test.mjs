import assert from "node:assert/strict";
import { test } from "node:test";
import { readLevels } from "../src/analysis/levels.mjs";
import { spectrumOf } from "../src/analysis/spectrum.mjs";
import { earSignal, keysSignal } from "../src/audio/ear.mjs";
import { beatMap, pulseAt, pulseSignal } from "../src/audio/pulse.mjs";
import { melodyWave } from "../src/audio/wavefile.mjs";
import { agendaWeek } from "../src/review/plansheet.mjs";
import { courseDirections, newCourse, recordAnswer, summarizeCourse } from "../src/score/intervals.mjs";
import { melodyRows, parseMelody, practiceCard, transpose } from "../src/score/melody.mjs";
import { scaleRange, scalesOf } from "../src/score/scales.mjs";
import { addExercise, agendaShelf, beginAgenda, changeExercise, exportAgenda, importAgenda } from "../src/session/agenda.mjs";
import { practiceClock } from "../src/session/clock.mjs";
import { earLog, usualMistakes } from "../src/session/earlog.mjs";
import { characterizeTaps, registerTap } from "../src/session/taps.mjs";

const fake = () => {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
};

test("ear practice offers balanced cases and keeps saved answers with the audible task", () => {
  const course = newCourse({ set: "start", direction: "up", total: 7, reference: 440 }, () => .43);
  assert.equal(new Set(course.items.slice(0, 5).map(row => row.interval)).size, 5);
  assert.equal(courseDirections[course.direction], "上行");
  const sound = earSignal(course.items[0], 440, "soft");
  assert(sound.starts[1] > sound.starts[0]);
  assert(sound.pcm.some(value => Math.abs(value) > .1));
  const answers = course.items.reduce((given, next, index) => recordAnswer(course, given, index === 0 ? (next.interval ? 0 : 2) : next.interval), []);
  assert.equal(summarizeCourse(course, answers).right, 6);
  const shelf = earLog(fake());
  const row = { id: crypto.randomUUID(), saved: "2026-12-04T03:00:00Z", timbre: "soft", course, answers };
  assert.equal(shelf.save(row).length, 1);
  assert.equal(shelf.save(row).length, 1);
  assert.equal(usualMistakes(shelf.list(), "start")[0].count, 1);
});

test("numeric level and spectrum use actual amplitudes and native sample frequencies", () => {
  const sampleRate = 16000;
  const pcm = Float32Array.from({ length: 8000 }, (_, i) => .4 * Math.sin(2 * Math.PI * 437.5 * i / sampleRate));
  const signal = { pcm, sampleRate };
  const measured = readLevels(signal, .1, .4);
  assert.equal(measured.levels.count, 4800);
  assert.ok(Math.abs(measured.levels.rms - .4 / Math.sqrt(2)) < .001);
  const spectrum = spectrumOf(signal, .1, .4);
  const dominant = spectrum.bins.reduce((a, b) => a.power > b.power ? a : b);
  assert.ok(Math.abs(dominant.hz - 437.5) <= spectrum.hzPer);
  assert.ok(spectrum.bands.find(row => row.lo === 250).share > .95);
});

test("melody cards preserve rests and export the same generated PCM as browser playback", () => {
  const notes = transpose(parseMelody("C4 C#4 - G4"), 2);
  assert.deepEqual(notes, [62, 63, null, 69]);
  const rows = melodyRows(notes, 120, 442);
  assert.equal(rows[2].hz, null);
  assert.equal(rows[3].hz, 442);
  assert.match(practiceCard("A < B", rows, 442, 120), /A &lt; B/u);
  const audio = keysSignal(notes, 442, "keys", 120);
  const wav = new DataView(melodyWave(audio));
  assert.equal(wav.getUint32(24, true), audio.sampleRate);
  assert.equal(wav.getUint32(40, true), audio.pcm.length * 2);
  assert.equal(wav.getInt16(44 + 2 * Math.round(1.12 * audio.sampleRate), true), 0);
});

test("practice plans round-trip through an independent import and preserve weekly totals", () => {
  const shelf = agendaShelf(fake());
  const root = shelf.add(beginAgenda({ title: "当天热身", teacher: "练习搭档", date: "2026-12-04" }));
  const one = shelf.edit(root, addExercise(root, { title: "练音阶", kind: "热身", minutes: 7, note: "" }));
  const done = shelf.edit(one, changeExercise(one, one.items[0].id, { stage: "练过" }));
  const imported = importAgenda(exportAgenda(done));
  assert.notEqual(imported.id, done.id);
  assert.notEqual(imported.items[0].id, done.items[0].id);
  assert.equal(imported.items[0].stage, "练过");
  assert.equal(agendaWeek(shelf.list(), "2026-12-04")[4].practiced, 7);
});

test("practice clock skips breaks without inflating practiced time and pauses across elapsed time", () => {
  let now = 0;
  const timer = practiceClock({ minutes: 1, pause: 1, repeats: 2 }, () => now);
  timer.resume();
  now = 61000;
  assert.equal(timer.at().current.type, "break");
  assert.equal(timer.advance().practiced, 60000);
  now = 64000;
  timer.halt();
  now += 400000;
  assert.equal(timer.at().practiced, 63000);
});

test("pulse renders silent slots on the same beat grid and manual taps debounce", () => {
  const output = pulseSignal({ bpm: 120, meter: 3, bars: 2, accents: [2, 0, 1], voice: "wood" });
  const silent = Math.ceil(output.entries[1].from * output.sampleRate);
  assert.ok(output.pcm.slice(silent, silent + 300).every(value => value === 0));
  assert.equal(pulseAt(output, .62).weight, 0);
  assert.equal(beatMap(output)[1].length, 3);
  const taps = [100, 600, 680, 1100, 1600].reduce(registerTap, []);
  assert.equal(taps.length, 4);
  assert.equal(characterizeTaps(taps).bpm, 120);
});

test("chromatic exercises reverse without duplicating the summit and support all 25 notes", () => {
  const scale = scalesOf({ shape: "chromatic", walk: "around", a4: 440, octave: 4, tonic: 0 });
  assert.equal(scale.walking.length, 25);
  assert.deepEqual(scaleRange(scale, 12, 14).map(note => note.midi), [71, 72, 71]);
  assert.ok(keysSignal(scale.walking.map(row => row.midi), 440, "keys", 124).pcm.length);
});
