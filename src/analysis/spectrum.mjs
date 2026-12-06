import { clipRange, levelDb } from "./levels.mjs";

const bands = [[0, 100], [100, 250], [250, 500], [500, 1000], [1000, 2000], [2000, 4000], [4000, Infinity]];

function reverse(real) {
  const size = real.length;
  let shifted = 0;
  for (let i = 1; i < size; i++) {
    let bit = size >> 1;
    while (shifted & bit) {
      shifted ^= bit;
      bit >>= 1;
    }
    shifted ^= bit;
    if (shifted > i) [real[i], real[shifted]] = [real[shifted], real[i]];
  }
}

function transform(real, imaginary) {
  reverse(real);
  for (let part = 2; part <= real.length; part <<= 1) {
    const half = part / 2;
    for (let start = 0; start < real.length; start += part) {
      for (let index = 0; index < half; index++) {
        const a = start + index;
        const b = a + half;
        const theta = -2 * Math.PI * index / part;
        const co = Math.cos(theta);
        const si = Math.sin(theta);
        const x = real[b] * co - imaginary[b] * si;
        const y = real[b] * si + imaginary[b] * co;
        real[b] = real[a] - x;
        imaginary[b] = imaginary[a] - y;
        real[a] += x;
        imaginary[a] += y;
      }
    }
  }
}

function segment(src, start, length) {
  const real = new Float64Array(length);
  const imaginary = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const taper = .5 * (1 - Math.cos(2 * Math.PI * i / (length - 1)));
    real[i] = src[start + i] * taper;
  }
  transform(real, imaginary);
  return { real, imaginary };
}

export function spectrumOf(signal, start, end) {
  const range = clipRange(signal, start, end);
  const count = range.to - range.from;
  if (count < 64) throw new Error("频谱至少需要 64 个采样。");
  const length = Math.min(2048, 2 ** Math.floor(Math.log2(count)));
  const width = length / 2 + 1;
  const strengths = new Float64Array(width);
  const hop = Math.max(length / 2, Math.ceil((count - length) / 44));
  const bases = [];
  for (let offset = range.from; offset + length <= range.to; offset += hop) bases.push(offset);
  if (bases.at(-1) !== range.to - length) bases.push(range.to - length);
  for (const offset of bases) {
    const { real, imaginary } = segment(signal.pcm, offset, length);
    for (let index = 0; index < width; index++) {
      const weight = index === 0 || index === width - 1 ? 1 : 2;
      strengths[index] += weight * (real[index] ** 2 + imaginary[index] ** 2) / (length * length);
    }
  }
  const raw = [...strengths].map(value => value / bases.length);
  const total = raw.reduce((sum, value) => sum + value, 0);
  const hzPer = signal.sampleRate / length;
  const output = bands.filter(([lo]) => lo < signal.sampleRate / 2).map(([lo, high]) => {
    const upper = Math.min(signal.sampleRate / 2, high);
    const lastBin = Math.min(width, upper === signal.sampleRate / 2 ? width : Math.ceil(high / hzPer));
    const firstBin = Math.ceil(lo / hzPer);
    const energy = raw.slice(firstBin, lastBin).reduce((sum, value) => sum + value, 0);
    return { lo, hi: upper, power: energy, share: total ? energy / total : 0 };
  });
  const bins = raw.map((value, index) => ({ hz: index * hzPer, db: levelDb(Math.sqrt(value)), power: value }));
  return { start: range.start, end: range.end, hzPer, windows: bases.length, bands: output, bins };
}
