// 单条拍线调整：只移动相邻两拍之间的那一条分界，用同一段原始录音重新归属
// 分析帧并重评这两拍；其余拍的判定原样保留。
//
// 约定（与 src/analysis/pitch.mjs 一致）：时轴单位为秒，分帧取窗口中心，
// 拍区间左闭右开 [start, end)。移动拍线只改变两个相邻拍的 start/end，
// 不改动 PCM、目标音或其它拍。

import { centsBetween, gradeTake, median } from "../analysis/pitch.mjs";
import { beatAt, makeScore } from "../score/phrases.mjs";
import { takeSignal } from "../signals/samples.mjs";

// 一个拍在新界线后至少需要这么多个测到音高的分析窗口，才算“有可靠证据”。
// 合成样本的正常拍有二十个以上有效帧；被界线挤成窄条的拍通常只剩衰减尾音，
// 实测音高帧为 0–2 个，此时不给音分、不拿邻拍的帧凑数。
export const MIN_RELIABLE_VOICED_FRAMES = 3;

export const BOUNDARY_STATUS = Object.freeze({
  VOICED: "voiced",
  NO_EVIDENCE: "no-evidence",
  MISSING: "missing",
  REST: "rest"
});

export function isInternalBoundary(score, after) {
  return Number.isInteger(after) && after >= 0 && after < score.length - 1;
}

// 可移动范围：不能越过相邻的两条拍线（左拍的起点、右拍的终点）。
export function boundaryBounds(score, after) {
  if (!isInternalBoundary(score, after)) {
    throw new RangeError("拍线必须位于两个相邻拍之间");
  }
  return {
    min: score[after].start,
    max: score[after + 1].end,
    original: score[after].end
  };
}

export function clampBoundaryTime(score, after, time) {
  const { min, max } = boundaryBounds(score, after);
  const value = Number(time);
  if (!Number.isFinite(value)) throw new TypeError("新界线时间必须是有限秒数");
  return Math.min(max, Math.max(min, value));
}

// 生成只替换这一条分界的新谱面：左拍 end 与右拍 start 同时改为 time。
export function shiftBoundaryScore(score, after, time) {
  const to = clampBoundaryTime(score, after, time);
  return score.map((beat, index) => {
    if (index === after) return { ...beat, end: to };
    if (index === after + 1) return { ...beat, start: to };
    return beat;
  });
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

// 依据新区间内的分析帧评定单个拍。frames 是 pitchTrack 的帧
// （{ time, hz, confidence }），音分一律相对该拍自己的目标音重算，
// 因此从邻拍移过来的帧会按接收拍的目标音重新计算误差。
export function gradeBeatInterval(beat, frames, start = beat.start, end = beat.end) {
  const inside = [];
  for (const frame of frames) {
    if (frame.time >= start && frame.time < end) inside.push(frame);
  }
  const frameCount = inside.length;
  const voicedFrames = inside.filter(frame => frame.hz !== null && frame.hz !== undefined);
  const deviations = [];
  for (const frame of voicedFrames) {
    if (beat.targetHz !== null && beat.targetHz !== undefined) {
      deviations.push(centsBetween(frame.hz, beat.targetHz));
    }
  }
  const coverage = frameCount ? voicedFrames.length / frameCount : 0;
  const base = {
    start,
    end,
    frameCount,
    voicedFrames: voicedFrames.length,
    coverage,
    cents: null,
    status: BOUNDARY_STATUS.VOICED,
    reasonCode: null,
    reason: null
  };

  if (beat.targetHz === null || beat.targetHz === undefined) {
    return { ...base, status: BOUNDARY_STATUS.REST, reason: "该拍是休止拍，没有目标音，不参与音准评定。" };
  }

  const span = round2(end - start);
  if (frameCount === 0) {
    return {
      ...base,
      status: BOUNDARY_STATUS.NO_EVIDENCE,
      reasonCode: "empty-interval",
      reason: `新界线把「${beat.bar}.${beat.number} ${beat.label}」的区间压成 ${span.toFixed(2)} 秒，区间内没有任何分析窗口，无法判定这一拍；没有借用相邻拍的声音。`
    };
  }
  if (voicedFrames.length === 0) {
    return {
      ...base,
      status: BOUNDARY_STATUS.NO_EVIDENCE,
      reasonCode: "no-pitch-frames",
      reason: `调整后的区间 ${start.toFixed(2)}–${end.toFixed(2)} s 内有 ${frameCount} 个分析窗口，但都没测到稳定音高（多为长音尾衰减或能量不足），该拍已无可靠证据；没有拿相邻拍的声音凑数。`
    };
  }
  if (voicedFrames.length < MIN_RELIABLE_VOICED_FRAMES) {
    return {
      ...base,
      cents: null,
      status: BOUNDARY_STATUS.NO_EVIDENCE,
      reasonCode: "too-few-frames",
      reason: `调整后区间只有 ${voicedFrames.length} 个测到音高的窗口（可靠评定至少需要 ${MIN_RELIABLE_VOICED_FRAMES} 个），不足以给出该拍的音分；这些帧只属于本拍新区间，不与相邻拍的声音合并补算。`
    };
  }
  return { ...base, cents: median(deviations), status: BOUNDARY_STATUS.VOICED };
}

// 统计旧线与新线之间改了归属的分析帧。
// 旧网格在 after 处的分界为 score[after].end（== score[after+1].start）。
export function movedFrames(score, frames, after, to) {
  const from = score[after].end;
  const leftIndex = after;
  const rightIndex = after + 1;
  const result = [];
  for (const frame of frames) {
    if (frame.time < score[after].start || frame.time >= score[after + 1].end) continue;
    const oldSide = frame.time < from ? leftIndex : rightIndex;
    const newSide = frame.time < to ? leftIndex : rightIndex;
    if (oldSide === newSide) continue;
    result.push({
      time: frame.time,
      hz: frame.hz ?? null,
      confidence: frame.confidence ?? 0,
      fromBeat: oldSide,
      toBeat: newSide
    });
  }
  const voiced = result.filter(frame => frame.hz !== null).length;
  const direction = to > from ? "right" : to < from ? "left" : "same";
  return {
    count: result.length,
    voiced,
    direction,
    from,
    to,
    frames: result
  };
}

function sideName(beat) {
  return `第 ${beat.bar}.${beat.number} 拍（${beat.label}）`;
}

// 按（可能已调整的）拍区间重新归属整条音高轨，并用接收拍自己的目标音
// 重算 cents。用于绘图：挪动后移到另一边的帧在图上也换颜色、换连接。
export function reattributeTrack(track, beats) {
  return track.map(frame => {
    const beat = beatAt(beats, frame.time);
    const cents = frame.hz !== null && frame.hz !== undefined && beat?.targetHz != null
      ? centsBetween(frame.hz, beat.targetHz)
      : null;
    return { ...frame, beat: beat?.index ?? null, cents };
  });
}

// 核心入口：在已有评分（或直接给 signal/score）上移动一条拍线，返回完整结果。
// options: { signal?, score, grade?, track?, after, time }
//   - grade: gradeTake(signal, score) 的结果，复用其 track 与未调整拍判定；
//   - 也可以只给 signal + score，内部现算评分；
//   - time 会被夹到合法范围。
export function reviseBoundary(options) {
  const { score, after, time } = options;
  if (!Array.isArray(score) || score.length < 2) throw new TypeError("score 必须是至少两拍的谱面");
  if (!isInternalBoundary(score, after)) {
    throw new RangeError("after 必须是左侧拍的整数下标（0 到 score.length - 2）");
  }
  const to = clampBoundaryTime(score, after, time);
  const from = score[after].end;

  let track = options.track ?? options.grade?.track ?? null;
  let baseBeats = options.grade?.beats ?? null;
  if (!track || !baseBeats) {
    if (!options.signal) throw new TypeError("需要 grade 或 signal 来取得原始录音的分析帧");
    const graded = gradeTake(options.signal, score);
    track ??= graded.track;
    baseBeats ??= graded.beats;
  }

  const adjustedScore = shiftBoundaryScore(score, after, to);
  const leftScore = adjustedScore[after];
  const rightScore = adjustedScore[after + 1];
  const leftGrade = gradeBeatInterval(leftScore, track, leftScore.start, leftScore.end);
  const rightGrade = gradeBeatInterval(rightScore, track, rightScore.start, rightScore.end);
  const transfer = movedFrames(score, track, after, to);

  // 除相邻两拍外，数组元素沿用原评分对象，判定（音分/状态/覆盖率）原样保留。
  const beats = baseBeats.slice();
  beats[after] = { ...baseBeats[after], ...leftGrade };
  beats[after + 1] = { ...baseBeats[after + 1], ...rightGrade };

  const pair = {
    [after]: { before: baseBeats[after], after: beats[after] },
    [after + 1]: { before: baseBeats[after + 1], after: beats[after + 1] }
  };

  const adjustment = {
    kind: "beat-boundary",
    after,
    boundaryIndex: after + 1,
    from,
    to,
    delta: Math.round((to - from) * 1000) / 1000
  };

  const warnings = [];
  for (const index of [after, after + 1]) {
    const beat = beats[index];
    if (beat.status === BOUNDARY_STATUS.NO_EVIDENCE && beat.reason) warnings.push(beat.reason);
  }

  let transferText = null;
  if (transfer.direction !== "same" && transfer.count > 0) {
    const movingFrom = transfer.direction === "right" ? after + 1 : after;
    const movingTo = transfer.direction === "right" ? after : after + 1;
    transferText = `新线${transfer.direction === "right" ? "右" : "左"}移 ${Math.abs(adjustment.delta).toFixed(2)} s：${transfer.count} 个分析窗口（其中 ${transfer.voiced} 个测到音高）按新归属从${sideName(score[movingFrom])}改归${sideName(score[movingTo])}；这两拍之外的拍保持原判。`;
  } else if (Math.abs(adjustment.delta) < 1e-9) {
    transferText = "拍线仍在原位：没有声音改归属，两拍维持原判定。";
  }

  return {
    adjustment,
    score: adjustedScore,
    beats,
    track,
    displayTrack: reattributeTrack(track, adjustedScore),
    after,
    affected: [after, after + 1],
    pair,
    transfer,
    warnings,
    message: [transferText, ...warnings].filter(Boolean).join(" ")
  };
}

// 兼容性别名：语义即“调整一条拍线并重评”。
export const adjustBoundary = reviseBoundary;

// 端到端便捷入口：给定乐句/录音/参考音与目标界线，直接在合成录音 PCM 上重评。
// 纯函数、不碰 DOM，供 Node 测试与其它调用方使用。
export function adjustTakeBoundary({ phrase, take, referenceHz = 440, after, time, signal }) {
  const score = makeScore(phrase, referenceHz);
  const audio = signal ?? takeSignal(phrase, take);
  return reviseBoundary({ signal: audio, score, after, time });
}

// 汇总一次调整后两拍的状态，便于 UI / 测试断言。
export function boundaryStatusSummary(result) {
  return result.affected.map(index => {
    const beat = result.beats[index];
    return {
      index,
      label: beat.label,
      bar: beat.bar,
      number: beat.number,
      start: beat.start,
      end: beat.end,
      status: beat.status,
      cents: beat.cents,
      reason: beat.reason,
      voicedFrames: beat.voicedFrames,
      frameCount: beat.frameCount
    };
  });
}
