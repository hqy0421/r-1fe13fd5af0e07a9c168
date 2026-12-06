export function summarize(beats, tolerance = 15) {
  const sounded = beats.filter(beat => beat.targetHz !== null);
  const measured = sounded.filter(beat => beat.cents !== null);
  return {
    within: measured.filter(beat => Math.abs(beat.cents) <= tolerance).length,
    measured: measured.length,
    expected: sounded.length
  };
}

export function compareBeats(current, previous) {
  const previousByIndex = new Map(previous.map(beat => [beat.index, beat]));
  return current.map(beat => {
    const other = previousByIndex.get(beat.index);
    return {
      index: beat.index,
      otherCents: other?.cents ?? null,
      difference: beat.cents === null || other?.cents == null ? null : beat.cents - other.cents
    };
  });
}

function csvCell(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function reviewCsv(record) {
  const header = [
    "phrase", "take", "reference_a4_hz", "beat", "bar", "pulse",
    "start_seconds", "end_seconds", "target_hz", "coverage", "cents", "status", "focus"
  ];
  const boundary = record.boundary && Number.isInteger(record.boundary.after) ? record.boundary : null;
  if (boundary) header.push("boundary", "boundary_from_s", "boundary_to_s", "reason");
  const rows = record.beats.map(beat => {
    const row = [
      record.phraseId, record.takeId, record.reference.hz.toFixed(3), beat.index + 1, beat.bar,
      beat.number, beat.start.toFixed(4), beat.end.toFixed(4),
      beat.targetHz?.toFixed(3), beat.coverage.toFixed(3), beat.cents?.toFixed(1),
      beat.status, beat.index === record.focusBeat ? "yes" : ""
    ];
    if (boundary) {
      const onLine = beat.index === boundary.after || beat.index === boundary.after + 1;
      row.push(
        onLine ? "after-beat-" + (boundary.after + 1) : "",
        onLine ? boundary.from.toFixed(4) : "",
        onLine ? boundary.to.toFixed(4) : "",
        beat.reason ?? ""
      );
    }
    return row;
  });
  return [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
