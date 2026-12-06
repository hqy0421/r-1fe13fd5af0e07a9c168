import { beatAt, makeScore, phrases } from "./score/phrases.mjs";
import { backgrounds, backgroundSignal, scoreSignal, takeSignal } from "./signals/samples.mjs";
import { calibrate, gradeTake } from "./analysis/pitch.mjs";
import { compareBeats, reviewCsv, summarize } from "./review/results.mjs";
import { drawTrace, traceGeometry } from "./review/plot.mjs";
import {
  boundaryBounds, clampBoundaryTime, reattributeTrack, reviseBoundary
} from "./review/boundary.mjs";
import { captureReview, catalogSelection, initialReference, readJournal, saveReview } from "./session/practice.mjs";
import { Transport } from "./audio/transport.mjs";
import { openStudio } from "./workspace/studio.mjs";

const $ = id => document.getElementById(id);
const player = new Transport();
const state = {
  phrase: phrases[0],
  take: phrases[0].takes[0],
  reference: initialReference,
  focusBeat: 0,
  comparison: "",
  saved: null,
  journal: [],
  playTime: null,
  // 拍线调整：boundaryAfter 是编辑面板当前选中的分界（左拍下标）；
  // draft 是练习台中尚未保存的调整 { after, to }，null 表示使用原拍线。
  boundaryAfter: null,
  draft: null
};

let view;
const takeCache = new Map();
const formatCents = value => value === null || value === undefined ? "—" : (value > 0 ? "+" : "") + value.toFixed(1) + " ¢";
const formatHz = value => value.toFixed(2) + " Hz";
const announce = message => { $("notice").textContent = message; };

function fillSelect(select, entries, selected) {
  select.replaceChildren(...entries.map(({ id, name }) => new Option(name, id)));
  select.value = selected;
}

function signalFor(phrase, take) {
  if (!takeCache.has(take.id)) takeCache.set(take.id, takeSignal(phrase, take));
  return takeCache.get(take.id);
}

function activeSelection() {
  return state.saved
    ? catalogSelection(state.saved.phraseId, state.saved.takeId)
    : { phrase: state.phrase, take: state.take };
}

function boundaryViewForPlot() {
  return view.boundary
    ? { after: view.boundary.after, from: view.boundary.from, to: view.boundary.to }
    : null;
}

function renderPlot() {
  drawTrace($("trace"), view.beats, view.track, view.focusBeat, state.playTime, boundaryViewForPlot());
}

function markPosition(time, isReference) {
  state.playTime = isReference ? null : time;
  const beat = time === null || isReference ? null : beatAt(view.beats, time);
  for (const button of $("beat-cards").children) {
    button.dataset.playing = String(Number(button.dataset.beat) === beat?.index);
  }
  $("play-position").textContent = time === null
    ? ""
    : isReference
      ? "正在播放背景样本"
      : time.toFixed(2) + " s" + (beat ? " · " + beat.bar + "." + beat.number + " 拍" : "");
  renderPlot();
}

function shortEvidenceReason(beat) {
  if (beat.status !== "no-evidence") return "";
  if (beat.reasonCode === "empty-interval") return "区间内无分析帧";
  if (beat.reasonCode === "no-pitch-frames") return "未测到稳定音高";
  if (beat.reasonCode === "too-few-frames") return "可靠音高帧不足";
  return "无可靠证据";
}

function renderBeatCards() {
  const focusWasInside = $("beat-cards").contains(document.activeElement);
  const { beats, focusBeat, comparison } = view;
  $("beat-cards").replaceChildren(...beats.map(beat => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "beat";
    button.dataset.beat = beat.index;
    const noEvidence = beat.status === "no-evidence";
    button.dataset.evidence = noEvidence ? "none" : "";
    button.dataset.far = String(noEvidence || Math.abs(beat.cents ?? 0) > 15);
    button.setAttribute("aria-pressed", String(beat.index === focusBeat));
    const title = document.createElement("small");
    title.textContent = beat.bar + "." + beat.number + " 拍 · " + beat.label;
    const value = document.createElement("strong");
    value.textContent = beat.status === "rest"
      ? "休止"
      : noEvidence
        ? "无可靠证据"
        : beat.cents === null
          ? "未测得"
          : formatCents(beat.cents);
    button.append(title, value);
    const reasonShort = shortEvidenceReason(beat);
    if (reasonShort) {
      const reason = document.createElement("small");
      reason.className = "beat-reason";
      reason.textContent = reasonShort;
      reason.title = beat.reason ?? reasonShort;
      button.append(reason);
    }
    if (comparison) {
      const delta = document.createElement("small");
      delta.textContent = "两遍差值 " + formatCents(comparison[beat.index].difference);
      button.append(delta);
    }
    return button;
  }));
  const beat = beats[focusBeat];
  if (focusWasInside) $("beat-cards").children[focusBeat]?.focus();
  let detail = "已选 " + beat.bar + "." + beat.number + " 拍 · " +
    beat.start.toFixed(2) + "–" + beat.end.toFixed(2) + " s · " +
    (beat.targetHz === null ? "休止拍" : "目标 " + formatHz(beat.targetHz)) +
    " · 发声覆盖 " + Math.round(beat.coverage * 100) + "%";
  if (beat.status === "no-evidence" && beat.reason) detail += " · 无可靠证据：" + shortEvidenceReason(beat);
  $("selected-beat").textContent = detail;
}

function computeComparison(score, phrase, take, beats) {
  if (state.saved || !state.comparison) return null;
  const comparisonTake = phrase.takes.find(item => item.id === state.comparison);
  if (!comparisonTake || comparisonTake.id === take.id) return null;
  const other = gradeTake(signalFor(phrase, comparisonTake), score).beats;
  return compareBeats(beats, other);
}

// 当前编辑面板针对的分界（左拍下标）：已保存记录用记录里的那条；
// 练习台中用老师显式选择；否则优先该示范录音自带的拖长位置，再跟随选中拍。
function currentBoundaryAfter() {
  if (state.saved?.boundary && Number.isInteger(state.saved.boundary.after)) {
    return state.saved.boundary.after;
  }
  const count = view?.score?.length ?? 0;
  if (Number.isInteger(state.boundaryAfter) && state.boundaryAfter >= 0 && state.boundaryAfter < count - 1) {
    return state.boundaryAfter;
  }
  const hinted = view?.take?.overhang?.after;
  if (Number.isInteger(hinted) && hinted >= 0 && hinted < count - 1) return hinted;
  return Math.max(0, Math.min(state.focusBeat, count - 2));
}

function canSuggestAfter(after) {
  return Boolean(view.take.overhang && view.take.overhang.after === after);
}

function suggestedTimeFor(after) {
  const overhang = view.take.overhang;
  const from = view.score[after].end;
  if (!overhang || overhang.after !== after) return from;
  return Math.round((from + (overhang.extend ?? 0.25) + 0.01) * 1000) / 1000;
}

// 依据 state.draft / state.saved 把基础评分切换到当前拍线，并刷新所有结果视图。
function refreshEffective() {
  const { phrase, take, score, baseGrade } = view;
  if (state.saved) {
    view.beats = state.saved.beats;
    view.boundary = state.saved.boundary ?? null;
    if (view.boundary) {
      const revision = reviseBoundary({ score, grade: baseGrade, after: view.boundary.after, time: view.boundary.to });
      view.revision = revision;
      view.track = revision.displayTrack;
    } else {
      view.revision = null;
      view.track = baseGrade.track;
    }
  } else if (state.draft) {
    const revision = reviseBoundary({ score, grade: baseGrade, after: state.draft.after, time: state.draft.to });
    view.revision = revision;
    view.beats = revision.beats;
    view.track = revision.displayTrack;
    view.boundary = revision.adjustment;
  } else {
    view.revision = null;
    view.boundary = null;
    view.beats = baseGrade.beats;
    view.track = baseGrade.track;
  }
  view.comparison = computeComparison(score, phrase, take, view.beats);
  const summary = summarize(view.beats);
  $("summary").textContent = summary.within + "/" + summary.expected +
    " 个目标拍在 ±15 音分内 · " + summary.measured + " 拍测得 · " + phrase.bpm + " BPM";
  renderBeatCards();
  renderPlot();
  renderBoundaryPanel();
}

function syncBoundaryControls() {
  if (!view?.score) return;
  const select = $("boundary-select");
  const signature = view.phrase.id + "/" + view.take.id;
  if (select.dataset.built !== signature || select.options.length !== view.score.length - 1) {
    select.replaceChildren(...view.score.slice(0, -1).map((beat, index) => new Option(
      "第 " + beat.bar + "." + beat.number + " 拍 → 第 " + view.score[index + 1].bar + "." +
        view.score[index + 1].number + " 拍 · 原线 " + beat.end.toFixed(2) + " s",
      String(index)
    )));
    select.dataset.built = signature;
  }
  const after = currentBoundaryAfter();
  select.value = String(after);
  const bounds = boundaryBounds(view.score, after);
  const lineTime = view.boundary?.after === after ? view.boundary.to : bounds.original;
  const range = $("boundary-range");
  range.min = String(bounds.min);
  range.max = String(bounds.max);
  range.step = "any";
  range.value = String(lineTime);
  const number = $("boundary-number");
  number.min = String(bounds.min);
  number.max = String(bounds.max);
  number.step = "0.01";
  number.value = lineTime.toFixed(2);

  const readonly = Boolean(state.saved);
  select.disabled = readonly;
  range.disabled = readonly;
  number.disabled = readonly;
  $("boundary-reset").disabled = readonly || !state.draft;
  $("boundary-suggest").disabled = readonly || !canSuggestAfter(after);
  $("boundary-editor").dataset.readonly = String(readonly);
}

function boundaryMessage(after) {
  if (state.saved?.boundary && view.revision?.message) return view.revision.message;
  if (state.draft && view.revision?.message) return view.revision.message;
  if (canSuggestAfter(after)) {
    const overhang = view.take.overhang;
    return "本录音在这条换拍处有前音拖长：前音约唱到 " +
      (view.score[after].end + (overhang.extend ?? 0.25)).toFixed(2) +
      " s，后一拍约 " +
      (view.score[after + 1].start + (overhang.nextDelay ?? overhang.extend ?? 0.25) + 0.024).toFixed(2) +
      " s 才进入。把橙色拍线移到长音结束之后，再看相邻两拍的归属与音分。";
  }
  return "拖动滑块、数字框或图上的橙色拍线；只有这条分界两侧的两拍会按新区间重评，前后之外的拍保持原判。";
}

function renderBoundaryPanel() {
  const after = currentBoundaryAfter();
  const panel = $("boundary-pair");
  const notice = $("boundary-notice");
  const readout = $("boundary-readout");
  if (after === null || after === undefined || !view.score) {
    panel.replaceChildren();
    notice.textContent = "";
    readout.textContent = "";
    return;
  }
  syncBoundaryControls();
  const from = view.score[after].end;
  const to = view.boundary?.after === after ? view.boundary.to : from;
  const delta = to - from;
  readout.textContent = "原线 " + from.toFixed(2) + " s → 新线 " + to.toFixed(2) + " s" +
    (Math.abs(delta) > 1e-9 ? "（" + (delta > 0 ? "右移 " : "左移 ") + Math.abs(delta).toFixed(2) + " s）" : "（与原线重合）");

  panel.replaceChildren(...[after, after + 1].map(index => {
    const beat = view.beats[index];
    const before = view.baseGrade.beats[index];
    const card = document.createElement("article");
    card.className = "boundary-card";
    card.dataset.evidence = beat.status === "no-evidence" ? "none" : "ok";

    const head = document.createElement("h4");
    const name = document.createElement("span");
    name.textContent = beat.bar + "." + beat.number + " 拍 · " + beat.label +
      (index === after ? "（左）" : "（右）");
    const badge = document.createElement("span");
    if (beat.status === "rest") {
      badge.className = "boundary-status";
      badge.textContent = "休止拍";
    } else if (beat.status === "no-evidence") {
      badge.className = "boundary-status";
      badge.textContent = "无可靠证据";
    } else {
      badge.className = "boundary-cents";
      badge.dataset.tone = Math.abs(beat.cents ?? 0) <= 15 ? "ok" : "bad";
      badge.textContent = formatCents(beat.cents);
    }
    head.append(name, badge);

    const beforeLine = document.createElement("p");
    beforeLine.className = "boundary-before";
    const beforeText = before.status === "rest"
      ? "原判定：休止"
      : before.cents === null
        ? "原判定：未测得"
        : "原判定：" + formatCents(before.cents) +
          (view.boundary && Math.abs((beat.cents ?? NaN) - (before.cents ?? NaN)) > 0.05 ? " → 新判定 " + formatCents(beat.cents) : "（未改变）");
    beforeLine.textContent = beforeText;

    const meta = document.createElement("p");
    meta.className = "boundary-meta";
    meta.textContent = "区间 " + beat.start.toFixed(2) + "–" + beat.end.toFixed(2) +
      " s · 测音高帧 " + beat.voicedFrames + "/" + beat.frameCount +
      " · 覆盖 " + Math.round(beat.coverage * 100) + "%";

    card.append(head, beforeLine, meta);
    if (beat.reason) {
      const reason = document.createElement("p");
      reason.className = "boundary-reason";
      reason.textContent = beat.reason;
      card.append(reason);
    }
    return card;
  }));
  notice.textContent = boundaryMessage(after);
}

function applyBoundaryTime(rawTime) {
  if (state.saved) return;
  const after = currentBoundaryAfter();
  if (!Number.isInteger(after) || after < 0) return;
  const time = clampBoundaryTime(view.score, after, rawTime);
  const rounded = Math.round(time * 1000) / 1000;
  state.boundaryAfter = after;
  state.draft = { after, to: rounded };
  refreshEffective();
}

function resetBoundary() {
  state.draft = null;
  refreshEffective();
  const after = currentBoundaryAfter();
  const original = view.score[after].end;
  $("boundary-range").value = String(original);
  $("boundary-number").value = original.toFixed(2);
}

function playBoundarySide(side) {
  const after = currentBoundaryAfter();
  const index = after + side;
  const beat = view.beats[index];
  if (!beat) return;
  state.focusBeat = index;
  view.focusBeat = index;
  renderBeatCards();
  play(view.signal, beat.start, beat.end);
}

function renderReview() {
  const { phrase, take } = activeSelection();
  const reference = state.saved?.reference ?? state.reference;
  const focusBeat = state.focusBeat;
  const score = makeScore(phrase, reference.hz);
  const signal = signalFor(phrase, take);
  const baseGrade = gradeTake(signal, score);
  view = { phrase, take, reference, score, signal, baseGrade, focusBeat, comparison: null };
  const summary = summarize(baseGrade.beats);
  $("working-mode").textContent = state.saved ? "已保存的评分 · A4 " + formatHz(reference.hz) : "当前练习";
  $("review-title").textContent = phrase.name + " · " + take.name;
  $("summary").textContent = summary.within + "/" + summary.expected +
    " 个目标拍在 ±15 音分内 · " + summary.measured + " 拍测得 · " + phrase.bpm + " BPM";
  $("reference-value").textContent = "当前 A4 " + formatHz(state.reference.hz) +
    (state.reference.backgroundId ? " · " + state.reference.frames + " 个有效测量窗口" : " · 标准参考");
  $("compare").disabled = Boolean(state.saved);
  $("save").disabled = Boolean(state.saved);
  $("back-to-work").hidden = !state.saved;
  fillSelect($("compare"), [{ id: "", name: "关闭对照" }, ...phrase.takes.filter(item => item.id !== take.id)], state.comparison);
  refreshEffective();
}

function renderJournal() {
  const list = $("journal");
  if (!state.journal.length) {
    const empty = document.createElement("li");
    empty.textContent = "还没有保存的复听点。";
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...state.journal.map(record => {
    const item = document.createElement("li");
    const selection = catalogSelection(record.phraseId, record.takeId);
    const text = document.createElement("span");
    const boundaryTag = record.boundary
      ? " · 拍线 " + record.boundary.from.toFixed(2) + "→" + record.boundary.to.toFixed(2) + " s"
      : "";
    text.textContent = (selection ? selection.phrase.name + " · " + selection.take.name : "录音已不可用") +
      " · A4 " + formatHz(record.reference.hz) + boundaryTag +
      " · " + new Date(record.savedAt).toLocaleString("zh-CN");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "打开复听";
    button.disabled = !selection || !record.beats[record.focusBeat];
    button.addEventListener("click", () => {
      player.stop();
      state.saved = record;
      state.focusBeat = record.focusBeat;
      state.comparison = "";
      state.boundaryAfter = record.boundary?.after ?? null;
      state.draft = null;
      renderReview();
      $("play-beat").focus();
    });
    item.append(text, button);
    return item;
  }));
}

function startWorking() {
  player.stop();
  state.saved = null;
  state.focusBeat = 0;
  state.comparison = "";
  state.boundaryAfter = null;
  state.draft = null;
  renderReview();
}

function play(signal, start, end, isReference = false) {
  player.play(signal, start, end, time => markPosition(time, isReference))
    .catch(() => announce("音频输出不可用，可以重试或查看逐拍数值。"));
}

function getBackground() {
  return backgrounds.find(item => item.id === $("background").value);
}

fillSelect($("phrase"), phrases, state.phrase.id);
fillSelect($("take"), state.phrase.takes, state.take.id);
fillSelect($("background"), backgrounds.map(item => ({ ...item, name: item.label })), backgrounds[0].id);

$("phrase").addEventListener("change", event => {
  state.phrase = phrases.find(phrase => phrase.id === event.target.value);
  state.take = state.phrase.takes[0];
  fillSelect($("take"), state.phrase.takes, state.take.id);
  startWorking();
});
$("take").addEventListener("change", event => {
  state.take = state.phrase.takes.find(take => take.id === event.target.value);
  startWorking();
});
$("compare").addEventListener("change", event => {
  state.comparison = event.target.value;
  refreshEffective();
  if (state.playTime !== null) markPosition(state.playTime, false);
});
$("measure").addEventListener("click", () => {
  player.stop();
  const background = getBackground();
  const result = calibrate(backgroundSignal(background));
  if (!result) {
    announce("没有测到稳定的 A4。当前基准保持为 " + formatHz(state.reference.hz) + "。");
    return;
  }
  state.reference = { ...result, backgroundId: background.id };
  announce("校准已应用到当前练习。");
  renderReview();
});
$("reset").addEventListener("click", () => {
  player.stop();
  state.reference = initialReference;
  announce("已恢复标准参考。");
  renderReview();
});
$("hear-reference").addEventListener("click", () => play(backgroundSignal(getBackground()), 0, undefined, true));
$("play-all").addEventListener("click", () => play(view.signal, 0));
$("play-beat").addEventListener("click", () => {
  const beat = view.beats[view.focusBeat];
  play(view.signal, beat.start, beat.end);
});
$("play-guide").addEventListener("click", () => play(scoreSignal(view.beats, true), 0));
$("stop").addEventListener("click", () => player.stop());
$("beat-cards").addEventListener("click", event => {
  const button = event.target.closest("[data-beat]");
  if (!button) return;
  state.focusBeat = Number(button.dataset.beat);
  view.focusBeat = state.focusBeat;
  renderBeatCards();
  markPosition(state.playTime, false);
});
$("back-to-work").addEventListener("click", startWorking);
$("save").addEventListener("click", () => {
  const record = captureReview(view, crypto.randomUUID(), Date.now());
  try {
    state.journal = saveReview(localStorage, record);
    renderJournal();
    announce(state.draft
      ? "已保存拍线调整与相邻两拍的新判定；重开后从逐拍表复听的就是新分界下的段落。"
      : "已保存当前拍和评分。");
  } catch {
    announce("无法写入本机记录，可以下载逐拍 CSV。");
  }
});
$("download").addEventListener("click", () => {
  const record = captureReview(view, "", 0);
  const url = URL.createObjectURL(new Blob([reviewCsv(record)], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "pitchloom-" + record.takeId + ".csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---- 拍线调整控件 ----
$("boundary-select").addEventListener("change", event => {
  state.boundaryAfter = Number(event.target.value);
  state.draft = null;
  refreshEffective();
});
$("boundary-range").addEventListener("input", event => applyBoundaryTime(event.target.valueAsNumber));
$("boundary-range").addEventListener("change", event => applyBoundaryTime(event.target.valueAsNumber));
$("boundary-number").addEventListener("input", event => {
  const value = event.target.valueAsNumber;
  if (!Number.isFinite(value)) return;
  applyBoundaryTime(value);
});
$("boundary-number").addEventListener("change", event => {
  const value = event.target.valueAsNumber;
  if (Number.isFinite(value)) applyBoundaryTime(value);
  const after = currentBoundaryAfter();
  $("boundary-number").value = (view.boundary?.after === after ? view.boundary.to : view.score[after].end).toFixed(2);
});
$("boundary-reset").addEventListener("click", resetBoundary);
$("boundary-suggest").addEventListener("click", () => {
  const after = currentBoundaryAfter();
  applyBoundaryTime(suggestedTimeFor(after));
});
$("boundary-play-left").addEventListener("click", () => playBoundarySide(0));
$("boundary-play-right").addEventListener("click", () => playBoundarySide(1));

// 在音分图上直接拖动橙色拍线（点击相邻两拍范围内也可把线移到该处）。
const trace = $("trace");
let boundaryDragging = false;
function moveCanvasBoundary(clientX) {
  const after = currentBoundaryAfter();
  if (!Number.isInteger(after)) return;
  const rect = trace.getBoundingClientRect();
  const geometry = traceGeometry(trace, view.beats);
  const time = geometry.timeAt(clientX - rect.left);
  const t = clampBoundaryTime(view.score, after, time);
  $("boundary-range").value = String(t);
  state.boundaryAfter = after;
  state.draft = { after, to: Math.round(t * 1000) / 1000 };
  refreshEffective();
}
trace.addEventListener("pointerdown", event => {
  if (state.saved) return;
  const after = currentBoundaryAfter();
  if (!Number.isInteger(after)) return;
  const rect = trace.getBoundingClientRect();
  const geometry = traceGeometry(trace, view.beats);
  const px = event.clientX - rect.left;
  const time = geometry.timeAt(px);
  const lineTime = view.boundary?.after === after ? view.boundary.to : view.score[after].end;
  const nearLine = Math.abs(px - geometry.x(lineTime)) <= 18;
  const withinPair = time >= view.score[after].start && time <= view.score[after + 1].end;
  if (!nearLine && !withinPair) return;
  boundaryDragging = true;
  trace.setPointerCapture?.(event.pointerId);
  trace.style.cursor = "ew-resize";
  event.preventDefault();
  moveCanvasBoundary(event.clientX);
});
trace.addEventListener("pointermove", event => {
  if (!boundaryDragging) return;
  event.preventDefault();
  moveCanvasBoundary(event.clientX);
});
function endBoundaryDrag() {
  if (!boundaryDragging) return;
  boundaryDragging = false;
  trace.style.cursor = "";
}
trace.addEventListener("pointerup", endBoundaryDrag);
trace.addEventListener("pointercancel", endBoundaryDrag);

window.addEventListener("resize", renderPlot);

// 供本机自动化检查与进阶调用使用的只读/操作钩子（不依赖 DOM 文本）。
window.Pitchloom = {
  get view() { return view; },
  get state() { return state; },
  currentBoundaryAfter,
  selectBoundary(after) {
    state.boundaryAfter = after;
    state.draft = null;
    refreshEffective();
  },
  setBoundary(after, time) {
    state.boundaryAfter = after;
    state.draft = { after, to: time };
    refreshEffective();
    return {
      adjustment: view.boundary,
      pair: [view.beats[after], view.beats[after + 1]].map(beat => ({
        index: beat.index, status: beat.status, cents: beat.cents, reason: beat.reason,
        start: beat.start, end: beat.end, voicedFrames: beat.voicedFrames, frameCount: beat.frameCount
      }))
    };
  },
  resetBoundary,
  playBeat(index = state.focusBeat) {
    const beat = view.beats[index];
    state.focusBeat = index;
    play(view.signal, beat.start, beat.end);
    return { start: beat.start, end: beat.end };
  }
};

try {
  state.journal = readJournal(localStorage);
} catch {
  announce("本机记录暂时无法读取。");
}
renderReview();
renderJournal();
openStudio(() => ({
  title: view.phrase.name + " " + view.take.name,
  reference: view.reference,
  play: (...args) => player.play(...args),
  stop: () => player.stop(),
  sources: [
    { id: "take", title: view.phrase.name + " · " + view.take.name, signal: view.signal },
    { id: "background", title: "背景 " + getBackground().label, signal: backgroundSignal(getBackground()) },
    { id: "target", title: "原练习目标音", signal: scoreSignal(view.beats, false) },
  ],
}));
