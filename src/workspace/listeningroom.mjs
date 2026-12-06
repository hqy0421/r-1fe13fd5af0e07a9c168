import { compareLevels, readLevels } from "../analysis/levels.mjs";
import { spectrumOf } from "../analysis/spectrum.mjs";
import { bandRows, frequencyPlot, waveform } from "../review/meter.mjs";
import { actions, button, dropdown, fixed, label, make, note, section, stat, table, textField, download } from "./widgets.mjs";

function summary(entry) {
  return actions(stat("采样率 Hz", entry.rate), stat("选区采样数", entry.levels.count),
    stat("峰值 dBFS", fixed(entry.levels.dbPeak, 1)), stat("有效电平 dBFS", fixed(entry.levels.dbRms, 1)),
    stat("平均位移", fixed(entry.levels.mean, 5)), stat("峰均差 dB", fixed(entry.levels.crest, 1)));
}

function exportLevels(first, second, spectrum, names) {
  const bundle = {
    primary: { name: names.left, range: [first.start, first.end], levels: first.levels },
    secondary: second ? { name: names.right, range: [second.start, second.end], levels: second.levels } : null,
    differences: compareLevels(first, second),
    spectrum: { windows: spectrum.windows, hzPer: spectrum.hzPer, bands: spectrum.bands },
  };
  return JSON.stringify(bundle, null, 2) + "\n";
}

export function listeningRoom(dialog, context) {
  const options = context.sources;
  const source = dropdown(options.map(row => [row.id, row.title]), options[0].id);
  const comparison = dropdown([["", "不对照"], ...options.map(row => [row.id, row.title])]);
  const lower = textField("number", 0, { min: 0, step: "any", required: true });
  const upper = textField("number", options[0].signal.pcm.length / options[0].signal.sampleRate,
    { min: .01, step: "any", required: true });
  const cap = dropdown([[1000, "到 1 kHz"], [2500, "到 2.5 kHz"], [5000, "到 5 kHz"], [8000, "到 8 kHz"]], 2500);
  const notices = make("p", null, { role: "status" });
  const numbers = make("div");
  const ranges = make("div");
  const picture = make("canvas", null, { class: "studio-canvas", role: "img", "aria-label": "所选试听范围的音频波形" });
  const bins = make("canvas", null, { class: "studio-canvas", role: "img", "aria-label": "所选范围的频谱" });
  const plots = make("div", null, { class: "studio-plots" });
  const stamp = make("output");
  const form = make("form");
  const run = make("button", "测量所选范围", { type: "submit", class: "primary" });
  const all = button("试听范围", () => listen(false));
  const since = button("从光标试听", () => listen(true));
  const restore = button("完整范围", () => windowFor(source.value, true));
  const save = button("下载电平与频段", () => {
    if (result) download(exportLevels(result.first, result.second, result.spectrum, result.names),
      "application/json", "pitchloom-audio-levels.json");
  });
  let result;
  let cursor = null;
  let hasOpened = false;
  plots.append(picture, bins);
  form.append(actions(label("主音频", source), label("同区间对照", comparison), label("开始秒", lower),
    label("结束秒", upper), label("最高显示频率", cap), run, restore),
  actions(all, since, button("停止", context.stop), save, stamp));
  section(dialog, "录音电平与频谱", "查看已打开的练习或背景样本的波形和电平，按同一秒区间比较。");
  dialog.append(form, notices, numbers, plots, ranges);
  save.disabled = all.disabled = since.disabled = true;

  function entry(id) {
    return options.find(row => row.id === id);
  }

  function windowFor(id, refresh) {
    const signal = entry(id).signal;
    lower.value = 0;
    upper.value = signal.pcm.length / signal.sampleRate;
    if (refresh) compute();
  }

  function draw() {
    if (!result || !picture.isConnected || !dialog.open) return;
    const { first, spectrum } = result;
    waveform(picture, first, cursor, time => {
      cursor = time;
      stamp.value = "光标 " + fixed(time) + " s";
      since.disabled = time >= first.end;
      draw();
    });
    frequencyPlot(bins, spectrum, Number(cap.value));
  }

  function listen(fromCursor) {
    if (!result) return;
    const { first, signal } = result;
    const start = fromCursor ? cursor : first.start;
    context.play(signal, start, first.end, time => {
      if (!stamp.isConnected || !dialog.open) return;
      if (time === null) stamp.value = "试听结束";
      else {
        cursor = time;
        stamp.value = "原声 " + fixed(time) + " s";
        draw();
      }
    }).catch(error => note(notices, error.message, true));
  }

  function show(first, second, spectrum) {
    const both = compareLevels(first, second);
    numbers.replaceChildren(summary(first));
    if (second) numbers.append(table(["对照项目", "第二路减第一路"], both.map(row => [row.title, fixed(row.value, 2)])));
    const stats = actions(stat("频谱窗口", spectrum.windows), stat("频率间隔 Hz", fixed(spectrum.hzPer, 2)));
    ranges.replaceChildren(stats, table(["频段", "相对能量", "分布"], bandRows(spectrum)));
  }

  function compute() {
    try {
      context.stop();
      const left = entry(source.value);
      const right = entry(comparison.value);
      const start = lower.valueAsNumber, end = upper.valueAsNumber;
      const first = readLevels(left.signal, start, end);
      const second = right ? readLevels(right.signal, start, end) : null;
      const spectrum = spectrumOf(left.signal, start, end);
      result = { first, second, spectrum, signal: left.signal, names: { left: left.title, right: right?.title } };
      cursor = first.start;
      save.disabled = all.disabled = since.disabled = false;
      plots.hidden = false;
      show(first, second, spectrum);
      draw();
      const short = second && (first.start !== second.start || first.end !== second.end);
      note(notices, short ? "第二路在这个范围内较短，仅按它实际有样本的部分计算。" :
        "已对 " + fixed(first.start) + " 至 " + fixed(first.end) + " 秒的采样完成测量。");
    } catch (error) {
      result = null;
      plots.hidden = true;
      save.disabled = all.disabled = since.disabled = true;
      numbers.replaceChildren();
      ranges.replaceChildren();
      note(notices, error.message, true);
    }
  }

  const observer = new ResizeObserver(() => {
    if (!picture.isConnected) { observer.disconnect(); return; }
    if (!dialog.open) return;
    if (!hasOpened) {
      hasOpened = true;
      compute();
    } else draw();
  });
  observer.observe(plots);
  dialog.addEventListener("close", function clean() {
    if (dialog.open && picture.isConnected) return;
    dialog.removeEventListener("close", clean);
    observer.disconnect();
  });
  source.addEventListener("change", () => windowFor(source.value, true));
  cap.addEventListener("change", draw);
  form.addEventListener("submit", event => { event.preventDefault(); compute(); });
}
