import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  loadImageFromPath,
  normalizeInlineImage,
  QUTIS_MAX_IMAGE_BYTES,
} from "./image-attach.js";

describe("normalizeInlineImage", () => {
  it("accepts small jpeg base64", () => {
    const tiny = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
    const out = normalizeInlineImage(tiny, "image/jpeg");
    expect(out.image_mime_type).toBe("image/jpeg");
    expect(out.image_base64).toBe(tiny);
  });

  it("rejects oversize payload", () => {
    const big = Buffer.alloc(QUTIS_MAX_IMAGE_BYTES + 1).toString("base64");
    expect(() => normalizeInlineImage(big)).toThrow(/exceeds/);
  });
});

describe("loadImageFromPath", () => {
  let dir: string;

  afterEach(async () => {
    if (dir) {
      // temp cleanup best-effort on Windows
      dir = "";
    }
  });

  it("reads png from disk", async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "clawtis-img-"));
    const file = path.join(dir, "test.png");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    await writeFile(file, png);
    const out = await loadImageFromPath(file);
    expect(out.image_mime_type).toBe("image/png");
    expect(out.image_base64.length).toBeGreaterThan(10);
  });
});