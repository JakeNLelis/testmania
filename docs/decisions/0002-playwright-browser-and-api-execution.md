# 0002: Playwright for both browser journeys and backend API testing

Date: 2026-12-08
Status: Accepted

## Context

Testmania requires real browser execution (screenshots, DOM inspection, accessibility/layout checks, traces, authentication session reuse) as well as standalone backend/API testing and correlation between UI actions and network traffic.

## Decision

Use Playwright (`playwright`) in `packages/browser` as the unified execution engine for:
1. **Browser journeys & automated discovery**: Isolated `BrowserContext` per run, resilient locator resolution (test ID, role, label, text, CSS), deterministic assertion primitives, observed screen-state capture, console/page error capture, network request/response correlation, optional Playwright trace capture, and multi-viewport responsive screenshots.
2. **Backend/API testing**: Use Playwright's `request.newContext()` (`APIRequestContext`) for standalone HTTP/REST API test scenarios, sharing `storageState` cookies with browser test accounts when requested while running without launching a browser process.

## Considered Options

- **Puppeteer + Stagehand** (used by Open Design AI): Rejected because Puppeteer lacks built-in `storageState`, `APIRequestContext`, tracing (`context.tracing`), multi-browser support, and auto-waiting locators.
- **Separate HTTP client (e.g. Axios/Undici) for API tests**: Rejected as the primary runner because Playwright's `APIRequestContext` natively loads and exports `storageState` in the exact same format as `BrowserContext`, enabling seamless session sharing between API setup/tests and browser journeys.

## Consequences

- Browser and API runs share one dependency, one session-state schema (`storageState`), and consistent timeout/redaction handling.
- Docker images for `apps/worker` must install Chromium system dependencies (`playwright install chromium --with-deps` or Microsoft's Playwright base image), while `apps/server` and `apps/web` stay lightweight without browser binaries.
