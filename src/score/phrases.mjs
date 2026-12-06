export const phrases = [
  {
    id: "willow",
    name: "柳枝",
    bpm: 100,
    meter: 4,
    notes: [60, 62, 64, null, 67, 64, 62, 60],
    takes: [
      { id: "willow-first", name: "第一遍", recordedA4: 442, offsets: [4, -27, 20, null, 36, 6, -16, -8] },
      { id: "willow-second", name: "第二遍", recordedA4: 442, offsets: [5, -7, 8, null, 14, 10, -4, 0] },
      // 换拍拖长示范：第 2 拍（D4）的前音越过 1.20 s 拍线唱到约 1.50 s，
      // 第 3 拍（E4）延迟到约 1.52 s 才进入。默认拍线会把长音尾误判给第 3 拍。
      {
        id: "willow-overhang",
        name: "前音拖长 · 换拍示范",
        recordedA4: 442,
        offsets: [4, -18, 12, null, 30, 8, -14, -6],
        overhang: { after: 1, extend: 0.3, nextDelay: 0.3 }
      }
    ]
  },
  {
    id: "low-tide",
    name: "低潮",
    bpm: 84,
    meter: 3,
    notes: [55, 57, 59, 62, null, 55],
    takes: [
      { id: "tide-first", name: "第一遍", recordedA4: 438, offsets: [-12, 22, 8, -31, null, 2], silent: [2] },
      { id: "tide-second", name: "第二遍", recordedA4: 438, offsets: [-5, 12, 4, -8, null, 3] }
    ]
  }
];

const noteNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const noteLabel = midi => midi === null
  ? "休止"
  : noteNames[midi % 12] + (Math.floor(midi / 12) - 1);

export function targetFrequency(midi, referenceHz) {
  return midi === null ? null : referenceHz * 2 ** ((midi - 69) / 12);
}

export function makeScore(phrase, referenceHz) {
  const secondsPerBeat = 60 / phrase.bpm;
  return phrase.notes.map((midi, index) => ({
    index,
    bar: Math.floor(index / phrase.meter) + 1,
    number: index % phrase.meter + 1,
    start: index * secondsPerBeat,
    end: (index + 1) * secondsPerBeat,
    midi,
    label: noteLabel(midi),
    targetHz: targetFrequency(midi, referenceHz)
  }));
}

export function beatAt(score, seconds) {
  return score.find(beat => beat.start <= seconds && seconds < beat.end) ?? null;
}
