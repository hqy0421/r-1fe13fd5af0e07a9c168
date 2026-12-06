import assert from "node:assert/strict";
import { test } from "node:test";
import { makeScore, phrases } from "../src/score/phrases.mjs";
import { takeSignal } from "../src/signals/samples.mjs";
import { gradeTake } from "../src/analysis/pitch.mjs";
import { reviewCsv } from "../src/review/results.mjs";
import {
  BOUNDARY_STATUS,
  adjustTakeBoundary,
  boundaryBounds,
  boundaryStatusSummary,
  clampBoundaryTime,
  reattributeTrack,
  reviseBoundary,
  shiftBoundaryScore
} from "../src/review/boundary.mjs";
import { captureReview, readJournal, saveReview } from "../src/session/practice.mjs";

const [willow, tide] = phrases;
const dragTake = willow.takes.find(take => take.id === "willow-overhang");
const firstTake = willow.takes[0];
const AFTER = 1; // 第 2 拍（D4）与第 3 拍（E4）之间，原线 1.20 s
const GOOD_LINE = 1.51; // 越过被唱长的 D4 尾音、E4 尚未进入
const EMPTY_LINE = 1.78; // 把第 3 拍挤成只剩衰减尾音的窄条

function gradeDrag(referenceHz = 442) {
  const score = makeScore(willow, referenceHz);
  const signal = takeSignal(willow, dragTake);
  const grade = gradeTake(signal, score);
  return { score, signal, grade };
}

test("拖长前音在原拍线下污染后一拍，移线后声音改归属且两拍恢复", () => {
  const { score, grade } = gradeDrag();
  const original = grade.beats[AFTER + 1];
  assert.equal(original.status, "voiced");
  // D4 长音尾（相对 E4 目标约 -200 音分）占据第 3 拍区间，中位数严重偏低。
  assert.ok(original.cents < -150, "原线第 3 拍应被长音尾污染，实际 " + original.cents);

  const result = reviseBoundary({ score, grade, after: AFTER, time: GOOD_LINE });
  const [left, right] = boundaryStatusSummary(result);
  assert.equal(left.index, AFTER);
  assert.equal(right.index, AFTER + 1);
  assert.equal(left.status, BOUNDARY_STATUS.VOICED);
  assert.equal(right.status, BOUNDARY_STATUS.VOICED);
  // 左拍重新包含完整 D4 长音，仍接近其设定偏移 -18¢；右拍只剩延迟进入的 E4（设定 +12¢）。
  assert.ok(Math.abs(left.cents - (-18)) < 6, "左拍应回到 D4 自身音准，实际 " + left.cents);
  assert.ok(Math.abs(right.cents - 12) < 8, "右拍应恢复 E4 音准，实际 " + right.cents);
  assert.ok(left.start === 0.6 && Math.abs(left.end - GOOD_LINE) < 1e-9);
  assert.ok(Math.abs(right.start - GOOD_LINE) < 1e-9 && Math.abs(right.end - score[AFTER + 1].end) < 1e-12);

  // 确实有帧从右拍改归左拍，且统计方向/数量自洽。
  assert.equal(result.transfer.direction, "right");
  assert.ok(result.transfer.count > 10);
  assert.ok(result.transfer.voiced > 0);
  for (const moved of result.transfer.frames) {
    assert.equal(moved.fromBeat, AFTER + 1);
    assert.equal(moved.toBeat, AFTER);
    assert.ok(moved.time >= 1.2 && moved.time < GOOD_LINE);
  }
  assert.match(result.message, /改归/);
});

test("移线后两拍之外的拍保持原判：对象与数值都不变", () => {
  const { score, grade } = gradeDrag();
  const result = reviseBoundary({ score, grade, after: AFTER, time: GOOD_LINE });
  for (const index of [0, 3, 4, 5, 6, 7]) {
    assert.equal(result.beats[index], grade.beats[index], "拍 " + index + " 应沿用原评分对象");
    assert.deepEqual(
      { cents: result.beats[index].cents, status: result.beats[index].status, coverage: result.beats[index].coverage },
      { cents: grade.beats[index].cents, status: grade.beats[index].status, coverage: grade.beats[index].coverage }
    );
  }
  // 未调整时全部拍与原评分一致。
  const same = reviseBoundary({ score, grade, after: AFTER, time: score[AFTER].end });
  assert.equal(same.transfer.count, 0);
  assert.equal(same.beats[AFTER].cents, grade.beats[AFTER].cents);
  assert.equal(same.beats[AFTER + 1].cents, grade.beats[AFTER + 1].cents);
});

test("新界线让一拍失去可靠证据时给出状态和原因，且不拿邻拍声音凑数", () => {
  const { score, grade } = gradeDrag();
  const result = reviseBoundary({ score, grade, after: AFTER, time: EMPTY_LINE });
  const right = result.beats[AFTER + 1];
  const left = result.beats[AFTER];
  assert.equal(right.status, BOUNDARY_STATUS.NO_EVIDENCE);
  assert.equal(right.cents, null);
  assert.ok(right.reason && right.reason.length > 10);
  assert.match(right.reason, /可靠证据|稳定音高|分析窗口/);
  assert.match(right.reason, /相邻拍|邻拍/);
  assert.ok(right.voicedFrames < 3, "窄条里不应有足够可靠帧，实际 " + right.voicedFrames);
  // 左拍仍独立评定为 D4，没有把它的帧搬进右拍。
  assert.equal(left.status, BOUNDARY_STATUS.VOICED);
  assert.ok(Math.abs(left.cents - (-14)) < 8, "左拍仍应是 D4，实际 " + left.cents);
  // 右拍区间内的帧计数只来自新窄区间；迁移统计里没有任何帧改归右拍。
  assert.ok(right.frameCount <= 3);
  assert.equal(result.transfer.direction, "right");
  assert.ok(result.transfer.frames.every(frame => frame.toBeat === AFTER));
  assert.ok(result.warnings.length >= 1);
  assert.match(result.message, /无可靠证据|稳定音高|分析窗口/);

  const summary = boundaryStatusSummary(result).find(row => row.index === AFTER + 1);
  assert.equal(summary.status, "no-evidence");
  assert.equal(summary.cents, null);
});

test("过短区间（界线贴到邻线）产生空区间证据状态而不是抛错或借帧", () => {
  const { score, grade } = gradeDrag();
  const collapsed = reviseBoundary({ score, grade, after: AFTER, time: score[AFTER].start });
  const left = collapsed.beats[AFTER];
  assert.equal(left.status, BOUNDARY_STATUS.NO_EVIDENCE);
  assert.equal(left.cents, null);
  assert.equal(left.reasonCode, "empty-interval");
  assert.match(left.reason, /没有任何分析窗口/);
});

test("边界时间被夹到合法范围，非法 after/时间报错", () => {
  const score = makeScore(willow, 442);
  const bounds = boundaryBounds(score, 1);
  assert.equal(bounds.min, score[1].start);
  assert.equal(bounds.max, score[2].end);
  assert.equal(bounds.original, score[1].end);
  assert.ok(Math.abs(clampBoundaryTime(score, 1, 99) - score[2].end) < 1e-12);
  assert.equal(clampBoundaryTime(score, 1, -9), score[1].start);
  assert.equal(clampBoundaryTime(score, 1, "1.5"), 1.5);
  assert.throws(() => boundaryBounds(score, 7), /相邻拍/);
  assert.throws(() => reviseBoundary({ score, after: 8, time: 1 }), /after/);
  assert.throws(() => reviseBoundary({ score, after: 1, time: Number.NaN, signal: takeSignal(willow, firstTake) }), /有限/);
  const shifted = shiftBoundaryScore(score, 1, 1.5);
  assert.equal(shifted[1].end, 1.5);
  assert.equal(shifted[2].start, 1.5);
  assert.equal(shifted[0].end, 0.6);
  assert.ok(Math.abs(shifted[7].end - score[7].end) < 1e-12);
});

test("便捷入口 adjustTakeBoundary 与给 grade 的核心入口结果一致", () => {
  const viaHelper = adjustTakeBoundary({ phrase: willow, take: dragTake, referenceHz: 442, after: AFTER, time: GOOD_LINE });
  const { score, grade } = gradeDrag();
  const viaCore = reviseBoundary({ score, grade, after: AFTER, time: GOOD_LINE });
  assert.equal(viaHelper.beats[AFTER + 1].cents, viaCore.beats[AFTER + 1].cents);
  assert.equal(viaHelper.beats[AFTER].cents, viaCore.beats[AFTER].cents);
  assert.equal(viaHelper.adjustment.to, GOOD_LINE);
});

test("重归属音高轨按接收拍目标重算 cents，供绘图反映新分界", () => {
  const { score, grade } = gradeDrag();
  const result = reviseBoundary({ score, grade, after: AFTER, time: GOOD_LINE });
  const display = result.displayTrack;
  assert.equal(display.length, grade.track.length);
  // 找到一个被移到左拍的帧：旧归属是第 3 拍（E4 目标），新归属是第 2 拍（D4 目标）。
  const movedFrame = display.find((frame, i) =>
    grade.track[i].beat === AFTER + 1 && frame.beat === AFTER && frame.hz !== null);
  assert.ok(movedFrame, "应存在改归属的有声帧");
  const expectedLeft = 1200 * Math.log2(movedFrame.hz / score[AFTER].targetHz);
  assert.ok(Math.abs(movedFrame.cents - expectedLeft) < 1e-9);
  // 直接用 reattributeTrack 对持久化后的调整拍数组也能重建显示轨。
  const again = reattributeTrack(grade.track, result.beats);
  assert.equal(again.find(frame => frame.time === movedFrame.time).beat, AFTER);
});

test("拍线调整随复听记录保存重开：区间、状态、原因与 CSV 列都往返", () => {
  const { phrase } = { phrase: willow };
  const take = dragTake;
  const reference = { hz: 442, backgroundId: "room", frames: 57 };
  const { score, grade } = gradeDrag(442);
  const result = reviseBoundary({ score, grade, after: AFTER, time: EMPTY_LINE });
  const record = captureReview(
    { phrase, take, reference, focusBeat: AFTER + 1, beats: result.beats, boundary: result.adjustment },
    "boundary-one", 1234
  );
  const map = new Map();
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  saveReview(storage, record);
  const [saved] = readJournal(storage);
  assert.equal(saved.boundary.after, AFTER);
  assert.equal(saved.boundary.from, 1.2);
  assert.equal(saved.boundary.to, EMPTY_LINE);
  assert.equal(saved.beats[AFTER + 1].start, EMPTY_LINE);
  assert.equal(saved.beats[AFTER + 1].status, "no-evidence");
  assert.ok(saved.beats[AFTER + 1].reason);
  // 复听区间正是新分界下的那段（右拍窄条），而不是旧的 1.20–1.80。
  assert.equal(saved.beats[AFTER + 1].start, EMPTY_LINE);
  assert.ok(Math.abs(saved.beats[AFTER + 1].end - score[AFTER + 1].end) < 1e-12);

  const csv = reviewCsv(saved).trimEnd().split("\r\n");
  const header = csv[0].split(",");
  assert.ok(header.includes("boundary"));
  assert.ok(header.includes("reason"));
  const rightRow = csv[AFTER + 2].split(","); // 表头 + 拍 1..n；拍 index2 是第 3 行数据
  assert.equal(rightRow[0], "willow");
  assert.equal(rightRow[3], "3");
  assert.match(rightRow[10], /^$/); // cents 留空
  assert.equal(rightRow[11], "no-evidence");
  assert.equal(rightRow[13], "after-beat-2");
  assert.equal(rightRow[14], "1.2000");
  assert.equal(rightRow[15], EMPTY_LINE.toFixed(4));
  assert.ok(rightRow[16].length > 0);

  // 没有拍线调整的旧形态记录导出的 CSV 仍是原来的 13 列。
  const plain = captureReview({ phrase: willow, take: firstTake, reference: { hz: 440 }, focusBeat: 1, beats: gradeTake(takeSignal(willow, firstTake), makeScore(willow, 440)).beats }, "plain", 1);
  const plainCsv = reviewCsv(plain).trimEnd().split("\r\n");
  assert.equal(plainCsv[0].split(",").length, 13);
  assert.equal(plainCsv[1].split(",").length, 13);
});

test("readJournal 接受无 boundary 的旧记录并拒绝损坏的 boundary", () => {
  const map = new Map();
  const storage = { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
  const oldRecord = {
    id: "old", savedAt: 1, phraseId: "willow", takeId: "willow-first",
    reference: { hz: 442 }, focusBeat: 0,
    beats: [{ index: 0, bar: 1, number: 1, start: 0, end: 0.6, coverage: 1, targetHz: 261.6, cents: 1, status: "voiced" }]
  };
  map.set("pitchloom.reviews.v1", JSON.stringify([oldRecord]));
  assert.equal(readJournal(storage)[0].boundary, undefined);

  const bad = { ...oldRecord, boundary: { kind: "beat-boundary", after: -1, from: 1, to: 2 } };
  map.set("pitchloom.reviews.v1", JSON.stringify([bad]));
  assert.throws(() => readJournal(storage), /格式无法读取/);
});

test("低潮乐句的分界调整同样只影响相邻拍，休止拍保持休止", () => {
  const score = makeScore(tide, 438);
  const signal = takeSignal(tide, tide.takes[1]);
  const grade = gradeTake(signal, score);
  const result = reviseBoundary({ score, grade, after: 3, time: score[3].end + 0.1 });
  // after=3 是第 4 拍（D4，有音）与第 5 拍（index4，休止）之间的线。
  assert.equal(result.beats[4].status, "rest");
  assert.equal(result.beats[4].cents, null);
  assert.equal(result.beats[4].start, score[3].end + 0.1);
  assert.equal(result.beats[3].end, score[3].end + 0.1);
  assert.ok(result.beats[3].cents !== null);
  assert.equal(result.beats[0], grade.beats[0]);
});
