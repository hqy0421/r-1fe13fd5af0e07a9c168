function escape(label) {
  return String(label).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function columns(duties) {
  return duties.map(row => "<tr><td>" + row.sequence + "</td><td>" + escape(row.name) + "</td><td>" +
    row.degree + "</td><td>" + row.movement + "</td><td>" + row.hz.toFixed(2) + " Hz</td><td></td></tr>").join("");
}

function graphic(model) {
  const points = model.walking;
  const width = 216;
  const lower = model.root;
  const x = value => 10 + 12 * (value.sequence - 1);
  const extent = Math.max(width, x(points.at(-1)) + 11);
  const y = value => 52 - (value.midi - lower) * 3.6;
  const pathway = points.map(row => x(row) + "," + y(row)).join(" ");
  const circles = points.map(row => '<circle cx="' + x(row) + '" cy="' + y(row) + '" r="' + (row.tonic ? 2.3 : 1.5) +
    '" fill="' + (row.tonic ? "#a46942" : "#376b57") + '"/>').join("");
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + extent + ' 60" role="img" aria-label="音阶走向">' +
    '<rect width="100%" height="100%" fill="#f0f1e6"/><polyline points="' + pathway + '" fill="none" stroke="#88ac93"/>' +
    circles + "</svg>";
}

export function scaleSheet(model, duties, bpm) {
  const style = "body{margin:13mm;color:#203b33;font:11pt system-ui,sans-serif}" +
    "table{border-collapse:collapse;width:100%;margin-top:5mm}td,th{text-align:left;padding:2mm 3mm;border:1px solid #a3b9ad}" +
    "th{background:#edf0e5}svg{width:100%;height:auto}tr{break-inside:avoid}thead{display:table-header-group}";
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Pitchloom 音阶练习单</title><style>' +
    style + "</style><h1>" + escape(model.name) + " · 音阶练习</h1><p>A4 " + model.settings.a4.toFixed(2) + " Hz · " + bpm +
    " BPM · 试听第 " + duties[0].sequence + "–" + duties.at(-1).sequence + " 音</p>" + graphic(model) +
    "<table><thead><tr><th>顺序</th><th>音名</th><th>级数</th><th>相邻半音差</th><th>目标频率</th><th>备注</th></tr></thead>" +
    "<tbody>" + columns(duties) + "</tbody></table></html>";
}
