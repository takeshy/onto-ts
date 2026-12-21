// The capture AudioContext resamples to 16 kHz. Batch 40 ms per Gemini Live message.
class StudioRecorder extends AudioWorkletProcessor {
  frames = new Int16Array(640);
  cursor = 0;
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (samples) for (const value of samples) {
      this.frames[this.cursor++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      if (this.cursor === this.frames.length) {
        this.port.postMessage(this.frames.buffer, [this.frames.buffer]);
        this.frames = new Int16Array(640);
        this.cursor = 0;
      }
    }
    return true;
  }
}
registerProcessor("studio-recorder", StudioRecorder);
