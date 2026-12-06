function average(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function registerTap(taps, moment) {
  if (!Number.isFinite(moment) || moment < 0 || !Array.isArray(taps) || taps.length >= 80) return taps;
  const last = taps.at(-1);
  if (last !== undefined && moment - last < 85) return taps;
  if (last !== undefined && moment - last > 6000) return [moment];
  return [...taps, moment];
}

export function characterizeTaps(taps) {
  if (taps.length < 3) return null;
  const spans = taps.slice(1).map((next, index) => next - taps[index]);
  const center = median(spans);
  const averageMs = average(spans);
  const abs = spans.map(duration => Math.abs(duration - center));
  const jitter = Math.sqrt(average(spans.map(duration => (duration - averageMs) ** 2)));
  return {
    bpm: 60000 / center, jitter, middleDeviation: median(abs), start: taps[0], count: taps.length,
    totalMs: taps.at(-1) - taps[0],
    spacing: spans.map((item, index) => ({
      tap: index + 2, ms: item, deviation: item - center, at: taps[index + 1] - taps[0],
    })),
  };
}
