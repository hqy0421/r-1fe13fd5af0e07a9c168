import { phrases } from "../score/phrases.mjs";

export const initialReference = Object.freeze({ hz: 440, backgroundId: null, frames: 0 });
export const recordsKey = "pitchloom.reviews.v1";

export function catalogSelection(phraseId, takeId) {
  const phrase = phrases.find(item => item.id === phraseId);
  const take = phrase?.takes.find(item => item.id === takeId);
  return take ? { phrase, take } : null;
}

export function captureReview({ phrase, take, reference, focusBeat, beats, boundary = null }, id, savedAt) {
  return {
    id,
    savedAt,
    phraseId: phrase.id,
    takeId: take.id,
    reference: { ...reference },
    focusBeat,
    // 单条拍线调整结果：{ kind, after, boundaryIndex, from, to, delta } 或 null。
    // beats 中相邻两拍已带新的 start/end、status 与 reason，重开后复听直接用这些区间。
    boundary: boundary ? { ...boundary } : null,
    beats: beats.map(beat => ({ ...beat }))
  };
}

export function readJournal(storage) {
  const raw = storage.getItem(recordsKey);
  if (raw === null) return [];
  const entries = JSON.parse(raw);
  const validBeat = beat => beat && Number.isInteger(beat.index) &&
    ["start", "end", "coverage"].every(key => Number.isFinite(beat[key])) &&
    ["targetHz", "cents"].every(key => beat[key] === null || Number.isFinite(beat[key]));
  const validBoundary = (boundary, beatCount) => boundary === null || boundary === undefined || (boundary &&
    boundary.kind === "beat-boundary" && Number.isInteger(boundary.after) && boundary.after >= 0 &&
    boundary.after + 1 < beatCount &&
    Number.isFinite(boundary.from) && Number.isFinite(boundary.to));
  const valid = record => record && typeof record.id === "string" &&
    Number.isFinite(record.savedAt) && Number.isFinite(record.reference?.hz) &&
    record.reference.hz > 0 && Number.isInteger(record.focusBeat) &&
    Array.isArray(record.beats) && record.beats.length > 0 && record.beats.every(validBeat) &&
    validBoundary(record.boundary, record.beats.length);
  if (!Array.isArray(entries) || !entries.every(valid)) {
    throw new Error("本机记录格式无法读取");
  }
  return entries;
}

export function saveReview(storage, record) {
  const next = [record, ...readJournal(storage)];
  storage.setItem(recordsKey, JSON.stringify(next));
  return next;
}
