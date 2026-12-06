import { noteLabel, targetFrequency } from "./phrases.mjs";
import { pitchClasses } from "./melody.mjs";

export const scaleShapes = {
  major: { title: "自然大调", steps: [0, 2, 4, 5, 7, 9, 11, 12] },
  minor: { title: "自然小调", steps: [0, 2, 3, 5, 7, 8, 10, 12] },
  pentatonic: { title: "大调五声", steps: [0, 2, 4, 7, 9, 12] },
  chromatic: { title: "半音音阶", steps: Array.from({ length: 13 }, (_, i) => i) },
};

export const scaleWalks = { up: "依次上行", down: "依次下行", around: "上行后折回" };

export function scalesOf(input) {
  if (!input || !Object.hasOwn(scaleShapes, input.shape) || !Object.hasOwn(scaleWalks, input.walk) ||
    !Number.isInteger(input.tonic) || input.tonic < 0 || input.tonic > 11 ||
    !Number.isInteger(input.octave) || input.octave < 3 || input.octave > 4 ||
    !Number.isFinite(input.a4) || input.a4 < 390 || input.a4 > 490) {
    throw new Error("选择可用的主音、音阶或基准。");
  }
  const steps = scaleShapes[input.shape].steps;
  const root = 12 * (input.octave + 1) + input.tonic;
  const natural = steps.map((value, index) => {
    const midi = root + value;
    const from = index ? steps[index - 1] : 0;
    return { midi, name: noteLabel(midi), semitones: value, increment: value - from, degree: index + 1,
      hz: targetFrequency(midi, input.a4), tonic: value % 12 === 0 };
  });
  const walking = input.walk === "up" ? natural : input.walk === "down" ? natural.slice().reverse() :
    [...natural, ...natural.slice(0, -1).reverse()];
  const percussion = walking.map((row, index) => ({
    ...row, sequence: index + 1,
    movement: index ? row.midi - walking[index - 1].midi : 0,
  }));
  return { name: pitchClasses[input.tonic] + input.octave + " " + scaleShapes[input.shape].title,
    root, natural, walking: percussion, settings: { ...input } };
}

export function degreesWithRoom(model, lower, upper) {
  if (!Number.isInteger(lower) || !Number.isInteger(upper) || lower > upper) {
    throw new Error("起音需不高于终音。");
  }
  return model.natural.map(row => ({ ...row, inside: row.midi >= lower && row.midi <= upper }));
}

export function scaleRange(model, from, to) {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > model.walking.length) {
    throw new Error("选取音阶中一个连续的步数区间。");
  }
  return model.walking.slice(from - 1, to);
}
