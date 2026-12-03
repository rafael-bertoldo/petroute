import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(scriptDir, '..', 'public', 'icons');

const BACKGROUND_COLOR = [0x1b, 0x49, 0x65]; // #1b4965
const FOREGROUND_COLOR = [0xff, 0xff, 0xff];
const CIRCLE_RADIUS_RATIO = 0.3;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[n] = value >>> 0;
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);

  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);

  return Buffer.concat([length, typeBuffer, data, crc]);
}

function createIcon(size) {
  const center = (size - 1) / 2;
  const radius = size * CIRCLE_RADIUS_RATIO;
  const radiusSquared = radius * radius;
  const rowLength = 1 + size * 3;
  const pixels = Buffer.alloc(rowLength * size);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * rowLength;
    pixels[rowStart] = 0; // PNG filter: none

    for (let x = 0; x < size; x += 1) {
      const dx = x - center;
      const dy = y - center;
      const insideCircle = dx * dx + dy * dy <= radiusSquared;
      const color = insideCircle ? FOREGROUND_COLOR : BACKGROUND_COLOR;
      const offset = rowStart + 1 + x * 3;

      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // color type: RGB
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // interlace

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  return Buffer.concat([
    signature,
    createChunk('IHDR', header),
    createChunk('IDAT', deflateSync(pixels, { level: 9 })),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outputDir, { recursive: true });

for (const size of [192, 512]) {
  const filePath = resolve(outputDir, `icon-${size}.png`);
  writeFileSync(filePath, createIcon(size));
  console.log(`Generated public/icons/icon-${size}.png (${size}x${size})`);
}
