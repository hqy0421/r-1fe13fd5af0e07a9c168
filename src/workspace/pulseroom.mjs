import { accentVoices, beatMap, beatsPerBar, pulseAt, pulseSignal } from "../audio/pulse.mjs";
import { melodyWave } from "../audio/wavefile.mjs";
import { characterizeTaps, registerTap } from "../session/taps.mjs";
import { actions, button, dropdown, fixed, label, make, note, section, stat, table, textField, download } from "./widgets.mjs";

const strengths = { 0: "静音", 1: "轻拍", 2: "重拍" };

export function pulseRoom(dialog, context) {
  const bpm = textField("number", 86, { min: 36, max: 220, step: 1, required: true });
  const bars = textField("number", 4, { min: 1, max: 12, step: 1, required: true });
  const meter = dropdown(beatsPerBar.map(value => [value, "每小节 " + value + " 拍"]), 4);
  const voice = dropdown(Object.entries(accentVoices), "wood");
  const row = make("div", null, { class: "studio-accent" });
  const form = make("form");
  const warning = make("p", null, { role: "status" });
  const time = make("output", "", { "aria-live": "polite" });
  const sound = make("div");
  const tapNotes = make("p", null, { role: "status" });
  const hand = make("div", null, { class: "studio-card" });
  const starts = make("button", "播放节拍", { type: "submit", class: "primary" });
  const stop = button("停止", context.stop);
  const exportFile = button("下载节拍 WAV", () => {
    if (track) download(melodyWave(track), "audio/wav", "pitchloom-pulse.wav");
  });
  const pads = make("div");
  const tap = button("按一次记录", () => record(performance.now()), "tap-pad");
  const reset = button("清空手动打拍", () => {
    taps = [];
    report();
    note(tapNotes, "已清空。");
  });
  const adoption = button("采用测得 BPM", adopt);
  let accents = [];
  let track;
  let taps = [];
  let tempo;
  exportFile.disabled = adoption.disabled = true;
  form.append(actions(label("BPM", bpm), label("拍号", meter), label("播放小节数", bars), label("打拍音色", voice)),
    row, actions(starts, stop, exportFile, time));
  hand.append(make("h3", "手动打拍测速"), actions(tap, reset, adoption), tapNotes, pads);
  section(dialog, "节拍工作台", "单独编一个短节奏，可核对每拍重音或用手打拍测速度。");
  dialog.append(form, warning, sound, hand);

  function settings() {
    accents = Array.from({ length: Number(meter.value) }, (_, index) => index === 0 ? 2 : 1);
    decorate();
    dirty();
  }

  function decorate() {
    row.replaceChildren(...accents.map((value, index) => {
      const control = dropdown(Object.entries(strengths), value);
      control.addEventListener("change", () => {
        accents[index] = Number(control.value);
        dirty();
      });
      return label("第 " + (index + 1) + " 拍", control);
    }));
  }

  function dirty() {
    if (track) context.stop();
    track = null;
    exportFile.disabled = true;
    sound.replaceChildren();
  }

  function mark(seconds) {
    if (!time.isConnected || !dialog.open) return;
    const item = seconds === null ? null : pulseAt(track, seconds);
    for (const piece of sound.querySelectorAll("[data-pulse]")) {
      piece.dataset.playing = String(Number(piece.dataset.pulse) === item?.index);
    }
    time.value = item ? item.bar + " 小节 · 第 " + (item.slot + 1) + " 拍" : "";
  }

  function draw(soundTrack) {
    const rows = beatMap(soundTrack).map((items, index) => {
      const marks = make("div", null, { class: "studio-pulse-line" });
      marks.append(...items.map(item => make("span", String(item.slot + 1), {
        "data-pulse": item.index, "data-accent": item.weight, title: strengths[item.weight],
      })));
      return [index + 1, marks, fixed(items[0].from) + " s"];
    });
    sound.replaceChildren(table(["小节", "拍点", "起点"], rows));
  }

  function record(now) {
    const before = taps;
    taps = registerTap(taps, now);
    if (before === taps) return;
    if (taps.length === 1 && before.length) note(tapNotes, "长时间没有打拍，已从新的一拍开始。");
    else note(tapNotes, "已记录 " + taps.length + " 拍。");
    report();
  }

  function report() {
    tempo = characterizeTaps(taps);
    adoption.disabled = !tempo || tempo.bpm < 36 || tempo.bpm > 220;
    if (!tempo) {
      pads.replaceChildren(make("p", "连续记录至少三下可估算 BPM。"));
      return;
    }
    const stats = actions(stat("测得 BPM", fixed(tempo.bpm, 1)), stat("间隔波动 ms", fixed(tempo.jitter, 1)),
      stat("采集拍数", tempo.count));
    pads.replaceChildren(stats, table(["后拍", "间隔 ms", "和中位间隔差 ms"], tempo.spacing.map(row => [
      row.tap, fixed(row.ms, 1), fixed(row.deviation, 1),
    ])));
  }

  function adopt() {
    if (!tempo || adoption.disabled) return;
    bpm.value = Math.round(tempo.bpm);
    dirty();
    note(warning, "节拍器已采用 " + bpm.value + " BPM。");
  }

  tap.addEventListener("keydown", event => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) record(performance.now());
  });
  for (const field of [bpm, voice, bars]) field.addEventListener("input", dirty);
  meter.addEventListener("change", settings);
  form.addEventListener("submit", event => {
    event.preventDefault();
    try {
      context.stop();
      track = pulseSignal({ bpm: bpm.valueAsNumber, meter: Number(meter.value), bars: bars.valueAsNumber,
        voice: voice.value, accents });
      draw(track);
      exportFile.disabled = false;
      context.play(track, 0, track.duration, mark).catch(error => note(warning, error.message, true));
      note(warning, "节拍播放按所列小节开始。");
    } catch (error) { note(warning, error.message, true); }
  });
  settings();
  report();
}
