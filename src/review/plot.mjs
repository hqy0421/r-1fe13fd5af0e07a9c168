export function traceGeometry(canvas, beats) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const left = 32;
  const right = width - 7;
  const top = 10;
  const bottom = height - 22;
  const duration = beats.at(-1).end;
  const x = time => left + (right - left) * time / duration;
  const timeAt = pixelX => {
    const portion = (pixelX - left) / (right - left);
    return Math.min(duration, Math.max(0, portion * duration));
  };
  return { width, height, left, right, top, bottom, duration, x, timeAt };
}

export function drawTrace(canvas, beats, track, focus, playTime, boundary = null) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 80 || height < 64 || !beats.length) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext("2d");
  ctx.scale(pixelRatio, pixelRatio);
  const { left, right, top, bottom, x } = traceGeometry(canvas, beats);
  const limit = track.reduce((extent, frame) => Math.max(extent, Math.abs(frame.cents ?? 0)), 50);
  const pitchRange = Math.ceil(limit / 25) * 25;
  const y = cents => top + (bottom - top) * (pitchRange - cents) / (2 * pitchRange);

  ctx.fillStyle = "#e0eee4";
  ctx.fillRect(left, y(15), right - left, y(-15) - y(15));
  if (beats[focus]) {
    const beat = beats[focus];
    ctx.fillStyle = "#47826822";
    ctx.fillRect(x(beat.start), top, x(beat.end) - x(beat.start), bottom - top);
  }

  // 被挪动的拍线扫过的区间：浅色带标出“改归属”的声音范围。
  if (boundary && Math.abs(boundary.to - boundary.from) > 1e-6) {
    const zoneLeft = x(Math.min(boundary.from, boundary.to));
    const zoneRight = x(Math.max(boundary.from, boundary.to));
    ctx.fillStyle = "#c2572f1f";
    ctx.fillRect(zoneLeft, top, zoneRight - zoneLeft, bottom - top);
  }

  function line(x0, y0, x1, y1, color, width = 1, dash = []) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }

  ctx.font = "11px system-ui";
  ctx.fillStyle = "#355751";
  ctx.textBaseline = "middle";
  for (const value of [pitchRange, 0, -pitchRange]) {
    ctx.fillText(String(value), 0, y(value));
    line(left, y(value), right, y(value), value ? "#bacdc2" : "#71988a");
  }
  beats.forEach(beat => {
    const at = x(beat.start);
    line(at, top, at, bottom, "#b7cac1");
    if (beat.number === 1 || width > 470) ctx.fillText(beat.start.toFixed(1), at + 2, height - 9);
  });

  // 原拍线位置（调整后以虚线保留对照）。
  if (boundary && Math.abs(boundary.to - boundary.from) > 1e-6) {
    line(x(boundary.from), top, x(boundary.from), bottom, "#8a9a92", 1, [4, 3]);
    ctx.fillStyle = "#6d7d75";
    ctx.fillText("原线 " + boundary.from.toFixed(2), x(boundary.from) + 3, top + 8);
  }

  let previous = null;
  for (const frame of track) {
    if (frame.cents === null) {
      previous = null;
      continue;
    }
    const at = x(frame.time);
    const level = y(frame.cents);
    const color = Math.abs(frame.cents) <= 15 ? "#225849" : "#aa5034";
    if (previous?.beat === frame.beat) {
      line(x(previous.time), y(previous.cents), at, level, color);
    } else {
      ctx.fillStyle = color;
      ctx.fillRect(at - 1, level - 1, 2, 2);
    }
    previous = frame;
  }
  if (playTime !== null) line(x(playTime), top, x(playTime), bottom, "#9e4028");

  // 新拍线：醒目的暖色粗线 + 顶部握把，提示可在图上拖动。
  if (boundary) {
    const at = x(boundary.to);
    line(at, top, at, bottom, "#c2572f", 2.5);
    ctx.fillStyle = "#c2572f";
    ctx.beginPath();
    ctx.arc(at, top + 2, 4.5, 0, Math.PI * 2);
    ctx.fill();
    const label = "拍线 " + boundary.to.toFixed(2) + "s";
    ctx.font = "bold 11px system-ui";
    const labelWidth = ctx.measureText(label).width + 10;
    const labelX = Math.min(right - labelWidth, Math.max(left, at - labelWidth / 2));
    ctx.fillStyle = "#c2572f";
    ctx.fillRect(labelX, top + 12, labelWidth, 16);
    ctx.fillStyle = "#fff8f2";
    ctx.fillText(label, labelX + 5, top + 20);
    ctx.font = "11px system-ui";
  }
}
