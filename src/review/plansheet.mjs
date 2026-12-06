import { ratio } from "../session/agenda.mjs";

function escape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function grid(header, values) {
  const factory = (items, tag) => "<tr>" + items.map(cell => "<" + tag + ">" + escape(cell) + "</" + tag + ">").join("") + "</tr>";
  return "<table><thead>" + factory(header, "th") + "</thead><tbody>" +
    values.map(items => factory(items, "td")).join("") + "</tbody></table>";
}

export function planSheet(plan) {
  const counts = ratio(plan);
  const steps = plan.items.map((row, index) => [index + 1, row.title, row.kind, row.minutes, row.stage, row.note]);
  const totals = grid(["安排分钟", "已练分钟", "待复盘"], [[counts.total, counts.practiced, counts.revisit]]);
  const working = grid(["顺序", "练习事项", "类别", "分钟", "完成情况", "随记"], steps);
  const style = "body{margin:11mm;color:#2e493f;font:11pt system-ui,sans-serif}" +
    "table{border-collapse:collapse;width:100%;margin:4mm 0}" +
    "td,th{border:.22mm solid #aabdb1;padding:1.7mm 2.2mm;text-align:left}" +
    "thead{display:table-header-group}tr{break-inside:avoid}.guides p{border-bottom:1px solid #8ea399;" +
    "color:#6a7d71;padding:2mm 0;margin:7mm 0 0}";
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Pitchloom 打印计划</title><style>' +
    style + "</style><h1>" + escape(plan.title) + "</h1><p>" + escape(plan.date) + " · " +
    escape(plan.teacher || "个人练习") + "</p><h2>进度</h2>" + totals + "<h2>练习步骤</h2>" + working +
    '<div class="guides"><p>下次复盘</p><p>问题与处理</p></div></html>';
}

function dayUTC(local) {
  return Date.parse(local + "T00:00:00Z");
}

function localFromUTC(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function agendaWeek(plans, today) {
  const picked = dayUTC(today);
  const since = picked - (new Date(picked).getUTCDay() + 6) % 7 * 86400000;
  const dates = Array.from({ length: 7 }, (_, index) => localFromUTC(since + index * 86400000));
  return dates.map(date => {
    const entries = plans.filter(plan => plan.date === date);
    const totals = entries.map(ratio).reduce((sum, value) => ({
      total: sum.total + value.total, practiced: sum.practiced + value.practiced, revisit: sum.revisit + value.revisit,
    }), { total: 0, practiced: 0, revisit: 0 });
    return { date, entries, ...totals };
  });
}
