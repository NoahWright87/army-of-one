declare module '@echogarden/svoxpico-wasm' {
  interface Pico {
    HEAPU8: Uint8Array;
    HEAP32: Int32Array;
    HEAP16: Int16Array;
    FS: { writeFile(path: string, data: Uint8Array): void };
    _malloc(size: number): number;
    [name: `_pico_${string}`]: (...args: number[]) => number;
  }
  export default function init(options: { wasmBinary: ArrayBuffer }): Promise<Pico>;
}
