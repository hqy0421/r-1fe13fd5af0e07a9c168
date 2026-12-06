import { addExercise, agendaShelf, beginAgenda, changeAgenda, changeExercise, exportAgenda, importAgenda,
  kinds, ratio, stages } from "../session/agenda.mjs";
import { agendaWeek, planSheet } from "../review/plansheet.mjs";
import { actions, button, dropdown, label, localDate, make, note, download, section, stat, table,
  textField } from "./widgets.mjs";

function editPlan(data, action) {
  const title = textField("text", data?.title, { maxlength: 75, required: true });
  const date = textField("date", data?.date ?? localDate(), { required: true });
  const teacher = textField("text", data?.teacher, { maxlength: 45 });
  const form = make("form");
  form.append(actions(label("计划名称", title), label("练习日期", date), label("老师或搭档", teacher),
    make("button", data ? "更新计划" : "新建计划", { type: "submit", class: "primary" })));
  form.addEventListener("submit", event => {
    event.preventDefault();
    action({ title: title.value, date: date.value, teacher: teacher.value });
  });
  return form;
}

function editLine(action) {
  const title = textField("text", "", { maxlength: 65, required: true });
  const kind = dropdown(kinds.map(name => [name, name]));
  const minutes = textField("number", 5, { min: 1, max: 60, step: 1, required: true });
  const description = textField("text", "", { maxlength: 140 });
  const row = make("form");
  row.append(actions(label("事项", title), label("类别", kind), label("计划分钟", minutes), label("随记", description),
    make("button", "添加到这次计划", { type: "submit" })));
  row.addEventListener("submit", event => {
    event.preventDefault();
    action({ title: title.value, kind: kind.value, minutes: minutes.valueAsNumber, note: description.value });
  });
  return row;
}

function weeklyFigure(entries) {
  const view = make("div", null, { class: "practice-week", role: "list", "aria-label": "本周计划和实练分钟" });
  const factor = Math.max(1, ...entries.map(item => item.total));
  for (const day of entries) {
    const description = day.date + "，实练 " + day.practiced + " 分钟，计划 " + day.total + " 分钟";
    const tile = make("div", null, { role: "listitem", "aria-label": description, title: description });
    const bars = make("div", null, { class: "week-bars", "aria-hidden": "true" });
    const planned = make("span", null, { class: "week-planned" });
    const done = make("span", null, { class: "week-done" });
    planned.style.height = (100 * day.total / factor) + "%";
    done.style.height = (100 * day.practiced / factor) + "%";
    bars.append(planned, done);
    tile.append(bars, make("span", day.date.slice(5)));
    view.append(tile);
  }
  return view;
}

export function planRoom(dialog, context, storage = localStorage) {
  const shelf = agendaShelf(storage);
  const filter = dropdown([["all", "全部日期"], ["today", "当天"], ["future", "当天及之后"], ["prior", "更早"]]);
  const search = textField("search", "", { placeholder: "计划或练习事项", maxlength: 80 });
  const list = make("section");
  const week = make("details", null, { class: "studio-card" });
  const editor = make("section", null, { class: "studio-card" });
  const file = textField("file", "", { accept: ".json,application/json" });
  const message = make("p", null, { role: "status" });
  const notice = text => note(message, text);
  section(dialog, "练习计划本", "按日期安排练习，把练过和待复盘的事项分开记。");
  dialog.append(actions(label("检索计划", search), label("日期范围", filter), button("新建", fresh),
    label("导入练习计划", file)), message, list, week, editor);
  let opened;

  function repaint() {
    try {
      const today = localDate();
      const text = search.value.trim().toLocaleLowerCase();
      const plans = shelf.list();
      const rows = plans.filter(row => {
        if (filter.value === "today" && row.date !== today || filter.value === "prior" && row.date >= today ||
          filter.value === "future" && row.date < today) return false;
        const payload = row.title + " " + row.teacher + " " + row.items.map(item => item.title).join(" ");
        return !text || payload.toLocaleLowerCase().includes(text);
      });
      list.replaceChildren(rows.length ? table(["计划", "日期", "搭档", "已练/计划分钟", "待复盘"], rows.map(row => {
        const counts = ratio(row);
        return [button(row.title, () => { opened = row; show(); }), row.date, row.teacher || "—",
          counts.practiced + " / " + counts.total, counts.revisit];
      })) : make("p", "暂时没有符合条件的计划。"));
      const counts = agendaWeek(plans, today);
      week.replaceChildren(make("summary", "本周练习一览"), weeklyFigure(counts),
        table(["日期", "计划", "已练 / 安排分钟", "待复盘"], counts.map(day => [
          day.date, day.entries.length ? actions(...day.entries.map(plan => button(plan.title, () => {
            opened = plan;
            show();
          }))) : "—", day.practiced + " / " + day.total, day.revisit,
        ])));
    } catch (error) {
      note(message, error.message, true);
    }
  }

  function mutate(write, text) {
    try {
      opened = write();
      repaint();
      show();
      notice(text);
    } catch (error) {
      note(message, error.message, true);
    }
  }

  function fresh() {
    opened = null;
    show();
    notice("");
  }

  function reorder(row, index, direction) {
    const items = opened.items.slice();
    const another = index + direction;
    [items[index], items[another]] = [items[another], row];
    mutate(() => shelf.edit(opened, changeAgenda(opened, { items })), "已更新练习顺序。");
  }

  function line(row, index) {
    const stage = dropdown(stages.map(name => [name, name]), row.stage);
    stage.setAttribute("aria-label", row.title + " 练习状态");
    const detail = textField("text", row.note, { maxlength: 140, "aria-label": row.title + " 随记" });
    const form = make("form", null, { class: "studio-inline" });
    form.append(stage, detail, make("button", "登记", { type: "submit" }));
    form.addEventListener("submit", event => {
      event.preventDefault();
      mutate(() => shelf.edit(opened, changeExercise(opened, row.id, { stage: stage.value, note: detail.value })), "已登记练习进度。");
    });
    const up = button("前移", () => reorder(row, index, -1));
    const down = button("后移", () => reorder(row, index, 1));
    up.disabled = index === 0;
    down.disabled = index === opened.items.length - 1;
    const remove = button("移出", () => {
      if (!window.confirm("从这张计划移出“" + row.title + "”？")) return;
      const items = opened.items.filter(current => current.id !== row.id);
      mutate(() => shelf.edit(opened, changeAgenda(opened, { items })), "已移出事项。");
    });
    return [index + 1, row.title, row.kind, row.minutes, form, actions(up, down, remove)];
  }

  function show() {
    editor.replaceChildren(make("h3", opened?.title ?? "建立练习计划"), editPlan(opened, data => {
      if (opened) mutate(() => shelf.edit(opened, changeAgenda(opened, data)), "已保存计划。");
      else mutate(() => shelf.add(beginAgenda(data)), "已建立计划。");
    }));
    if (!opened) return;
    const totals = ratio(opened);
    editor.append(actions(stat("安排分钟", totals.total), stat("已练分钟", totals.practiced), stat("待复盘事项", totals.revisit)));
    if (opened.items.length) editor.append(table(["顺序", "练习事项", "分类", "分钟", "状态与备注", "操作"], opened.items.map(line)));
    else editor.append(make("p", "给这次练习加一点具体安排。"));
    editor.append(editLine(data => {
      mutate(() => shelf.edit(opened, addExercise(opened, data)), "已加入下一项练习。");
    }), actions(button("下载这次计划", () => download(exportAgenda(opened),
      "application/json", "pitchloom-practice-plan.json")), button("下载打印计划", () => {
      download(planSheet(opened), "text/html", "pitchloom-practice-plan.html");
    }), button("移出计划", () => {
      if (!window.confirm("从本机移出这张计划及其中的事项？")) return;
      mutate(() => { shelf.remove(opened); return null; }, "已移出计划。");
    })));
  }

  let reading = 0;
  file.addEventListener("change", async () => {
    const selected = file.files[0];
    const sequence = ++reading;
    file.value = "";
    if (!selected) return;
    try {
      if (selected.size > 32000) throw new Error("请选择一份 32 KB 内的练习计划。");
      const raw = await selected.text();
      if (reading !== sequence || !file.isConnected || !dialog.open) return;
      mutate(() => shelf.add(importAgenda(raw)), "已导入为一张新计划。");
    } catch (error) {
      if (reading === sequence && file.isConnected) note(message, error.message, true);
    }
  });
  filter.addEventListener("change", repaint);
  search.addEventListener("input", repaint);
  repaint();
  fresh();
}
