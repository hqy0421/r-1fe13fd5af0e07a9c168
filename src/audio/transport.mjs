// All positions are seconds in the original recording or guide buffer.
export function sampleRange(signal, start = 0, end = signal.pcm.length / signal.sampleRate) {
  const length = signal.pcm.length;
  const first = Math.min(length, Math.max(0, Math.round(start * signal.sampleRate)));
  const last = Math.min(length, Math.max(first, Math.round(end * signal.sampleRate)));
  return { offset: first / signal.sampleRate, duration: (last - first) / signal.sampleRate };
}

export class Transport {
  #context;
  #active = null;
  #animation = 0;
  #request = 0;

  stop() {
    this.#request++;
    if (!this.#active) return;
    const { source, onPosition } = this.#active;
    this.#active = null;
    cancelAnimationFrame(this.#animation);
    source.stop();
    onPosition(null);
  }

  async play(signal, start, end, onPosition) {
    this.stop();
    const request = this.#request;
    const { offset, duration } = sampleRange(signal, start, end);
    if (!duration) return;

    this.#context ??= new AudioContext();
    const context = this.#context;
    await context.resume();
    if (request !== this.#request) return;

    const buffer = context.createBuffer(1, signal.pcm.length, signal.sampleRate);
    buffer.copyToChannel(signal.pcm, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const when = context.currentTime;
    const active = { source, onPosition };
    source.onended = () => {
      source.disconnect();
      if (this.#active !== active) return;
      this.#active = null;
      cancelAnimationFrame(this.#animation);
      onPosition(null);
    };
    source.start(when, offset, duration);
    this.#active = active;
    const tick = () => {
      if (this.#active !== active) return;
      const seconds = Math.max(0, context.currentTime - when);
      if (seconds < duration) onPosition(offset + seconds);
      this.#animation = requestAnimationFrame(tick);
    };
    tick();
  }
}
