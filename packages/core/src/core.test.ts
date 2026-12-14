import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  CreateScenarioInputSchema,
  ProjectIdSchema,
  ScopedRedactor,
  SecretBox,
  createId,
  transitionRun,
  validateTargetDestination,
  validateTargetUrl,
} from "./index.js";

test("branded IDs validate format and reject path traversal", () => {
  const id = createId<"ProjectId">("prj");
  assert.equal(ProjectIdSchema.parse(id), id);
  assert.throws(() => ProjectIdSchema.parse("../etc/passwd"));
  assert.throws(() => ProjectIdSchema.parse("a"));
});

test("run state machine enforces valid lifecycle and prevents cancel overwrite", () => {
  const initial = {
    status: "queued" as const,
    attempt: 1,
    maxRetries: 1,
    claimedBy: null,
    leaseExpiresAt: null,
    cancelRequested: false,
  };

  const claimed = transitionRun(initial, {
    kind: "claim",
    workerId: "w-1",
    leaseExpiresAt: "2026-12-09T00:05:00.000Z",
  });
  assert.equal(claimed.ok, true);
  if (!claimed.ok) return;

  // Different worker cannot start
  const badStart = transitionRun(claimed.next, { kind: "start", workerId: "w-2" });
  assert.equal(badStart.ok, false);

  // Worker cannot complete as passed before entering running
  const badPass = transitionRun(claimed.next, {
    kind: "complete",
    workerId: "w-1",
    outcome: "passed",
  });
  assert.equal(badPass.ok, false);

  const running = transitionRun(claimed.next, { kind: "start", workerId: "w-1" });
  assert.equal(running.ok, true);
  if (!running.ok) return;

  // Cancel requested while running prevents racing worker from completing as passed
  const cancelRequested = transitionRun(running.next, { kind: "request_cancel" });
  assert.equal(cancelRequested.ok, true);
  if (!cancelRequested.ok) return;
  assert.equal(cancelRequested.next.cancelRequested, true);

  const raceComplete = transitionRun(cancelRequested.next, {
    kind: "complete",
    workerId: "w-1",
    outcome: "passed",
  });
  assert.equal(raceComplete.ok, true);
  if (!raceComplete.ok) return;
  assert.equal(raceComplete.next.status, "canceled");

  // Retry succeeds once within budget, then fails once exhausted
  const retried = transitionRun(raceComplete.next, { kind: "retry" });
  assert.equal(retried.ok, true);
  if (!retried.ok) return;
  assert.equal(retried.next.status, "queued");
  assert.equal(retried.next.attempt, 2);

  const canceledAgain = transitionRun(retried.next, { kind: "request_cancel" });
  assert.equal(canceledAgain.ok, true);
  if (!canceledAgain.ok) return;
  const retryExhausted = transitionRun(canceledAgain.next, { kind: "retry" });
  assert.equal(retryExhausted.ok, false);
});

test("URL/SSRF guard blocks metadata, IPv4-mapped IPv6, fe80::/10, and DNS aliases", async () => {
  assert.equal(
    validateTargetUrl("http://127.0.0.1:43199/login", { allowLocalTargets: true }).ok,
    true,
  );
  assert.equal(
    validateTargetUrl("http://127.0.0.1:43199/login", { allowLocalTargets: false }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("http://169.254.169.254/latest/meta-data/", { allowLocalTargets: true }).ok,
    false,
  );
  // IPv4-mapped IPv6 normalized to hex by URL()
  assert.equal(
    validateTargetUrl("http://[::ffff:169.254.169.254]/", { allowLocalTargets: false }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("http://[::ffff:169.254.169.254]/", { allowLocalTargets: true }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("http://[::ffff:10.0.0.1]/", { allowLocalTargets: true }).ok,
    false,
  );
  // fe80::/10 covers fe80..febf including fe90::1
  assert.equal(
    validateTargetUrl("http://[fe90::1]/", { allowLocalTargets: true }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("http://metadata.google.internal/computeMetadata/v1/", { allowLocalTargets: true }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("file:///etc/passwd", { allowLocalTargets: true }).ok,
    false,
  );
  assert.equal(
    validateTargetUrl("https://user:pass@example.com", { allowLocalTargets: true }).ok,
    false,
  );

  // DNS alias resolving to metadata or private IP must be blocked
  const dnsMeta = await validateTargetDestination(
    "http://alias.example.test/secret",
    { allowLocalTargets: true },
    async () => [{ address: "169.254.169.254", family: 4 }],
  );
  assert.equal(dnsMeta.ok, false);

  const dnsFe90 = await validateTargetDestination(
    "http://alias6.example.test/secret",
    { allowLocalTargets: true },
    async () => [{ address: "fe90::1", family: 6 }],
  );
  assert.equal(dnsFe90.ok, false);

  const dnsLocalAllowed = await validateTargetDestination(
    "http://localhost:43199/",
    { allowLocalTargets: true },
    async () => [{ address: "127.0.0.1", family: 4 }],
  );
  assert.equal(dnsLocalAllowed.ok, true);
});

test("SecretBox encrypts, decrypts, detects tampering, and protects keyfile per platform", () => {
  const dir = mkdtempSync(join(tmpdir(), "testmania-secret-"));
  try {
    const keyPath = join(dir, "secret.key");
    const box = SecretBox.fromEnvOrKeyfile(keyPath, "");
    const stat = statSync(keyPath);
    if (process.platform !== "win32") {
      assert.equal(stat.mode & 0o777, 0o600);
    } else {
      assert.ok(stat.isFile());
    }

    const encrypted = box.encrypt("super-secret-token");
    assert.ok(!encrypted.includes("super-secret-token"));
    assert.equal(box.decrypt(encrypted), "super-secret-token");

    // Re-opening from the same keyfile decrypts cleanly
    const box2 = SecretBox.fromEnvOrKeyfile(keyPath, "");
    assert.equal(box2.decrypt(encrypted), "super-secret-token");

    // Tampered ciphertext fails authentication tag check
    const parts = encrypted.split(":");
    const body = parts[3]!;
    parts[3] = `${body[0] === "A" ? "B" : "A"}${body.slice(1)}`;
    assert.throws(() => box.decrypt(parts.join(":")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ScopedRedactor scrubs registered secrets and credential patterns without global leakage", () => {
  const redactorA = new ScopedRedactor();
  redactorA.addSecret("AdminPass!2026");

  const redactorB = new ScopedRedactor();

  const text = "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig password=AdminPass!2026 key=sk-proj-abcdefghijklmnop12345";
  const redactedA = redactorA.redactText(text);
  assert.ok(!redactedA.includes("AdminPass!2026"));
  assert.ok(!redactedA.includes("eyJhbGciOiJIUzI1NiJ9"));
  assert.ok(!redactedA.includes("sk-proj-abcdefghijklmnop12345"));

  // Scoped isolation: redactorB does not know redactorA's literal secret
  assert.ok(redactorB.redactText("AdminPass!2026").includes("AdminPass!2026"));

  const redactedObj = redactorA.redactObject({
    headers: { Cookie: "sid=abc", Authorization: "Bearer xyz", Accept: "application/json" },
    nested: { message: "Used AdminPass!2026 to sign in" },
  });
  assert.equal(redactedObj.headers.Cookie, "[REDACTED]");
  assert.equal(redactedObj.headers.Authorization, "[REDACTED]");
  assert.equal(redactedObj.headers.Accept, "application/json");
  assert.equal(redactedObj.nested.message, "Used [REDACTED] to sign in");
});

test("scenario boundary schema validates browser steps and rejects malformed steps", () => {
  const valid = CreateScenarioInputSchema.parse({
    name: "Login check",
    kind: "browser",
    freshSession: true,
    browserSteps: [
      { kind: "goto", pathOrUrl: "/login" },
      { kind: "assertVisible", selector: "form" },
    ],
  });
  assert.equal(valid.browserSteps.length, 2);
  assert.equal(valid.freshSession, true);

  assert.throws(() =>
    CreateScenarioInputSchema.parse({
      name: "Bad",
      kind: "browser",
      browserSteps: [{ kind: "unknown_step" }],
    }),
  );
});
