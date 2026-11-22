import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import plugin from "./index.js";

const manifestPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "openclaw.plugin.json",
);

describe("clawtis plugin", () => {
  it("has stable plugin id", () => {
    expect(plugin.id).toBe("clawtis");
  });

  it("manifest lists four Qutis tools", () => {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      contracts: { tools: string[] };
    };
    expect(manifest.contracts.tools.sort()).toEqual([
      "qutis_get_turn",
      "qutis_health",
      "qutis_send_message",
      "qutis_wait_for_turn",
    ]);
  });
});