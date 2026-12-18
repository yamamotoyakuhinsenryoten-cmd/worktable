// ST-52（AC-71）: Instagram投稿に使う画像の選び方を、STケースに書かれた3つの記事で確かめる単体テスト。
import assert from "node:assert/strict";
import test from "node:test";
import { selectInstagramImages } from "../../lib/instagram.ts";

test("ST-52: media が画像12枚の記事では、掲載順の先頭10枚", () => {
  const media = Array.from({ length: 12 }, (_, i) => ({ type: "image", src: `/media/i${i + 1}.jpg` }));
  const { images, totalImageCount } = selectInstagramImages(media);
  assert.deepEqual(images.map(m => m.src), media.slice(0, 10).map(m => m.src));
  assert.equal(totalImageCount, 12);
});

test("ST-52: 画像と動画が混ざった記事では、動画を除いた画像が掲載順のまま", () => {
  const media = [
    { type: "video", src: "/media/v1.mp4" },
    { type: "image", src: "/media/i1.jpg" },
    { type: "video", src: "/media/v2.mp4" },
    { type: "image", src: "/media/i2.jpg" },
    { type: "image", src: "/media/i3.jpg" },
  ];
  assert.deepEqual(selectInstagramImages(media).images.map(m => m.src), ["/media/i1.jpg", "/media/i2.jpg", "/media/i3.jpg"]);
});

test("ST-52: 動画だけの記事では、画像は0枚", () => {
  const { images, totalImageCount } = selectInstagramImages([{ type: "video", src: "/media/v1.mp4" }, { type: "video", src: "/media/v2.mp4" }]);
  assert.equal(images.length, 0);
  assert.equal(totalImageCount, 0);
});
