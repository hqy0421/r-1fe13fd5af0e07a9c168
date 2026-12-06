import { courseDirections, earSets, summarizeCourse } from "../score/intervals.mjs";
import { earTimbres } from "../audio/ear.mjs";

const key = "pitchloom.ear-practice.v1";
const maxRecords = 36;

function verify(data) {
  if (!data || typeof data.id !== "string" || !/^[a-z0-9-]{16,48}$/u.test(data.id) ||
    typeof data.saved !== "string" || !Number.isFinite(Date.parse(data.saved)) ||
    !Object.hasOwn(earSets, data.course?.set) || !Object.hasOwn(courseDirections, data.course?.direction) ||
    !Object.hasOwn(earTimbres, data.timbre) || !Number.isInteger(data.course.total) ||
    data.course.total < 4 || data.course.total > 20 || data.course.items?.length !== data.course.total) {
    throw new Error("这份练耳记录不完整。");
  }
  const outcome = summarizeCourse(data.course, data.answers);
  return { id: data.id, saved: data.saved, course: data.course, timbre: data.timbre, answers: data.answers, outcome };
}

export function earLog(storage) {
  function list() {
    const raw = storage.getItem(key);
    if (!raw) return [];
    if (raw.length > 180000) throw new Error("练耳记录数超出本机限制。");
    const payload = JSON.parse(raw);
    if (payload?.schema !== 1 || !Array.isArray(payload.runs) || payload.runs.length > maxRecords) {
      throw new Error("无法读取练耳记录。");
    }
    return payload.runs.map(verify);
  }

  function write(runs) {
    const payload = JSON.stringify({ schema: 1, runs: runs.map(({ outcome, ...raw }) => raw) });
    storage.setItem(key, payload);
  }

  return {
    list,
    save(record) {
      const data = verify(record);
      const saved = list();
      if (saved.some(row => row.id === data.id)) return saved;
      const changed = [data, ...saved].slice(0, maxRecords);
      write(changed);
      return changed;
    },
    remove(id) {
      const remaining = list().filter(row => row.id !== id);
      write(remaining);
      return remaining;
    },
  };
}

export function usualMistakes(history, set) {
  const faults = new Map();
  for (const log of history.filter(item => !set || item.course.set === set)) {
    for (const result of log.outcome.rows) {
      if (result.matched) continue;
      const label = result.correct + "/" + result.choice;
      const value = faults.get(label) ?? { target: result.correct, choice: result.choice, count: 0 };
      value.count++;
      faults.set(label, value);
    }
  }
  return [...faults.values()].sort((a, b) => b.count - a.count || a.target - b.target || a.choice - b.choice);
}
