"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
const dir = path.join(__dirname, "../assets/icons");
const sizes = [16, 24, 32, 48, 64, 128, 256];

async function wizard(master, width, height, side) {
  const size = side ? 124 : 50;
  const mark = await sharp(master).resize(size, size).png().toBuffer();
  const dark = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const light = Math.round(9 * (1 - (y / height * 0.7 + x / width * 0.3)));
      const i = 3 * (y * width + x);
      dark.set([20 + light, 25 + light, 35 + light], i);
    }
  }
  const rgb = await sharp(dark, { raw: { width, height, channels: 3 } })
    .composite([{ input: mark, left: side ? 20 : width - size - 7, top: side ? 38 : 3 }])
    .removeAlpha().raw().toBuffer();
  const stride = (width * 3 + 3) & ~3;
  const bmp = Buffer.alloc(54 + stride * height);
  bmp.write("BM");
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeInt32LE(width, 18);
  bmp.writeInt32LE(height, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.writeUInt32LE(stride * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      const j = 54 + (height - y - 1) * stride + x * 3;
      bmp.set([rgb[i + 2], rgb[i + 1], rgb[i]], j);
    }
  }
  return bmp;
}

async function main() {
  const master = await sharp(path.join(dir, "icon.svg")).ensureAlpha().png().toBuffer();
  const layers = await Promise.all(sizes.map(n => sharp(master).resize(n, n).png().toBuffer()));
  const header = Buffer.alloc(6 + sizes.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  for (const [i, layer] of layers.entries()) {
    const entry = 6 + i * 16;
    header[entry] = header[entry + 1] = sizes[i] % 256;
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(layer.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += layer.length;
  }
  for (const [name, bytes] of [
    ["icon.png", master], ["icon.ico", Buffer.concat([header, ...layers])],
    ["nsis-sidebar.bmp", await wizard(master, 164, 314, true)],
    ["nsis-header.bmp", await wizard(master, 150, 57, false)]
  ]) await fs.writeFile(path.join(dir, name), bytes);
  console.log("Generated RGBA master, seven ICO layers and two 24-bit wizard bitmaps.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
