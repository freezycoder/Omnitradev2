import fs from "node:fs";
import path from "node:path";

import type { FullConfig } from "@playwright/test";

export default function globalSetup(_config: FullConfig) {
  const repoRoot = path.resolve(__dirname, "../..");
  const target = path.join(repoRoot, "data_store", "scan_cache", "etf.json");
  if (fs.existsSync(target)) {
    return;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(__dirname, "fixtures", "etf-screener.json"), target);
}
