export function clipRange(signal, start, end) {
  if (!(signal?.pcm instanceof Float32Array) || !Number.isInteger(signal.sampleRate) || signal.sampleRate < 1000 ||
      !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
    throw new Error("信号或所选时间范围无效。");
  }
  const from = Math.min(signal.pcm.length, Math.floor(start * signal.sampleRate));
  const to = Math.min(signal.pcm.length, Math.ceil(end * signal.sampleRate));
  if (to <= from) throw new Error("这个范围没有可分析的采样。");
  return { from, to, start: from / signal.sampleRate, end: to / signal.sampleRate };
}

export function levelDb(value) {
  return value > 0 ? 20 * Math.log10(value) : null;
}

function measured(data, from, to) {
  let peak = 0;
  let sum = 0;
  let squares = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  let crossing = 0;
  let immediate;
  for (let index = from; index < to; index++) {
    const value = data[index];
    sum += value;
    squares += value * value;
    peak = Math.max(peak, Math.abs(value));
    highest = Math.max(highest, value);
    lowest = Math.min(lowest, value);
    if (immediate !== undefined && (value >= 0) !== (immediate >= 0)) crossing++;
    immediate = value;
  }
  const count = to - from;
  const rms = Math.sqrt(squares / count);
  return { min: lowest, max: highest, peak, rms, mean: sum / count, count, crossing,
    dbPeak: levelDb(peak), dbRms: levelDb(rms), crest: peak && rms ? ratio(peak, rms) : null };
}

function ratio(first, second) {
  return 20 * Math.log10(first / second);
}

export function readLevels(signal, start, end, resolution = 160) {
  const range = clipRange(signal, start, end);
  if (!Number.isInteger(resolution) || resolution < 8 || resolution > 600) throw new Error("波形分辨率需要 8 至 600 格。");
  const count = range.to - range.from;
  const hop = Math.ceil(count / resolution);
  const buckets = [];
  for (let first = range.from; first < range.to; first += hop) {
    const stop = Math.min(first + hop, range.to);
    buckets.push({ from: first / signal.sampleRate, to: stop / signal.sampleRate, ...measured(signal.pcm, first, stop) });
  }
  return { ...range, rate: signal.sampleRate, levels: measured(signal.pcm, range.from, range.to), buckets };
}

export function compareLevels(left, right) {
  if (!left || !right) return [];
  const compare = name => left.levels[name] === null || right.levels[name] === null
    ? null : right.levels[name] - left.levels[name];
  return [
    { title: "峰值变化 dB", value: compare("dbPeak") },
    { title: "有效电平变化 dB", value: compare("dbRms") },
    { title: "峰均差变化 dB", value: compare("crest") },
  ];
}
