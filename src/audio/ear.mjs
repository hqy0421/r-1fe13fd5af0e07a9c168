import { targetFrequency } from "../score/phrases.mjs";

export const earTimbres = { soft: "柔和", keys: "琴键", reed: "簧音" };
const rate = 16000;

const partials = {
  soft: [[1, 1], [2, .10], [3, .035]],
  keys: [[1, .82], [2, .32], [3, .13], [4, .055]],
  reed: [[1, .80], [2, .07], [3, .31], [5, .11]],
};

function amount(time, duration, rise, fall) {
  return Math.min(1, time / rise, (duration - time) / fall);
}

function keyTone(pcm, { midi, from, seconds, reference, timbre, gain }) {
  const first = Math.round(from * rate);
  const last = Math.min(pcm.length, first + Math.round(seconds * rate));
  const f = targetFrequency(midi, reference);
  const waves = partials[timbre].filter(([harmonic]) => f * harmonic < rate / 2);
  const normalizer = waves.reduce((sum, [, amplitude]) => sum + amplitude, 0);
  for (let i = first; i < last; i++) {
    const t = (i - first) / rate;
    const stage = amount(t, seconds, .02, .054);
    const round = waves.reduce((value, [harmonic, amplitude]) => {
      const decay = timbre === "keys" ? Math.exp(-(harmonic - 1) * t) : 1;
      return value + amplitude * decay * Math.sin(2 * Math.PI * harmonic * f * t);
    }, 0);
    pcm[i] += round * stage * gain / normalizer;
  }
}

export function earSignal(item, reference, timbre, length = .52) {
  if (!Object.hasOwn(earTimbres, timbre) || !Number.isFinite(length) || length < .2 || length > 2 ||
    !Number.isFinite(reference) || reference < 390 || reference > 490 ||
    !Number.isInteger(item.from) || !Number.isInteger(item.to) || Math.min(item.from, item.to) < 32 || Math.max(item.from, item.to) > 88) {
    throw new Error("无效的练耳音色、调音或时长。");
  }
  const chord = item.motion === "chord";
  const first = .09;
  const second = chord ? first : first + length + .16;
  const duration = second + length + .1;
  const pcm = new Float32Array(Math.ceil(rate * duration));
  const gain = chord ? .16 : .28;
  keyTone(pcm, { midi: item.from, from: first, seconds: length, reference, timbre, gain });
  keyTone(pcm, { midi: item.to, from: second, seconds: length, reference, timbre, gain });
  return { pcm, sampleRate: rate, starts: [first, second], duration: pcm.length / rate };
}

export function keysSignal(keys, reference, timbre, bpm) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 25 || keys.some(item => item !== null && !Number.isInteger(item)) ||
    !Object.hasOwn(earTimbres, timbre) || !Number.isFinite(reference) || reference < 390 || reference > 490 ||
    !Number.isInteger(bpm) || bpm < 40 || bpm > 200 || keys.some(item => item !== null && (item < 44 || item > 86))) {
    throw new Error("旋律试听需要 1–25 个可用音、休止和 40–200 BPM。");
  }
  const beat = 60 / bpm;
  const heads = keys.map((_, index) => .06 + index * beat);
  const pcm = new Float32Array(Math.ceil((.08 + keys.length * beat) * rate));
  for (const [index, midi] of keys.entries()) {
    if (midi === null) continue;
    keyTone(pcm, { midi, from: heads[index], seconds: beat * .89, reference, timbre, gain: .26 });
  }
  return { pcm, heads, sampleRate: rate, duration: pcm.length / rate, beat };
}
