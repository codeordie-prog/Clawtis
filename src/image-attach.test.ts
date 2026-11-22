import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import {
  loadImageFromPath,
  normalizeInlineImage,
  QUTIS_MAX_IMAGE_BYTES,
  sniffImageMime,
} from "./image-attach.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);

describe("sniffImageMime", () => {
  it("detects png and jpeg", () => {
    expect(sniffImageMime(PNG)).toBe("image/png");
    expect(sniffImageMime(JPEG)).toBe("image/jpeg");
  });
  it("rejects text", () => {
    expect(sniffImageMime(Buffer.from('{"botToken":"x"}'))).toBeUndefined();
  });
});

describe("normalizeInlineImage", () => {
  it("accepts small jpeg base64", () => {
    const tiny = JPEG.toString("base64");
    const out = normalizeInlineImage(tiny, "image/jpeg");
    expect(out.image_mime_type).toBe("image/jpeg");
    expect(out.image_base64).toBe(tiny);
  });

  it("rejects oversize payload", () => {
    const big = Buffer.alloc(QUTIS_MAX_IMAGE_BYTES + 1).toString("base64");
    expect(() => normalizeInlineImage(big)).toThrow(/exceeds/);
  });

  it("rejects non-image content", () => {
    const text = Buffer.from("secret config").toString("base64");
    expect(() => normalizeInlineImage(text)).toThrow(/not a JPEG/);
  });

  it("rejects mismatched mime", () => {
    expect(() => normalizeInlineImage(PNG.toString("base64"), "image/jpeg")).toThrow(
      /does not match/,
    );
  });

  it("rejects invalid base64", () => {
    expect(() => normalizeInlineImage("not base64!!")).toThrow(/valid base64/);
  });
});

describe("loadImageFromPath", () => {
  let root: string;
  let media: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "clawtis-img-"));
    media = path.join(root, "media");
    await mkdir(media);
  });

  it("reads png inside an allowed dir", async () => {
    const file = path.join(media, "test.png");
    await writeFile(file, PNG);
    const out = await loadImageFromPath(file, undefined, [media]);
    expect(out.image_mime_type).toBe("image/png");
    expect(out.image_base64.length).toBeGreaterThan(10);
  });

  it("rejects files outside allowed dirs", async () => {
    const file = path.join(root, "outside.png");
    await writeFile(file, PNG);
    await expect(loadImageFromPath(file, undefined, [media])).rejects.toThrow(
      /outside the allowed/,
    );
  });

  it("rejects unknown extensions", async () => {
    const file = path.join(media, "openclaw.json");
    await writeFile(file, '{"botToken":"x"}');
    await expect(loadImageFromPath(file, undefined, [media])).rejects.toThrow(
      /must end in/,
    );
  });

  it("rejects non-image content with an image extension", async () => {
    const file = path.join(media, "fake.jpg");
    await writeFile(file, '{"botToken":"x"}');
    await expect(loadImageFromPath(file, undefined, [media])).rejects.toThrow(
      /not a JPEG/,
    );
  });

  it("rejects symlinks that escape the allowed dir", async () => {
    const outside = path.join(root, "secret.png");
    await writeFile(outside, PNG);
    const link = path.join(media, "link.png");
    try {
      await symlink(outside, link);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EPERM" || code === "ENOENT") {
        return;
      }
      throw err;
    }
    await expect(loadImageFromPath(link, undefined, [media])).rejects.toThrow(
      /outside the allowed/,
    );
  });

  it("rejects extension/content mismatch", async () => {
    const file = path.join(media, "photo.jpg");
    await writeFile(file, PNG);
    await expect(loadImageFromPath(file, undefined, [media])).rejects.toThrow(
      /does not match/,
    );
  });
});
