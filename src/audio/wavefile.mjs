function bytes(view, at, text) {
  for (let index = 0; index < text.length; index++) view.setUint8(at + index, text.charCodeAt(index));
}

export function melodyWave(signal) {
  const pcm = signal?.pcm;
  const rate = signal?.sampleRate;
  if (!(pcm instanceof Float32Array) || !pcm.length || !Number.isInteger(rate) || rate < 8000 || rate > 96000 ||
    pcm.length / rate > 160) throw new Error("音频超过波形导出限制。");
  const blob = new ArrayBuffer(44 + pcm.length * 2);
  const output = new DataView(blob);
  bytes(output, 0, "RIFF");
  output.setUint32(4, blob.byteLength - 8, true);
  bytes(output, 8, "WAVE");
  bytes(output, 12, "fmt ");
  output.setUint32(16, 16, true);
  output.setUint16(20, 1, true);
  output.setUint16(22, 1, true);
  output.setUint32(24, rate, true);
  output.setUint32(28, rate * 2, true);
  output.setUint16(32, 2, true);
  output.setUint16(34, 16, true);
  bytes(output, 36, "data");
  output.setUint32(40, pcm.length * 2, true);
  for (let index = 0; index < pcm.length; index++) {
    const value = Math.max(-1, Math.min(1, pcm[index]));
    output.setInt16(44 + index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return blob;
}
