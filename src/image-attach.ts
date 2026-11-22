/**
 * Read a local image and prepare Agent API image fields (max 5 MiB, web images only).
 *
 * Security: image_path is model-controlled input. Only regular files inside an
 * allowed directory (default: the gateway's media folders) are read, the
 * extension must be a known image type, and the file's magic bytes must match
 * that type. This prevents the tool from uploading arbitrary gateway files
 * (config, credentials, transcripts) to the Qutis API.
 */

import { realpath, stat, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const QUTIS_MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const EXT_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

const SUPPORTED_MIME = new Set(Object.values(EXT_MIME));

export type PreparedImage = {
  image_base64: string;
  image_mime_type: string;
};

/** Detect a supported image type from its leading bytes, or undefined. */
export function sniffImageMime(buf: Uint8Array): string | undefined {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (buf.length >= 6) {
    const head = Buffer.from(buf.subarray(0, 6)).toString("ascii");
    if (head === "GIF87a" || head === "GIF89a") return "image/gif";
  }
  if (
    buf.length >= 12 &&
    Buffer.from(buf.subarray(0, 4)).toString("ascii") === "RIFF" &&
    Buffer.from(buf.subarray(8, 12)).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return undefined;
}

function assertSupportedMime(mime: string): void {
  if (!SUPPORTED_MIME.has(mime)) {
    throw new Error(
      `Unsupported image MIME type: ${mime}. Use JPEG, PNG, GIF, or WebP.`,
    );
  }
}

/** Default directories image_path may read from. */
export function defaultAllowedImageDirs(): string[] {
  const fromEnv = process.env.QUTIS_IMAGE_DIRS?.trim();
  if (fromEnv) {
    return fromEnv.split(path.delimiter).map((p) => p.trim()).filter(Boolean);
  }
  const stateDir =
    process.env.OPENCLAW_STATE_DIR?.trim() || path.join(os.homedir(), ".openclaw");
  return [path.join(stateDir, "media"), path.join(stateDir, "workspace", "media")];
}

async function realDirs(dirs: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const dir of dirs) {
    try {
      out.push(await realpath(path.resolve(dir)));
    } catch {
      // Missing directories simply cannot match.
    }
  }
  return out;
}

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export async function loadImageFromPath(
  imagePath: string,
  mimeOverride?: string,
  allowedDirs: string[] = defaultAllowedImageDirs(),
): Promise<PreparedImage> {
  const requested = path.resolve(imagePath.trim());

  const ext = path.extname(requested).toLowerCase();
  const extMime = EXT_MIME[ext];
  if (!extMime) {
    throw new Error(
      `image_path must end in .jpg, .jpeg, .png, .gif, or .webp (got "${ext || "no extension"}").`,
    );
  }

  // Resolve symlinks before the directory check so links cannot escape it.
  let resolved: string;
  try {
    resolved = await realpath(requested);
  } catch {
    throw new Error("image_path does not exist or is not readable.");
  }
  const roots = await realDirs(allowedDirs);
  if (!roots.some((root) => isInside(resolved, root))) {
    throw new Error(
      "image_path is outside the allowed image directories. " +
        "Only chat attachments in the media folder can be sent.",
    );
  }

  const info = await stat(resolved);
  if (!info.isFile()) {
    throw new Error("image_path is not a regular file.");
  }
  if (info.size > QUTIS_MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${QUTIS_MAX_IMAGE_BYTES} bytes (Nova limit).`);
  }

  const buf = await readFile(resolved);
  if (buf.byteLength > QUTIS_MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${QUTIS_MAX_IMAGE_BYTES} bytes (Nova limit).`);
  }

  const sniffed = sniffImageMime(buf);
  if (!sniffed) {
    throw new Error("File content is not a JPEG, PNG, GIF, or WebP image.");
  }
  const declared = mimeOverride?.trim().toLowerCase();
  if (declared) {
    assertSupportedMime(declared);
    if (declared !== sniffed) {
      throw new Error(
        `image_mime_type ${declared} does not match file content (${sniffed}).`,
      );
    }
  }
  if (sniffed !== extMime) {
    throw new Error(
      `File extension ${ext} does not match file content (${sniffed}).`,
    );
  }

  return { image_base64: buf.toString("base64"), image_mime_type: sniffed };
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function normalizeInlineImage(
  imageBase64: string,
  imageMimeType?: string,
): PreparedImage {
  const raw = imageBase64.trim().replace(/\s+/g, "");
  if (!raw) {
    throw new Error("image_base64 is empty");
  }
  if (raw.length % 4 !== 0 || !BASE64_RE.test(raw)) {
    throw new Error("image_base64 is not valid base64.");
  }
  const decoded = Buffer.from(raw, "base64");
  if (decoded.byteLength > QUTIS_MAX_IMAGE_BYTES) {
    throw new Error(`Image exceeds ${QUTIS_MAX_IMAGE_BYTES} bytes (Nova limit).`);
  }
  const sniffed = sniffImageMime(decoded);
  if (!sniffed) {
    throw new Error("image_base64 is not a JPEG, PNG, GIF, or WebP image.");
  }
  const declared = imageMimeType?.trim().toLowerCase();
  if (declared) {
    assertSupportedMime(declared);
    if (declared !== sniffed) {
      throw new Error(
        `image_mime_type ${declared} does not match image content (${sniffed}).`,
      );
    }
  }
  return { image_base64: raw, image_mime_type: sniffed };
}
