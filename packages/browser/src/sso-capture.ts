import { chromium } from "playwright";
import { validateTargetUrl } from "@testmania/core";

/**
 * User-driven manual SSO/Google sign-in session capture.
 * Opens a headed local Chromium browser so the user completes login & MFA directly,
 * then captures Playwright storageState without bypassing provider security controls.
 */
export async function captureManualSsoSession(params: {
  loginUrl: string;
  waitForUrlContains: string;
  timeoutMs?: number;
  allowLocalTargets?: boolean;
}): Promise<string> {
  const check = validateTargetUrl(params.loginUrl, {
    allowLocalTargets: params.allowLocalTargets ?? true,
  });
  if (!check.ok) throw new Error(check.reason);

  const browser = await chromium.launch({ headless: false });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 840 } });
    const page = await context.newPage();
    await page.goto(check.normalizedUrl, { waitUntil: "domcontentloaded" });
    await page.waitForURL((url) => url.toString().includes(params.waitForUrlContains), {
      timeout: params.timeoutMs ?? 180_000,
    });
    const state = await context.storageState();
    return JSON.stringify(state);
  } finally {
    await browser.close();
  }
}
