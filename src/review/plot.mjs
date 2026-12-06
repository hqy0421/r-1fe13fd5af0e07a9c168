export function drawTrace(canvas, beats, track, focus, playTime) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width < 80 || height < 64 || !beats.length) return;
  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  const ctx = canvas.getContext("2d");
  ctx.scale(pixelRatio, pixelRatio);
  const left = 32;
  const right = width - 7;
  const top = 10;
  const bottom = height - 22;
  const duration = beats.at(-1).end;
  const limit = track.reduce((extent, frame) => Math.max(extent, Math.abs(frame.cents ?? 0)), 50);
  const pitchRange = Math.ceil(limit / 25) * 25;
  const x = time => left + (right - left) * time / duration;
  const y = cents => top + (bottom - top) * (pitchRange - cents) / (2 * pitchRange);

  ctx.fillStyle = "#e0eee4";
  ctx.fillRect(left, y(15), right - left, y(-15) - y(15));
  if (beats[focus]) {
    const beat = beats[focus];
    ctx.fillStyle = "#47826822";
    ctx.fillRect(x(beat.start), top, x(beat.end) - x(beat.start), bottom - top);
  }

  function line(x0, y0, x1, y1, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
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
}
