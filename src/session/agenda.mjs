const storageKey = "pitchloom.practice-plans.v1";
const maxPlans = 16;
const stages = ["待练", "练过", "待复盘"];
const kinds = ["热身", "练耳", "音准", "复听", "自选"];
export { stages, kinds };

function name(input, description, limit, allowedEmpty = false) {
  if (typeof input !== "string" || input.length > limit || !allowedEmpty && !input.trim() ||
    /[\u0000-\u001f]/u.test(input)) throw new Error(description + "需要一行文字，最多 " + limit + " 字。");
  return input.trim();
}

function date(input) {
  if (typeof input !== "string" || !/^\d{4}-\d\d-\d\d$/u.test(input)) throw new Error("请选择有效练习日期。");
  const when = new Date(input + "T00:00:00Z");
  if (!Number.isFinite(when.valueOf()) || when.toISOString().slice(0, 10) !== input) throw new Error("日期不存在。");
  return input;
}

function key() {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(10))].map(x => x.toString(16).padStart(2, "0")).join("");
}

function item(input) {
  if (!input || !/^[a-f0-9]{20}$/u.test(input.id) ||
    !Number.isInteger(input.minutes) || input.minutes < 1 || input.minutes > 60 ||
    !kinds.includes(input.kind) || !stages.includes(input.stage)) {
    throw new Error("练习事项需要类别、状态和 1–60 分钟的时长。");
  }
  return { id: input.id, title: name(input.title, "练习事项名称", 65), minutes: input.minutes,
    kind: input.kind, stage: input.stage, note: name(input.note ?? "", "练习备注", 140, true) };
}

function clean(input) {
  if (!input || !/^[a-f0-9]{20}$/u.test(input.id) || !Number.isSafeInteger(input.version) ||
    input.version < 1 || !Array.isArray(input.items) || input.items.length > 16) throw new Error("不支持这个练习计划。");
  const items = input.items.map(item);
  if (new Set(items.map(row => row.id)).size !== items.length) throw new Error("练习事项编号重复。");
  return { id: input.id, version: input.version, title: name(input.title, "计划名", 75),
    date: date(input.date), teacher: name(input.teacher ?? "", "老师或搭档", 45, true), items };
}

export function beginAgenda(draft) {
  return clean({ ...draft, id: key(), version: 1, items: [] });
}

export function importAgenda(text) {
  if (typeof text !== "string" || text.length > 32000) throw new Error("请选择一份 32 KB 内的练习计划。");
  let payload;
  try {
    payload = JSON.parse(text.replace(/^\uFEFF/u, ""));
  } catch {
    throw new Error("练习计划不是有效的 JSON。");
  }
  if (payload?.format !== "pitchloom-practice-plan" || payload.schema !== 1) {
    throw new Error("文件不是受支持的 Pitchloom 练习计划。");
  }
  const original = clean(payload.plan);
  const next = { ...original, id: key(), version: 1 };
  return clean({ ...next, items: original.items.map(row => ({ ...row, id: key() })) });
}

export function exportAgenda(plan) {
  return JSON.stringify({ format: "pitchloom-practice-plan", schema: 1, plan: clean(plan) }, null, 2) + "\n";
}

export function changeAgenda(plan, change) {
  return clean({ ...plan, ...change, id: plan.id, version: plan.version + 1 });
}

export function addExercise(plan, options) {
  return changeAgenda(plan, { items: [...plan.items, item({ ...options, id: key(), stage: "待练" })] });
}

export function changeExercise(plan, id, values) {
  if (!plan.items.some(row => row.id === id)) throw new Error("找不到该事项。");
  return changeAgenda(plan, { items: plan.items.map(row => row.id === id ? item({ ...row, ...values, id }) : row) });
}

export function ratio(plan) {
  return plan.items.reduce((done, part) => ({
    total: done.total + part.minutes,
    practiced: done.practiced + (part.stage === "待练" ? 0 : part.minutes),
    revisit: done.revisit + (part.stage === "待复盘" ? 1 : 0),
  }), { total: 0, practiced: 0, revisit: 0 });
}

export function agendaShelf(storage) {
  function list() {
    const raw = storage.getItem(storageKey);
    if (!raw) return [];
    if (raw.length > 140000) throw new Error("练习计划超出存储限制。");
    const payload = JSON.parse(raw);
    if (payload?.version !== 1 || !Array.isArray(payload.plans) || payload.plans.length > maxPlans) {
      throw new Error("无法读取练习计划。");
    }
    const plans = payload.plans.map(clean);
    if (new Set(plans.map(plan => plan.id)).size !== plans.length) throw new Error("练习计划编号重复。");
    return plans.sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
  }

  function write(plans) {
    const payload = JSON.stringify({ version: 1, plans });
    if (plans.length > maxPlans || payload.length > 140000) throw new Error("计划本已满，可导出并移出旧计划。");
    storage.setItem(storageKey, payload);
  }

  function active(all, current) {
    const before = all.find(row => row.id === current.id);
    if (!before || before.version !== current.version) throw new Error("另一窗口更新了计划，请重开。");
  }

  return {
    list,
    add(candidate) {
      const entry = clean(candidate);
      const all = list();
      if (all.some(row => row.id === entry.id)) throw new Error("同一个计划不能创建两次。");
      write([...all, entry]);
      return entry;
    },
    edit(current, candidate) {
      const after = clean(candidate);
      const all = list();
      active(all, current);
      if (after.id !== current.id || after.version !== current.version + 1) throw new Error("计划的修订号无效。");
      write(all.map(plan => plan.id === current.id ? after : plan));
      return after;
    },
    remove(current) {
      const all = list();
      active(all, current);
      write(all.filter(plan => plan.id !== current.id));
    },
  };
}
