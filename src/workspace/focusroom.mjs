import { focusShelf, practiceClock } from "../session/clock.mjs";
import { actions, button, label, make, note, section, stat, table, textField } from "./widgets.mjs";

function number(value, low, high) {
  return textField("number", value, { min: low, max: high, step: 1, required: true });
}

function timeLabel(ms, ceil = false) {
  const seconds = (ceil ? Math.ceil : Math.floor)(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes + ":" + (seconds % 60).toString().padStart(2, "0");
}

export function focusRoom(dialog, context, storage = localStorage) {
  const shelf = focusShelf(storage);
  const title = textField("text", context.title, { required: true, maxlength: 60 });
  const minutes = number(5, 1, 45);
  const pause = number(2, 1, 10);
  const repeats = number(3, 1, 8);
  const notices = make("p", null, { role: "status" });
  const readout = make("div");
  const history = make("section", null, { class: "studio-card" });
  const timeline = make("div");
  const position = make("progress", null, { "aria-label": "全程进度", value: 0, max: 100 });
  const start = make("button", "开始计时", { type: "submit", class: "primary" });
  const toggle = button("暂停", halt);
  const skip = button("结束本段间歇", advance);
  const archive = button("保存当前计时", store);
  const config = make("form");
  let active;
  let timer;
  let id;
  let titleValue;
  let recorded;
  toggle.disabled = skip.disabled = archive.disabled = true;
  config.append(actions(label("本轮计划", title), label("每轮分钟", minutes), label("间歇分钟", pause),
    label("轮数", repeats), start), actions(toggle, skip, archive));
  section(dialog, "专注练习计时", "给一段练习分配若干轮，中间用计时提醒留出间歇。可随时暂停。");
  dialog.append(config, notices, readout, position, timeline, history);

  function update() {
    if (!active || !position.isConnected) return;
    const info = active.at();
    position.value = info.used / info.total * 100;
    const now = info.current;
    readout.replaceChildren(actions(stat("当前轮次", info.complete ? "已结束" : now.round + " / " + active.repeats),
      stat("状态", info.complete ? "已完成" : now.type === "practice" ? (info.running ? "练习中" : "练习暂停") :
        info.running ? "间歇中" : "间歇暂停"),
      stat("当前阶段剩余", timeLabel(info.remaining, true)), stat("实际练习", timeLabel(info.practiced))));
    toggle.textContent = info.running ? "暂停" : "继续计时";
    toggle.disabled = info.complete;
    skip.disabled = now?.type !== "break";
    archive.disabled = info.practiced < 1000 || recorded;
    for (const entry of timeline.querySelectorAll("[data-step]")) {
      entry.dataset.current = String(active.events[Number(entry.dataset.step)] === now);
    }
    if (info.complete) {
      clearInterval(timer);
      note(notices, "全部练习结束。");
    }
  }

  function stages() {
    timeline.replaceChildren(table(["轮次", "阶段", "计划开始", "计划结束"], active.events.map((step, index) => [
      step.round, make("span", step.type === "practice" ? "练习" : "间歇", { "data-step": index }),
      timeLabel(step.start), timeLabel(step.end),
    ])));
  }

  function halt() {
    if (!active) return;
    if (active.at().running) active.halt();
    else active.resume();
    update();
  }

  function advance() {
    if (active) active.advance();
    update();
  }

  function store() {
    if (!active || recorded) return;
    try {
      const measured = active.halt();
      shelf.save({ id, title: titleValue, ended: new Date().toISOString(),
        practiced: Math.round(measured.practiced), complete: measured.complete });
      recorded = true;
      update();
      show();
      note(notices, "已保存这次记录。");
    } catch (error) { note(notices, error.message, true); }
  }

  function show() {
    history.replaceChildren(make("h3", "最近专注记录"));
    try {
      const values = shelf.list();
      const rows = values.map(row => [row.title, new Date(row.ended).toLocaleString("zh-CN"),
        timeLabel(row.practiced), row.complete ? "完成" : "提前结束"]);
      history.append(rows.length ? table(["名称", "保存时间", "实练分钟", "进度"], rows) : make("p", "还没有保存的计时。"));
    } catch (error) { note(notices, error.message, true); }
  }

  config.addEventListener("submit", event => {
    event.preventDefault();
    try {
      if (active && !active.at().complete && !window.confirm("当前计时尚未结束，重新开始？")) return;
      clearInterval(timer);
      const name = title.value.trim();
      if (!name) throw new Error("给本轮练习填一个名称。");
      active = practiceClock({ minutes: minutes.valueAsNumber, pause: pause.valueAsNumber, repeats: repeats.valueAsNumber });
      titleValue = name;
      id = crypto.randomUUID();
      recorded = false;
      active.resume();
      stages();
      update();
      note(notices, "开始本轮练习。");
      timer = setInterval(update, 200);
    } catch (error) { note(notices, error.message, true); }
  });
  dialog.addEventListener("close", function clean() {
    if (dialog.open && position.isConnected) return;
    dialog.removeEventListener("close", clean);
    if (active) active.halt();
    clearInterval(timer);
  });
  show();
}
