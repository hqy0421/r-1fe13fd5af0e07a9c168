import { earSignal, earTimbres } from "../audio/ear.mjs";
import { courseDirections, earSets, intervalLabels, newCourse, recordAnswer, summarizeCourse } from "../score/intervals.mjs";
import { earLog, usualMistakes } from "../session/earlog.mjs";
import { actions, button, dropdown, label, make, note, section, stat, table, textField } from "./widgets.mjs";

export function earRoom(dialog, context, storage = localStorage) {
  const library = earLog(storage);
  const configuration = make("form");
  const rack = make("section");
  const history = make("section", null, { class: "studio-card" });
  const answerPreview = make("section");
  const warning = make("p", null, { role: "status" });
  const set = dropdown(Object.entries(earSets).map(([key, value]) => [key, value.name]), "start");
  const direction = dropdown(Object.entries(courseDirections), "both");
  const timbre = dropdown(Object.entries(earTimbres), "soft");
  const total = textField("number", 6, { min: 4, max: 20, step: 1, required: true });
  const pitch = textField("number", context.reference.hz.toFixed(2), { min: 390, max: 490, step: "any", required: true });
  const submit = make("button", "开始一组", { type: "submit", class: "primary" });
  configuration.append(actions(label("练习组", set), label("方向", direction), label("音色", timbre),
    label("每组题数", total), label("A4 Hz", pitch), submit));
  section(dialog, "练耳", "听两个合成音，判断它们之间的距离，完成整组后回看经常听混的音程。");
  dialog.append(configuration, warning, rack, history, answerPreview);
  let course;
  let selection = "";
  let answers = [];
  let savedKey;
  let shown;
  let selectedTimbre;
  let auditioned = false;
  const ordinary = make("p", "先开始一组，再试听并选音程。");
  rack.append(ordinary);

  function preview(item, hz, voice, indicator, currentQuestion = false) {
    const rendered = earSignal(item, hz, voice);
    context.play(rendered, 0, rendered.duration, position => {
      if (!indicator.isConnected || !dialog.open) return;
      indicator.textContent = position === null ? "试听已结束" : "试听 " + position.toFixed(2) + " s";
      if (currentQuestion && position !== null) {
        auditioned = true;
        const confirm = rack.querySelector("[data-submit-answer]");
        if (confirm) confirm.disabled = selection === "";
      }
    }).catch(error => note(warning, error.message, true));
  }

  function rowsFrom(itemTone, record, summary) {
    const rows = summary.rows.map(row => {
      const item = record.items[row.id - 1];
      const indicator = make("span");
      const retry = button("再听", () => preview(item, record.reference, itemTone, indicator));
      return [row.id, row.played, intervalLabels[row.choice], intervalLabels[row.correct],
        row.matched ? "答对" : "听混", actions(retry, indicator)];
    });
    return table(["题序", "示例音", "所选", "实际", "结果", "试听"], rows);
  }

  function report(view, data) {
    const metrics = actions(stat("答对题数", view.right + " / " + data.course.total),
      stat("题组", earSets[data.course.set].name), stat("方向", courseDirections[data.course.direction]));
    const distribution = table(["音程", "出题次数", "答对次数", "常选成"], view.distribution.filter(row => row.asked).map(row => [
      intervalLabels[row.interval], row.asked, row.correct,
      Object.entries(row.wrong).map(([key, count]) => intervalLabels[key] + " × " + count).join("、") || "—",
    ]));
    answerPreview.replaceChildren(metrics, rowsFrom(data.timbre, data.course, view), distribution);
  }

  function finish() {
    const result = summarizeCourse(course, answers);
    const entry = { id: savedKey, saved: new Date().toISOString(), course, answers, timbre: selectedTimbre };
    const save = button("保存本组记录", () => {
      try {
        library.save(entry);
        save.disabled = true;
        showHistory();
        note(warning, "本组练耳已保存。");
      } catch (error) {
        note(warning, error.message, true);
      }
    }, "primary");
    rack.replaceChildren(save);
    report(result, entry);
    note(warning, "完成整组，可以查看每题辨听结果。");
  }

  function question() {
    if (answers.length === course.total) return finish();
    selection = "";
    auditioned = false;
    const current = course.items[answers.length];
    const options = dropdown([["", "请选择音程"], ...earSets[course.set].values.map(value => [value, intervalLabels[value]])]);
    const hear = make("span", "", { "aria-live": "polite" });
    const select = button("确认所选", () => {
      if (selection === "" || !auditioned) return;
      answers = recordAnswer(course, answers, Number(selection));
      note(warning, "");
      question();
    }, "primary");
    select.setAttribute("data-submit-answer", "");
    select.disabled = true;
    options.addEventListener("change", () => {
      selection = options.value;
      select.disabled = !auditioned || selection === "";
    });
    rack.replaceChildren(actions(stat("本组进度", current.id + " / " + course.total),
      button("试听这一题", () => preview(current, course.reference, selectedTimbre, hear, true)), hear),
      actions(label("听到的音程", options), select));
  }

  function showHistory() {
    history.replaceChildren(make("h3", "本机练耳记录"));
    try {
      const entries = library.list();
      if (!entries.length) {
        history.append(make("p", "还没有保存的练耳。"));
        return;
      }
      history.append(table(["日期", "方向", "练习组", "成绩", "操作"], entries.map(row => [
        new Date(row.saved).toLocaleString("zh-CN"), courseDirections[row.course.direction],
        earSets[row.course.set].name, row.outcome.right + " / " + row.course.total,
        actions(button("查看", () => { shown = row.id; report(row.outcome, row); }), button("删除", () => {
          if (!window.confirm("从本机移除这次练耳记录？")) return;
          try {
            library.remove(row.id);
            if (shown === row.id) answerPreview.replaceChildren();
            showHistory();
          } catch (error) { note(warning, error.message, true); }
        })),
      ])));
      const faults = usualMistakes(entries, "").slice(0, 8);
      if (faults.length) {
        const heading = make("details");
        heading.append(make("summary", "常听混的音程"), table(["实际音程", "选成", "次数"],
          faults.map(row => [intervalLabels[row.target], intervalLabels[row.choice], row.count])));
        history.append(heading);
      }
    } catch (error) {
      note(warning, error.message, true);
    }
  }

  configuration.addEventListener("submit", event => {
    event.preventDefault();
    try {
      if (course && answers.length < course.total && !window.confirm("本组尚未做完，重新开始？")) return;
      context.stop();
      course = newCourse({ set: set.value, direction: direction.value, total: total.valueAsNumber, reference: pitch.valueAsNumber });
      selectedTimbre = timbre.value;
      answers = [];
      savedKey = crypto.randomUUID();
      answerPreview.replaceChildren();
      question();
      note(warning, "新的一组已就绪。");
    } catch (error) { note(warning, error.message, true); }
  });
  showHistory();
}
