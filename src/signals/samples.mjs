import { makeScore } from "../score/phrases.mjs";

export const sampleRate = 16000;
export const backgrounds = [
  { id: "room", label: "练习室 · A4 偏高", hz: 442 },
  { id: "hall", label: "排练厅 · A4 偏低", hz: 438 },
  { id: "quiet", label: "未响起基准音", hz: null }
];

function noiseFrom(seed) {
  let value = seed;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 2147483648 - 1;
  };
}

function fade(elapsed, duration, attack, release) {
  return Math.max(0, Math.min(1, elapsed / attack, (duration - elapsed) / release));
}

export function backgroundSignal(background) {
  const duration = 1.2;
  const pcm = new Float32Array(Math.round(duration * sampleRate));
  const noise = noiseFrom(4981);
  for (let frame = 0; frame < pcm.length; frame++) {
    const t = frame / sampleRate;
    const phase = 2 * Math.PI * (background.hz ?? 0) * t;
    pcm[frame] = 0.005 * noise() + fade(t, duration, 0.07, 0.07) *
      (0.20 * Math.sin(phase) + 0.04 * Math.sin(2 * phase));
  }
  return { pcm, sampleRate };
}

export function takeSignal(phrase, take) {
  const score = makeScore(phrase, take.recordedA4);
  const pcm = new Float32Array(Math.ceil(score.at(-1).end * sampleRate));
  const noise = noiseFrom(3119 + take.id.length);
  for (let frame = 0; frame < pcm.length; frame++) pcm[frame] = 0.004 * noise();
  for (const beat of score) {
    if (beat.targetHz === null || take.silent?.includes(beat.index)) continue;
    let from = beat.start + 0.024;
    let to = beat.end - 0.047;
    // 教学场景：某拍（overhang.after）的前音在换拍处被唱长，越过拍线
    // extend 秒；后一拍的起音相应推迟 nextDelay 秒，于是原分界把长音尾
    // 错误地算进后一拍。拍线调整功能就是为这种情况设计的。
    const overhang = take.overhang;
    if (overhang && beat.index === overhang.after) {
      to = beat.end + (overhang.extend ?? 0.25);
    }
    if (overhang && beat.index === overhang.after + 1) {
      from = beat.start + (overhang.nextDelay ?? overhang.extend ?? 0.25) + 0.024;
    }
    const pitch = beat.targetHz * 2 ** (take.offsets[beat.index] / 1200);
    let phase = 0;
    for (let frame = Math.ceil(from * sampleRate); frame < Math.ceil(to * sampleRate); frame++) {
      const t = frame / sampleRate - from;
      const vibratoCents = 6 * Math.sin(2 * Math.PI * 5 * t);
      phase += 2 * Math.PI * pitch * 2 ** (vibratoCents / 1200) / sampleRate;
      const envelope = fade(t, to - from, 0.045, 0.051);
      pcm[frame] += envelope * (0.30 * Math.sin(phase) +
        0.10 * Math.sin(2 * phase + 0.3) + 0.045 * Math.sin(3 * phase + 0.1));
    }
  }
  return { pcm, sampleRate };
}

export function scoreSignal(score, withClicks) {
  const pcm = new Float32Array(Math.ceil(score.at(-1).end * sampleRate));
  for (const beat of score) {
    const duration = beat.end - beat.start;
    const accent = beat.number === 1 ? 1300 : 860;
    const first = Math.ceil(beat.start * sampleRate);
    const last = Math.ceil(beat.end * sampleRate);
    for (let frame = first; frame < last; frame++) {
      const t = frame / sampleRate - beat.start;
      if (beat.targetHz !== null) {
        pcm[frame] += 0.20 * Math.sin(2 * Math.PI * beat.targetHz * t) *
          fade(t, duration - 0.04, 0.025, 0.035);
      }
      if (withClicks && t < 0.04) {
        pcm[frame] += 0.25 * Math.sin(2 * Math.PI * accent * t) * fade(t, 0.04, 0.003, 0.035);
      }
    }
  }
  return { pcm, sampleRate };
}
