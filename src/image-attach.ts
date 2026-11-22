/**
 * Read a local image and prepare Agent API image fields (max 5 MiB, web images only).
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

export const QUTIS_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export type PreparedImage = {
  image_base64: string;
  image_mime_type: string;
};

function mimeFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return EXT_MIME[ext] ?? "image/jpeg";
}

function assertSupportedMime(mime: string): void {
  const ok = new Set(Object.values(EXT_MIME));
  if (!ok.has(mime)) {
    throw new Error(
      `Unsupported image MIME type: ${mime}. Use JPEG, PNG, GIF, or WebP.`,
    );
  }
}

export async function loadImageFromPath(
  imagePath: string,
  mimeOverride?: string,
): Promise<PreparedImage> {
  const resolved = path.resolve(imagePath.trim());
  const buf = await readFile(resolved);
  if (buf.byteLength > QUTIS_MAX_IMAGE_BYTES) {
    throw new Error(
      `Image exceeds ${QUTIS_MAX_IMAGE_BYTES} bytes (Nova limit).`,
    );
  }
  const image_mime_type = (mimeOverride?.trim() || mimeFromPath(resolved)).toLowerCase();
  assertSupportedMime(image_mime_type);
  return {
    image_base64: buf.toString("base64"),
    image_mime_type,
  };
}

export function normalizeInlineImage(
  imageBase64: string,
  imageMimeType?: string,
): PreparedImage {
  const raw = imageBase64.trim();
  if (!raw) {
    throw new Error("image_base64 is empty");
  }
  const decoded = Buffer.from(raw, "base64");
  if (decoded.byteLength > QUTIS_MAX_IMAGE_BYTES) {
    throw new Error(
      `Image exceeds ${QUTIS_MAX_IMAGE_BYTES} bytes (Nova limit).`,
    );
  }
  const image_mime_type = (imageMimeType?.trim() || "image/jpeg").toLowerCase();
  assertSupportedMime(image_mime_type);
  return { image_base64: raw, image_mime_type };
}