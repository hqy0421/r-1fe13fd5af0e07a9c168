import { earTimbres, keysSignal } from "../audio/ear.mjs";
import { melodyWave } from "../audio/wavefile.mjs";
import { noteLabel } from "../score/phrases.mjs";
import { melodyRows, melodyTitle, parseMelody, practiceCard, tokens, transpose } from "../score/melody.mjs";
import { actions, button, dropdown, fixed, label, make, note, download, section, stat, table, textField } from "./widgets.mjs";

const sequences = {
  rise: ["上行三音", "C4 D4 E4 - E4 D4 C4"],
  arch: ["三度拱形", "G3 B3 D4 B3 G3 - G3"],
  repeat: ["同音换句", "A3 A3 - A3 - E3 A3"],
};

function keyboard(add, octave) {
  const keys = make("div", null, { class: "studio-piano" });
  for (let offset = 0; offset < 12; offset++) {
    const value = 12 * (octave + 1) + offset;
    const key = button(noteLabel(value), () => add(value));
    key.classList.toggle("piano-sharp", [1, 3, 6, 8, 10].includes(offset));
    key.setAttribute("aria-label", "加 " + noteLabel(value));
    keys.append(key);
  }
  return keys;
}

export function melodyRoom(dialog, context) {
  const name = textField("text", "分句热身", { maxlength: 55, required: true });
  const tempo = textField("number", 80, { min: 40, max: 200, step: 1, required: true });
  const steps = textField("number", 2, { min: -12, max: 12, step: 1 });
  const ref = textField("number", context.reference.hz.toFixed(2), { min: 390, max: 490, step: "any", required: true });
  const tone = dropdown(Object.entries(earTimbres), "keys");
  const builtIn = dropdown(Object.entries(sequences).map(([id, row]) => [id, row[0]]), "rise");
  const octave = dropdown([[3, "第 3 组"], [4, "第 4 组"], [5, "第 5 组"]], 4);
  const bars = make("div");
  const readout = make("div");
  const notice = make("p", null, { role: "status" });
  const position = make("output", "");
  const source = make("textarea", sequences.rise[1], { rows: 3, maxlength: 220, required: true, spellcheck: "false" });
  const form = make("form");
  const update = make("button", "生成旋律卡", { type: "submit", class: "primary" });
  const play = button("试听整条旋律", () => listen());
  const write = button("下载旋律卡", () => {
    if (active) download(practiceCard(active.title, active.rows, active.ref, active.tempo), "text/html", "pitchloom-melody.html");
  });
  const audio = button("下载旋律 WAV", () => {
    if (active) download(melodyWave(active.sound), "audio/wav", "pitchloom-melody.wav");
  });
  const keys = make("div");
  const strip = actions(label("键盘音区", octave), button("加一拍休止", () => add(null)), button("撤掉尾拍", removeLast));
  form.append(actions(label("卡片名称", name), label("BPM", tempo), label("当前 A4 Hz", ref), label("试听音色", tone)),
    actions(label("选用短句", builtIn), button("载入短句", () => replace(sequences[builtIn.value][1]))),
    label("音符，拍与拍之间留空格", source), strip, keys,
    actions(label("半音移调", steps), button("应用移调", applyTranspose)),
    actions(update, play, button("停止", context.stop), write, audio, position));
  section(dialog, "旋律练习卡", "输入短旋律或用键盘排几个音，听目标音并打印纸面练习卡。");
  dialog.append(form, notice, bars, readout);
  let active;

  function listen(number) {
    if (!active) return;
    const sound = active.sound;
    const first = number ? sound.heads[number - 1] : 0;
    const last = number ? sound.heads[number] ?? sound.duration : sound.duration;
    context.play(sound, first, last, at => {
      if (!position.isConnected || !dialog.open) return;
      position.value = at === null ? "" : "播放 " + fixed(at) + " s";
      for (const control of readout.querySelectorAll("[data-note]")) {
        const selected = at !== null && at >= Number(control.dataset.start) && at < Number(control.dataset.end);
        control.dataset.sounding = String(selected);
      }
    }).catch(error => note(notice, error.message, true));
  }

  function replace(value) {
    source.value = value;
    stale();
  }

  function add(midi) {
    try {
      const before = source.value.trim() ? parseMelody(source.value) : [];
      if (before.length >= 24) throw new Error("卡片最多 24 拍。");
      replace(tokens([...before, midi]));
    } catch (error) { note(notice, error.message, true); }
  }

  function removeLast() {
    try {
      if (!source.value.trim()) return;
      replace(tokens(parseMelody(source.value).slice(0, -1)));
    } catch (error) { note(notice, error.message, true); }
  }

  function applyTranspose() {
    try {
      replace(tokens(transpose(parseMelody(source.value), steps.valueAsNumber)));
      note(notice, "音位已改，生成后核对新的目标频率。");
    } catch (error) { note(notice, error.message, true); }
  }

  function stale() {
    if (active) context.stop();
    active = null;
    play.disabled = write.disabled = audio.disabled = true;
    bars.replaceChildren();
    readout.replaceChildren();
  }

  function show(model) {
    const sounding = model.rows.filter(row => row.note !== null);
    bars.replaceChildren(actions(stat("拍数", model.rows.length), stat("实际发声音数", sounding.length),
      stat("名义时长", fixed(model.rows.at(-1).to) + " s")));
    readout.replaceChildren(table(["拍", "音名", "频率", "拍范围", "操作"], model.rows.map(row => {
      const one = button("听第 " + row.number + " 拍", () => listen(row.number));
      one.dataset.note = String(row.number);
      one.dataset.start = model.sound.heads[row.number - 1];
      one.dataset.end = model.sound.heads[row.number] ?? model.sound.duration;
      return [row.number, row.name, row.hz === null ? "—" : fixed(row.hz) + " Hz",
        fixed(row.from) + " – " + fixed(row.to), one];
    })));
  }

  function generate() {
    try {
      const notes = parseMelody(source.value);
      const model = { title: melodyTitle(name.value), ref: ref.valueAsNumber, tempo: tempo.valueAsNumber, notes };
      model.rows = melodyRows(notes, model.tempo, model.ref);
      model.sound = keysSignal(notes, model.ref, tone.value, model.tempo);
      active = model;
      play.disabled = write.disabled = audio.disabled = false;
      show(model);
      note(notice, "练习卡已生成。");
    } catch (error) {
      stale();
      note(notice, error.message, true);
    }
  }
  octave.addEventListener("change", () => keys.replaceChildren(keyboard(add, Number(octave.value))));
  keys.replaceChildren(keyboard(add, Number(octave.value)));
  form.addEventListener("input", event => {
    if ([name, tempo, ref, tone, source].includes(event.target)) stale();
  });
  form.addEventListener("submit", event => { event.preventDefault(); generate(); });
  generate();
}
