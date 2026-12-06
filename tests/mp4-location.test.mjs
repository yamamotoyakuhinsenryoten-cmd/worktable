import assert from "node:assert/strict";
import test from "node:test";
import { applyPatches, hasNoLocation, LocationStripError, planLocationStrip } from "../lib/mp4-location.ts";

const text = value => new TextEncoder().encode(value);
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};
const box = (type, ...payload) => {
  const body = concat(...payload);
  const header = new Uint8Array(8);
  new DataView(header.buffer).setUint32(0, body.length + 8);
  header.set(type instanceof Uint8Array ? type : text(type), 4);
  return concat(header, body);
};
const largeBox = (type, payload) => {
  const header = new Uint8Array(16);
  const view = new DataView(header.buffer);
  view.setUint32(0, 1);
  header.set(text(type), 4);
  view.setBigUint64(8, BigInt(payload.length + 16));
  return concat(header, payload);
};
const xyz = concat(new Uint8Array([0xa9]), text("xyz"));

function iphoneLikeVideo() {
  const udta = box("udta", box(xyz, text("+35.6812+139.7671/")));
  const meta = box("meta", new Uint8Array(4), box("keys", text("mdtacom.apple.quicktime.location.ISO6709")), box("ilst", text("+35.6812+139.7671+040.000/")));
  const trak = box("trak", box("tkhd", new Uint8Array(84)), box("mdia", box("mdhd", new Uint8Array(24))), box("meta", new Uint8Array(4), text("location")));
  const moov = box("moov", box("mvhd", new Uint8Array(100)), trak, udta, meta);
  return concat(box("ftyp", text("qt  0000qt  ")), box("wide"), largeBox("mdat", new Uint8Array(4096).fill(7)), moov);
}

const reader = bytes => async (start, end) => bytes.slice(start, end);
const blobBytes = async blob => new Uint8Array(await blob.arrayBuffer());

test("removes ©xyz in udta and ISO6709 in meta while keeping the size and mdat", async () => {
  const source = iphoneLikeVideo();
  assert.equal(await hasNoLocation(reader(source), source.length), false);
  const patches = await planLocationStrip(reader(source), source.length);
  const output = await blobBytes(applyPatches(new Blob([source]), patches, "video/quicktime"));
  assert.equal(output.length, source.length);
  assert.deepEqual(output.slice(0, 4136), source.slice(0, 4136));
  assert.equal(await hasNoLocation(reader(output), output.length), true);
  const asText = new TextDecoder("latin1").decode(output);
  for (const marker of ["©xyz", "ISO6709", "location", "+35.6812"]) assert.equal(asText.includes(marker), false, marker);
});

test("strips top-level udta and XMP uuid boxes", async () => {
  const moov = box("moov", box("mvhd", new Uint8Array(100)));
  const source = concat(box("ftyp", text("isom")), box("uuid", new Uint8Array(16), text("<xmp>GPSLatitude</xmp>")), box("mdat", new Uint8Array(32)), moov);
  const output = await blobBytes(applyPatches(new Blob([source]), await planLocationStrip(reader(source), source.length)));
  assert.equal(await hasNoLocation(reader(output), output.length), true);
  assert.equal(new TextDecoder("latin1").decode(output).includes("GPS"), false);
});

test("fails when a location marker remains outside udta/meta", async () => {
  const moov = box("moov", box("trak", box("mdia", box("minf", box("stbl", box("stsd", text("mebx keys com.apple.quicktime.location.ISO6709")))))));
  const source = concat(box("ftyp", text("qt  ")), box("mdat", new Uint8Array(8)), moov);
  await assert.rejects(planLocationStrip(reader(source), source.length), LocationStripError);
});

test("fails for fragmented, moov-less or broken files", async () => {
  const fragmented = concat(box("ftyp", text("isom")), box("moov", box("mvhd")), box("moof"), box("mdat"));
  await assert.rejects(planLocationStrip(reader(fragmented), fragmented.length), LocationStripError);
  const noMoov = concat(box("ftyp", text("isom")), box("mdat"));
  await assert.rejects(planLocationStrip(reader(noMoov), noMoov.length), LocationStripError);
  const broken = concat(box("ftyp", text("isom")), new Uint8Array([0, 0, 0, 99, 0x6d, 0x6f, 0x6f, 0x76]));
  await assert.rejects(planLocationStrip(reader(broken), broken.length), LocationStripError);
});

test("does not change a file that has no location", async () => {
  const source = concat(box("ftyp", text("isom")), box("mdat", new Uint8Array(16)), box("moov", box("mvhd", new Uint8Array(100))));
  const output = await blobBytes(applyPatches(new Blob([source]), await planLocationStrip(reader(source), source.length)));
  assert.deepEqual(output, source);
});
