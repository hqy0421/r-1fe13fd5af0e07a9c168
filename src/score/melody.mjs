import { noteLabel, targetFrequency } from "./phrases.mjs";

export const pitchClasses = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const naturals = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const printable = { "#": 1, "♯": 1, "b": -1, "♭": -1, "": 0 };

export function fromName(text) {
  if (text === "-" || text === "休止") return null;
  const pieces = /^([A-Ga-g])([#♯b♭]?)([2-6])$/u.exec(text);
  if (!pieces) throw new Error("不识别音符 " + text + "，可填写 C4、D♯4 或一横休止。");
  const midi = 12 * (Number(pieces[3]) + 1) + naturals[pieces[1].toUpperCase()] + printable[pieces[2]];
  if (midi < 44 || midi > 86) throw new Error("使用 G♯2 到 D6 的音域。");
  return midi;
}

export function parseMelody(text) {
  if (typeof text !== "string" || !text.trim() || text.length > 220) throw new Error("请填一行或数行简短旋律。");
  const tokens = text.trim().split(/[\s,，]+/u);
  if (tokens.length > 24) throw new Error("一张旋律卡最多 24 拍。");
  return tokens.map(fromName);
}

export function melodyTitle(text) {
  if (typeof text !== "string" || !text.trim() || text.trim().length > 55 || /[\u0000-\u001f]/u.test(text)) {
    throw new Error("请给旋律卡填一个 55 字以内的名称。");
  }
  return text.trim();
}

export function transpose(notes, intervals) {
  if (!Number.isInteger(intervals) || intervals < -12 || intervals > 12) throw new Error("单次移调限制在一个八度内。");
  const result = notes.map(midi => midi === null ? null : midi + intervals);
  if (result.some(midi => midi !== null && (midi < 44 || midi > 86))) throw new Error("移调后有音超出可用范围。");
  return result;
}

export function tokens(midi) {
  return midi.map(note => note === null ? "-" : noteLabel(note)).join(" ");
}

export function melodyRows(notes, bpm, reference) {
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 200 ||
    !Number.isFinite(reference) || reference < 390 || reference > 490) throw new Error("速度或基准音超出范围。");
  const unit = 60 / bpm;
  return notes.map((midi, index) => ({
    number: index + 1, from: index * unit, to: (index + 1) * unit, note: midi, name: noteLabel(midi),
    hz: midi === null ? null : targetFrequency(midi, reference),
  }));
}

function esc(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function practiceCard(name, list, reference, bpm) {
  const rows = list.map(note => "<tr><td>" + note.number + "</td><td>" + esc(note.name) + "</td><td>" +
    (note.hz === null ? "休止" : note.hz.toFixed(2) + " Hz") + "</td><td>" + note.from.toFixed(2) +
    " – " + note.to.toFixed(2) + "</td><td></td></tr>").join("");
  const css = "body{font:12pt system-ui,sans-serif;color:#183e37;margin:12mm} table{border-collapse:collapse;width:100%}" +
    "th,td{border:1px solid #adbbb2;text-align:left;padding:1mm 3mm;font-variant-numeric:tabular-nums}" +
    "h1{margin:0 0 5mm}@media print{tr{break-inside:avoid}thead{display:table-header-group}}";
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Pitchloom 旋律卡</title><style>' + css +
    "</style><h1>" + esc(name) + "</h1><p>A4 " + reference.toFixed(2) + " Hz · " + bpm +
    " BPM</p><table><thead><tr><th>拍</th><th>音名</th><th>频率</th><th>时间秒</th><th>练习备注</th></tr></thead><tbody>" +
    rows + "</tbody></table></html>";
}
