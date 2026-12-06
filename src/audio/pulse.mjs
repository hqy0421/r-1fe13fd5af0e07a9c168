const rate = 16000;

export const beatsPerBar = [2, 3, 4, 5, 6, 7];
export const accentVoices = { wood: "木块", bell: "轻铃", soft: "轻点" };

function settings(input) {
  if (!input || !Number.isInteger(input.bpm) || input.bpm < 36 || input.bpm > 220 ||
    !beatsPerBar.includes(input.meter) || !Object.hasOwn(accentVoices, input.voice) ||
    !Number.isInteger(input.bars) || input.bars < 1 || input.bars > 12) throw new Error("节拍配置超出范围。");
  if (!Array.isArray(input.accents) || input.accents.length !== input.meter ||
    input.accents.some(value => ![0, 1, 2].includes(value)) || !input.accents.some(Boolean)) {
    throw new Error("每拍需要选轻拍、重拍或静音，并至少保留一个可听拍。");
  }
  return { ...input, accents: input.accents.slice() };
}

function inputClick(type, time, accent) {
  const base = type === "bell" ? 950 : type === "wood" ? 530 : 690;
  const hz = base * (accent === 2 ? 1.28 : 1);
  const extra = type === "bell" ? .25 : type === "wood" ? .17 : .05;
  const envelope = Math.min(1, time / .004) * Math.exp(-time * (type === "bell" ? 38 : 62));
  return (Math.sin(2 * Math.PI * hz * time) + extra * Math.sin(2 * Math.PI * hz * 2.32 * time)) *
    envelope * (accent === 2 ? .29 : .16);
}

export function pulseSignal(input) {
  const data = settings(input);
  const beatSeconds = 60 / data.bpm;
  const total = data.meter * data.bars;
  const lead = .045;
  const duration = total * beatSeconds + lead;
  const pcm = new Float32Array(Math.ceil(duration * rate));
  const entries = [];
  for (let index = 0; index < total; index++) {
    const slot = index % data.meter;
    const from = lead + index * beatSeconds;
    const weight = data.accents[slot];
    entries.push({ index, from, slot, bar: Math.floor(index / data.meter) + 1, weight });
    if (!weight) continue;
    const first = Math.round(from * rate);
    const max = Math.min(pcm.length - first, Math.floor(.10 * rate));
    for (let offset = 0; offset < max; offset++) pcm[first + offset] = inputClick(data.voice, offset / rate, weight);
  }
  return { pcm, sampleRate: rate, entries, beatSeconds, lead, duration, model: data };
}

export function pulseAt(track, seconds) {
  if (seconds < track.lead || seconds >= track.duration) return null;
  return track.entries[Math.floor((seconds - track.lead) / track.beatSeconds)] ?? null;
}

export function beatMap(track) {
  return track.entries.reduce((sections, event) => {
    if (!sections[event.bar - 1]) sections[event.bar - 1] = [];
    sections[event.bar - 1].push(event);
    return sections;
  }, []);
}
