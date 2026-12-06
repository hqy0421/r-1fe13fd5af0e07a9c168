import { fixed, make } from "../workspace/widgets.mjs";

const ink = { grid: "#b9c9bf", background: "#eef1e8", text: "#29463c", amplitude: "#487b66", contrary: "#a36f4e" };

function size(canvas) {
  const ratio = Math.max(1, Math.min(2, window.devicePixelRatio));
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(305, bounds.width);
  const height = Math.max(126, bounds.height);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.scale(ratio, ratio);
  return { width, height, context };
}

function line(ctx, x1, y1, x2, y2, color) {
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function chart(canvas) {
  const { width, height, context } = size(canvas);
  const left = 43;
  const right = width - 12;
  const high = 12;
  const low = height - 25;
  context.fillStyle = ink.background;
  context.fillRect(0, 0, width, height);
  context.font = "11px system-ui,sans-serif";
  return { plot: context, left, right, high, low };
}

function yLines(base, steps, label) {
  const { plot, left, right, high, low } = base;
  for (let index = 0; index <= steps; index++) {
    const weight = index / steps;
    const y = low - weight * (low - high);
    line(plot, left, y, right, y, ink.grid);
    plot.fillStyle = ink.text;
    plot.fillText(label(weight), 5, 4 + y);
  }
}

function xLines(base, steps, label) {
  const { plot, left, right, high, low } = base;
  for (let index = 0; index <= steps; index++) {
    const weight = index / steps;
    const x = left + weight * (right - left);
    line(plot, x, low, x, high, ink.grid);
    plot.fillStyle = ink.text;
    plot.textAlign = index === steps ? "right" : index === 0 ? "left" : "center";
    plot.fillText(label(weight), x, low + 16);
  }
  plot.textAlign = "left";
}

export function waveform(canvas, entry, cursor, onPick) {
  const base = chart(canvas);
  const { plot, left, right, high, low } = base;
  const top = Math.max(.02, entry.levels.peak);
  const x = seconds => left + (seconds - entry.start) * (right - left) / (entry.end - entry.start);
  const y = value => high + (top - value) * (low - high) / (2 * top);
  const elapsed = part => entry.start + (entry.end - entry.start) * part;
  xLines(base, 4, part => fixed(elapsed(part)) + "s");
  yLines(base, 4, part => fixed(top * (part * 2 - 1), 2));
  const thickness = Math.max(1, (right - left) / entry.buckets.length);
  for (const block of entry.buckets) {
    plot.fillStyle = ink.amplitude;
    const distance = y(block.min) - y(block.max);
    plot.fillRect(x(block.from), y(block.max), thickness, Math.max(.65, distance));
  }
  if (cursor !== null && cursor >= entry.start && cursor <= entry.end) {
    line(plot, x(cursor), low, x(cursor), high, ink.contrary);
  }
  canvas.onclick = event => {
    const box = canvas.getBoundingClientRect();
    const pixel = event.offsetX * (right + 12) / box.width;
    const portion = Math.min(1, Math.max(0, (pixel - left) / (right - left)));
    onPick(elapsed(portion));
  };
}

export function frequencyPlot(canvas, entry, cap) {
  const base = chart(canvas);
  const { plot, left, right, high, low } = base;
  const maximum = Math.min(cap, entry.bins.at(-1).hz);
  const minDb = -100;
  const x = hz => left + hz * (right - left) / maximum;
  const y = db => high + Math.min(1, -Math.min(0, db ?? minDb) / -minDb) * (low - high);
  xLines(base, 4, step => Math.round(maximum * step) + " Hz");
  yLines(base, 4, step => Math.round(minDb * (1 - step)) + " dB");
  plot.strokeStyle = ink.amplitude;
  plot.lineWidth = 1.3;
  plot.beginPath();
  for (const [index, row] of entry.bins.entries()) {
    if (row.hz > maximum) break;
    if (index) plot.lineTo(x(row.hz), y(row.db));
    else plot.moveTo(x(row.hz), y(row.db));
  }
  plot.stroke();
}

export function bandRows(entry) {
  return entry.bands.map(item => {
    const span = make("span", null, { class: "meter-band", "aria-hidden": "true" });
    const width = make("span");
    width.style.width = 100 * item.share + "%";
    span.append(width);
    return [item.lo + " – " + item.hi + " Hz", fixed(item.share * 100, 1) + "%", span];
  });
}
