// Packs drawn frames into an animated PNG, which the browser loops by itself:
// no script, no CSS animation and no canvas on the page.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

/** A PNG chunk: length, type, data and checksum. Data is given as numbers of 1, 2 or 4 bytes, or as bytes. */
function chunk(type: string, ...data: ([value: number, bytes: 1 | 2 | 4] | Uint8Array)[]): Uint8Array<ArrayBuffer> {
  const length = data.reduce((sum, part) => sum + (part instanceof Uint8Array ? part.length : part[1]), 0);
  const bytes = new Uint8Array(length + 12), view = new DataView(bytes.buffer);
  view.setUint32(0, length);
  for (let i = 0; i < 4; i++) bytes[4 + i] = type.charCodeAt(i);
  let at = 8;
  for (const part of data) {
    if (part instanceof Uint8Array) { bytes.set(part, at); at += part.length; continue; }
    const [value, size] = part;
    if (size === 1) view.setUint8(at, value); else if (size === 2) view.setUint16(at, value); else view.setUint32(at, value);
    at += size;
  }
  let crc = 0xffffffff;
  for (let i = 4; i < at; i++) crc = CRC[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  view.setUint32(at, ~crc);
  return bytes;
}

async function deflate({ data, width, height }: ImageData): Promise<Uint8Array> {
  // Each row starts with its filter, none.
  const rows = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rows.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const packed = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

/** Frames of one size, each shown for `delay` ms, for ever. A single frame is a plain picture. */
export async function animatedPng(frames: ImageData[], delay: number): Promise<Blob> {
  const { width, height } = frames[0];
  const packed = await Promise.all(frames.map(deflate));
  let sequence = 0;
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', [width, 4], [height, 4], [8, 1], [6, 1], [0, 1], [0, 1], [0, 1]),
    ...(frames.length > 1 ? [chunk('acTL', [frames.length, 4], [0, 4])] : []),
    ...packed.flatMap((data, i) => [
      ...(frames.length > 1 ? [chunk('fcTL', [sequence++, 4], [width, 4], [height, 4], [0, 4], [0, 4], [delay, 2], [1000, 2], [0, 1], [0, 1])] : []),
      i ? chunk('fdAT', [sequence++, 4], data) : chunk('IDAT', data)
    ]),
    chunk('IEND')
  ], { type: 'image/png' });
}
