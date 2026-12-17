import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { absoluteUrl, buildPageMetadata, socialShareImage } from "../../lib/seo/site";

test("Open Graph and X share the same branded PNG across page types", () => {
  const path = "/images/brand/mundoria-share.png";
  const png = readFileSync(`public${path}`);
  const image = socialShareImage();
  assert.equal(image.url, absoluteUrl(path));
  assert.equal(image.alt, "Mundoria");
  assert.equal(image.type, "image/png");
  assert.equal(image.width, png.readUInt32BE(16));
  assert.equal(image.height, png.readUInt32BE(20));

  for (const route of ["/", "/house-cleaning", "/blog", "/book-2-get-1-free", "/offers/20-off-first-clean"]) {
    const meta = buildPageMetadata({ path: route, title: route, description: "Example" });
    assert.deepEqual(meta.openGraph?.images, [image]);
    assert.deepEqual(meta.twitter?.images, [image]);
    assert.equal(meta.openGraph?.url, absoluteUrl(route));
  }
});
