"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const dir = path.resolve(__dirname, "../../assets/icons");
test("the master, each ICO directory entry and padded 24-bit wizard bitmaps decode at their declared size", async () => {
  const master = sharp(path.join(dir, "icon.png"));
  const { width, height, channels } = await master.metadata();
  assert.deepEqual([width, height, channels], [1024, 1024, 4]);
  const pixels = await master.raw().toBuffer();
  assert.equal(pixels[3], 0);
  assert.deepEqual([...pixels.subarray(4 * (811 * 1024 + 700), 4 * (811 * 1024 + 700) + 4)], [52, 211, 153, 255]);
  const ico = fs.readFileSync(path.join(dir, "icon.ico"));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), sizes.length);
  let offset = 6 + 16 * sizes.length;
  for (const [index, size] of sizes.entries()) {
    const p = 6 + index * 16, length = ico.readUInt32LE(p + 8);
    assert.deepEqual([ico[p] || 256, ico[p + 1] || 256, ico.readUInt16LE(p + 6)], [size, size, 32]);
    assert.equal(ico.readUInt32LE(p + 12), offset);
    const image = await sharp(ico.subarray(offset, offset + length)).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([image.info.width, image.info.height, image.info.channels], [size, size, 4]);
    offset += length;
  }
  assert.equal(offset, ico.length);
  for (const [name, w, h] of [["nsis-sidebar", 164, 314], ["nsis-header", 150, 57]]) {
    const bmp = fs.readFileSync(path.join(dir, name + ".bmp"));
    assert.equal(bmp.toString("ascii", 0, 2), "BM");
    assert.deepEqual([bmp.readInt32LE(18), bmp.readInt32LE(22), bmp.readUInt16LE(28)], [w, h, 24]);
    assert.equal(bmp.readUInt32LE(2), bmp.length);
    assert.equal(bmp.length, bmp.readUInt32LE(10) + ((w * 3 + 3) & ~3) * h);
  }
});
