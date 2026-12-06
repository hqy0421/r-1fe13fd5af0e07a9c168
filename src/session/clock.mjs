const clockStore = "pitchloom.focus-history.v1";

function bounded(input, first, last, label) {
  if (!Number.isInteger(input) || input < first || input > last) {
    throw new Error(label + "需在 " + first + " 到 " + last + " 之间。");
  }
  return input;
}

export function practiceClock(options, monotonic = () => performance.now()) {
  const minutes = bounded(options.minutes, 1, 45, "每轮练习分钟");
  const pause = bounded(options.pause, 1, 10, "间歇分钟");
  const repeats = bounded(options.repeats, 1, 8, "练习轮数");
  const events = [];
  let t = 0;
  for (let round = 1; round <= repeats; round++) {
    const length = 60000 * minutes;
    events.push({ round, type: "practice", start: t, end: t + length });
    t += length;
    if (round < repeats) {
      const gap = 60000 * pause;
      events.push({ round, type: "break", start: t, end: t + gap });
      t += gap;
    }
  }
  let position = 0;
  let last = null;

  function elapsed(now) {
    return Math.min(t, last === null ? position : position + Math.max(0, now - last));
  }

  function at(now = monotonic()) {
    const used = elapsed(now);
    const current = events.find(value => value.start <= used && used < value.end);
    const practiced = events.filter(value => value.type === "practice")
      .reduce((sum, value) => sum + Math.min(value.end - value.start, Math.max(0, used - value.start)), 0);
    return {
      used, current, practiced, complete: !current, running: last !== null && Boolean(current),
      remaining: current ? current.end - used : 0, total: t,
    };
  }

  return {
    at, events, minutes, repeats, pause,
    resume(now = monotonic()) { if (last === null && position < t) last = now; return at(now); },
    halt(now = monotonic()) { position = elapsed(now); last = null; return at(now); },
    advance(now = monotonic()) {
      const found = at(now);
      if (found.current?.type === "break") {
        position = found.current.end;
        if (last !== null) last = now;
      }
      return at(now);
    },
  };
}

function clean(value) {
  if (!value || typeof value.id !== "string" || !/^[a-f0-9-]{36}$/u.test(value.id) ||
    typeof value.title !== "string" || value.title.length > 60 || !value.title.trim() ||
    typeof value.ended !== "string" || !Number.isFinite(Date.parse(value.ended)) ||
    !Number.isSafeInteger(value.practiced) || value.practiced < 0 || value.practiced > 45 * 8 * 60000) {
    throw new Error("专注练习记录不完整。");
  }
  return { id: value.id, title: value.title, ended: value.ended, practiced: value.practiced,
    complete: Boolean(value.complete) };
}

export function focusShelf(storage) {
  function list() {
    const raw = storage.getItem(clockStore);
    if (!raw) return [];
    if (raw.length > 44000) throw new Error("专注练习记录超过限制。");
    const read = JSON.parse(raw);
    if (read?.version !== 1 || !Array.isArray(read.runs) || read.runs.length > 40) {
      throw new Error("无法打开专注练习记录。");
    }
    return read.runs.map(clean);
  }

  return {
    list,
    save(data) {
      const record = clean(data);
      const runs = list();
      if (!runs.some(item => item.id === record.id)) {
        storage.setItem(clockStore, JSON.stringify({ version: 1, runs: [record, ...runs].slice(0, 40) }));
      }
      return record;
    },
  };
}
