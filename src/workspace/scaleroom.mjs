import { keysSignal, earTimbres } from "../audio/ear.mjs";
import { melodyWave } from "../audio/wavefile.mjs";
import { noteLabel } from "../score/phrases.mjs";
import { pitchClasses } from "../score/melody.mjs";
import { degreesWithRoom, scaleRange, scaleShapes, scalesOf, scaleWalks } from "../score/scales.mjs";
import { scaleSheet } from "../review/scalecard.mjs";
import { actions, button, choices, download, dropdown, fixed, label, make, note, section, stat, table, textField } from "./widgets.mjs";

function sourceOptions() {
  return Array.from({ length: 43 }, (_, index) => [44 + index, noteLabel(44 + index)]);
}

function diagram(target, onPlay) {
  const view = make("div", null, { class: "studio-scale-track" });
  for (const row of target.walking) {
    const tile = button(row.sequence + " · " + row.name, () => onPlay(row.sequence, row.sequence));
    tile.style.setProperty("--pitch-offset", row.semitones + "px");
    tile.dataset.tonic = String(row.tonic);
    view.append(tile);
  }
  return view;
}

export function scaleRoom(dialog, context) {
  const shape = dropdown(Object.entries(scaleShapes).map(([id, value]) => [id, value.title]));
  const walk = dropdown(Object.entries(scaleWalks), "around");
  const base = dropdown(pitchClasses.map((name, value) => [value, name]), 0);
  const octave = dropdown([[3, "第 3 组"], [4, "第 4 组"]], 4);
  const soundChoice = dropdown(Object.entries(earTimbres), "soft");
  const time = textField("number", 100, { min: 40, max: 200, step: 1, required: true });
  const a4 = textField("number", context.reference.hz.toFixed(2), { min: 390, max: 490, step: "any", required: true });
  const minimum = dropdown(sourceOptions(), 55);
  const maximum = dropdown(sourceOptions(), 76);
  const low = dropdown([]);
  const high = dropdown([]);
  const settings = make("form");
  const overview = make("div");
  const monitor = make("div");
  const readout = make("p", null, { role: "status" });
  const preview = make("output", "");
  const trigger = make("button", "生成音阶", { type: "submit", class: "primary" });
  const current = button("听所选音段", () => listen(Number(low.value), Number(high.value)));
  const tone = button("下载所选 WAV", saveAudio);
  const paper = button("下载练习单", print);
  settings.append(actions(label("音阶", shape), label("走向", walk), label("主音", base), label("组", octave),
    label("速度 BPM", time), label("基准 A4 Hz", a4), label("音色", soundChoice), trigger));
  section(dialog, "音阶与音域", "试听均律音阶，按自己可唱的音域标明需要改调的音。");
  dialog.append(settings, actions(label("舒适低音", minimum), label("舒适高音", maximum)), readout, overview,
    actions(label("试听从第", low), label("到第", high), current, button("停止", context.stop), tone, paper, preview), monitor);
  let active;

  function settingsFor(from, to) {
    if (!active) throw new Error("先生成当前音阶。");
    const notes = scaleRange(active, from, to);
    return { notes, signal: keysSignal(notes.map(row => row.midi), active.settings.a4, soundChoice.value, time.valueAsNumber) };
  }

  function listen(from, to) {
    try {
      const { notes, signal } = settingsFor(from, to);
      context.play(signal, 0, signal.duration, value => {
        if (!preview.isConnected || !dialog.open) return;
        const index = value === null || value < signal.heads[0] ? -1 : Math.floor((value - signal.heads[0]) / signal.beat);
        preview.value = notes[index] ? "正在听 " + notes[index].name : "";
      }).catch(error => note(readout, error.message, true));
    } catch (error) { note(readout, error.message, true); }
  }

  function saveAudio() {
    try {
      const { signal } = settingsFor(Number(low.value), Number(high.value));
      download(melodyWave(signal), "audio/wav", "pitchloom-scale.wav");
    } catch (error) { note(readout, error.message, true); }
  }

  function print() {
    try {
      const { notes } = settingsFor(Number(low.value), Number(high.value));
      download(scaleSheet(active, notes, time.valueAsNumber), "text/html", "pitchloom-scale.html");
    } catch (error) { note(readout, error.message, true); }
  }

  function degrees() {
    if (!active) return;
    try {
      const rows = degreesWithRoom(active, Number(minimum.value), Number(maximum.value));
      monitor.replaceChildren(table(["级数", "音名", "比主音高半音", "频率", "所定音域"], rows.map(row => [
        row.degree, row.name, row.semitones, fixed(row.hz) + " Hz", row.inside ? "范围内" : "超出",
      ])));
      const exceed = rows.filter(row => !row.inside);
      note(readout, exceed.length ? "这次有 " + exceed.length + " 个音超出所定音域。" : "音阶落在给定练习音域内。",
        Boolean(exceed.length));
    } catch (error) {
      note(readout, error.message, true);
    }
  }

  function paint() {
    try {
      active = scalesOf({ shape: shape.value, walk: walk.value, tonic: Number(base.value), octave: Number(octave.value),
        a4: a4.valueAsNumber });
      const indices = active.walking.map(row => [row.sequence, row.sequence + " · " + row.name]);
      choices(low, indices, 1);
      choices(high, indices, indices.length);
      overview.replaceChildren(actions(stat("练习音阶", active.name), stat("原始音级数", active.natural.length),
        stat("试听音数", indices.length)), diagram(active, listen));
      current.disabled = tone.disabled = paper.disabled = false;
      degrees();
    } catch (error) {
      active = null;
      current.disabled = tone.disabled = paper.disabled = true;
      note(readout, error.message, true);
    }
  }

  settings.addEventListener("submit", event => { event.preventDefault(); context.stop(); paint(); });
  settings.addEventListener("input", event => {
    if ([time, soundChoice].includes(event.target)) return;
    context.stop();
    active = null;
    overview.replaceChildren();
    monitor.replaceChildren();
    current.disabled = tone.disabled = paper.disabled = true;
    note(readout, "设置已修改，重新生成后可试听。");
  });
  minimum.addEventListener("change", degrees);
  maximum.addEventListener("change", degrees);
  paint();
}
