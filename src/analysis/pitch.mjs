import { beatAt } from "../score/phrases.mjs";

export const centsBetween = (hz, target) => 1200 * Math.log2(hz / target);

export function median(values) {
  const sorted = values.slice().sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Compare equally sized windows at each period. The cumulative mean makes
// short lags comparable to long lags and favors the first clear minimum.
export function estimatePitch(samples, sampleRate, { minHz = 100, maxHz = 750 } = {}) {
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.ceil(sampleRate / minHz);
  const span = samples.length - maxLag;
  if (span < maxLag || minLag >= maxLag) return null;

  let energy = 0;
  for (const value of samples) energy += value * value;
  if (Math.sqrt(energy / samples.length) < 0.019) return null;

  const normalized = new Float64Array(maxLag + 1);
  normalized[0] = 1;
  let sum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let difference = 0;
    for (let frame = 0; frame < span; frame++) {
      const delta = samples[frame] - samples[frame + lag];
      difference += delta * delta;
    }
    sum += difference;
    normalized[lag] = sum > 0 ? difference * lag / sum : 1;
  }

  for (let lag = minLag; lag < maxLag; lag++) {
    const middle = normalized[lag];
    if (middle < 0.17 && middle <= normalized[lag - 1] && middle < normalized[lag + 1]) {
      const before = normalized[lag - 1];
      const after = normalized[lag + 1];
      const offset = 0.5 * (before - after) / (before + after - 2 * middle);
      const hz = sampleRate / (lag + offset);
      if (minHz <= hz && hz <= maxHz) return { hz, confidence: 1 - middle };
    }
  }
  return null;
}

export function pitchTrack({ pcm, sampleRate }, band) {
  const window = Math.round(0.048 * sampleRate);
  const hop = Math.round(0.020 * sampleRate);
  const track = [];
  for (let left = 0; left + window <= pcm.length; left += hop) {
    const time = (left + window / 2) / sampleRate;
    const estimate = estimatePitch(pcm.subarray(left, left + window), sampleRate, band);
    track.push({ time, hz: estimate?.hz ?? null, confidence: estimate?.confidence ?? 0 });
  }
  return track;
}

export function calibrate(signal) {
  const frames = pitchTrack(signal, { minHz: 390, maxHz: 490 })
    .filter(frame => frame.hz !== null);
  if (frames.length < 12) return null;
  const hz = median(frames.map(frame => frame.hz));
  return { hz, frames: frames.length };
}

export function gradeTake(signal, score) {
  const beats = score.map(beat => ({ ...beat, frames: 0, voiced: 0, deviations: [] }));
  const track = pitchTrack(signal).map(frame => {
    const beat = beatAt(score, frame.time);
    const cents = frame.hz !== null && beat?.targetHz != null
      ? centsBetween(frame.hz, beat.targetHz)
      : null;
    if (beat) {
      const graded = beats[beat.index];
      graded.frames++;
      if (frame.hz !== null) graded.voiced++;
      if (cents !== null) graded.deviations.push(cents);
    }
    return { ...frame, beat: beat?.index ?? null, cents };
  });
  return {
    track,
    beats: beats.map(({ frames, voiced, deviations, ...beat }) => ({
      ...beat,
      frameCount: frames,
      voicedFrames: voiced,
      coverage: frames ? voiced / frames : 0,
      cents: deviations.length ? median(deviations) : null,
      status: beat.targetHz === null ? "rest" : deviations.length ? "voiced" : "missing"
    }))
  };
}
