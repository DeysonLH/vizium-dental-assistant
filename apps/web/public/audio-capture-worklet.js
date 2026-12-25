// Captura de audio del micrófono: envía bloques Float32 mono al hilo principal.
class CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch && ch.length) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("vizium-capture", CaptureProcessor);
