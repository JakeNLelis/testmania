import { chromium } from "playwright";
import { type UrlPolicy, type Viewport, validateTargetDestination } from "@testmania/core";
import { installContextUrlGuard } from "./url-guard.js";
import { comparePngBuffers } from "./visual-diff.js";

export const RESPONSIVE_PRESETS: ReadonlyArray<{
  preset: "desktop" | "tablet" | "mobile";
  viewport: Viewport;
}> = [
  { preset: "desktop", viewport: { width: 1280, height: 800 } },
  { preset: "tablet", viewport: { width: 768, height: 1024 } },
  { preset: "mobile", viewport: { width: 393, height: 852 } },
];

export interface CapturedResponsiveSnapshot {
  preset: "desktop" | "tablet" | "mobile";
  viewport: Viewport;
  pngBuffer: Buffer;
  diffPngBuffer?: Buffer;
  diffRatio?: number;
}

export async function captureResponsiveSnapshots(params: {
  targetUrl: string;
  allowLocalTargets?: boolean;
  allowedHosts?: string[];
  storageStateJson?: string | null;
  referencePngBuffer?: Buffer | null;
}): Promise<CapturedResponsiveSnapshot[]> {
  const policy: UrlPolicy = {
    allowLocalTargets: params.allowLocalTargets ?? true,
    allowedHosts: params.allowedHosts,
  };
  const urlCheck = await validateTargetDestination(params.targetUrl, policy);
  if (!urlCheck.ok) {
    throw new Error(urlCheck.reason);
  }

  const browser = await chromium.launch({ headless: true });
  try {
    const results: CapturedResponsiveSnapshot[] = [];
    for (const item of RESPONSIVE_PRESETS) {
      const context = await browser.newContext({
        viewport: item.viewport,
        ...(params.storageStateJson ? { storageState: JSON.parse(params.storageStateJson) } : {}),
      });
      await installContextUrlGuard(context, policy);
      try {
        const page = await context.newPage();
        await page.goto(urlCheck.normalizedUrl, { waitUntil: "networkidle", timeout: 25_000 });
        const pngBuffer = await page.screenshot({ type: "png", fullPage: false });
        let diffPngBuffer: Buffer | undefined;
        let diffRatio: number | undefined;
        if (params.referencePngBuffer && item.preset === "desktop") {
          const diff = comparePngBuffers(params.referencePngBuffer, pngBuffer, { threshold: 0.02 });
          diffPngBuffer = diff.diffPngBuffer;
          diffRatio = diff.diffRatio;
        }
        results.push({
          preset: item.preset,
          viewport: item.viewport,
          pngBuffer,
          diffPngBuffer,
          diffRatio,
        });
      } finally {
        await context.close();
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}
