import init from '@echogarden/svoxpico-wasm';
import wasm from '@echogarden/svoxpico-wasm/svoxpico.wasm?url';

async function bytes(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Missing Pico resource');
  return response.arrayBuffer();
}

function check(status: number) {
  if (status !== 0) throw Error('Pico status ' + status);
}

// One engine and fixed scratch space per worker. Pico uses 32-bit pointers and
// 16-bit byte counts. Drain the engine after each (possibly partial) write.
async function createEngine(base: string) {
  const files = ['en-US_ta.bin', 'en-US_lh0_sg.bin'];
  const [m, resources] = await Promise.all([
    bytes(wasm).then((wasmBinary) => init({ wasmBinary })),
    Promise.all(files.map((file) => bytes(base + file))),
  ]);
  const encoder = new TextEncoder();
  const put = (address: number, s: string) => m.HEAPU8.set(encoder.encode(s + '\0'), address);
  const ptr = m._malloc(4);
  const name = m._malloc(256);
  const voice = m._malloc(16);
  put(voice, 'soldier');
  const memory = 2500000;
  check(m._pico_initialize!(m._malloc(memory), memory, ptr));
  const system = m.HEAP32[ptr >> 2]!;
  check(m._pico_createVoiceDefinition!(system, voice));
  files.forEach((file, i) => {
    m.FS.writeFile(file, new Uint8Array(resources[i]!));
    put(name, file);
    check(m._pico_loadResource!(system, name, ptr));
    check(m._pico_getResourceName!(system, m.HEAP32[ptr >> 2]!, name));
    check(m._pico_addResourceToVoiceDefinition!(system, voice, name));
  });
  check(m._pico_newEngine!(system, voice, ptr));
  const engine = m.HEAP32[ptr >> 2]!;
  const input = m._malloc(32768);
  const output = m._malloc(16384);
  return (text: string) => {
    const data = encoder.encode(text + '\0');
    if (data.length > 32767) throw Error('Caption too long');
    m.HEAPU8.set(data, input);
    const parts: Int16Array[] = [];
    let length = 0;
    for (let offset = 0; offset < data.length;) {
      check(m._pico_putTextUtf8!(engine, input + offset, data.length - offset, ptr));
      const written = m.HEAP16[ptr >> 1]!;
      if (written <= 0) throw Error('Pico stalled');
      offset += written;
      for (;;) {
        const status = m._pico_getData!(engine, output, 16384, ptr, ptr + 2);
        if (status !== 200 && status !== 201) throw Error('Pico synthesis failed');
        const count = m.HEAP16[ptr >> 1]! / 2;
        if (count) parts.push(m.HEAP16.slice(output >> 1, (output >> 1) + count));
        length += count;
        if (status === 200) break;
      }
    }
    const samples = new Float32Array(length);
    let i = 0;
    for (const part of parts) for (const sample of part) samples[i++] = sample / 32768;
    // Pico pads utterances with silence. Keep 80 ms after the last audible
    // sample so quiet final consonants still have room to decay.
    while (length > 0 && Math.abs(samples[length - 1]!) < 0.006) length--;
    return samples.subarray(0, length + 1280);
  };
}

let engine: ReturnType<typeof createEngine> | undefined;
self.onmessage = async ({
  data: { id, base, text },
}: MessageEvent<{ id: number; base: string; text: string }>) => {
  try {
    engine ??= createEngine(base);
    const samples = (await engine)(text);
    self.postMessage({ id, samples }, { transfer: [samples.buffer] });
  } catch (error) {
    console.warn(error);
    engine = undefined;
    self.postMessage({ id });
  }
};
