import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface UrlPolicy {
  allowLocalTargets: boolean;
  allowedHosts?: readonly string[];
}

export type UrlValidationResult =
  | { ok: true; normalizedUrl: string; origin: string }
  | { ok: false; reason: string };

const BLOCKED_METADATA_HOSTS = new Set([
  "169.254.169.254",
  "169.254.170.2",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "100.100.100.200",
]);

function isPrivateOrLoopbackIp(host: string): { isLocal: boolean; isMetadata: boolean; isPrivate: boolean } {
  const clean = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (clean === "localhost" || clean === "127.0.0.1" || clean === "::1" || clean === "host.docker.internal") {
    return { isLocal: true, isMetadata: false, isPrivate: true };
  }
  if (BLOCKED_METADATA_HOSTS.has(clean)) {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }
  if (clean === "0.0.0.0" || clean === "::") {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }
  // IPv4 CIDR checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 127) return { isLocal: true, isMetadata: false, isPrivate: true };
    if (a === 169 && b === 254) return { isLocal: false, isMetadata: true, isPrivate: true };
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return { isLocal: false, isMetadata: false, isPrivate: true };
    }
    if (a === 0 || (a === 100 && b >= 64 && b <= 127)) {
      return { isLocal: false, isMetadata: false, isPrivate: true };
    }
  }
  // IPv6 link-local (fe80::/10), unique local (fc00::/7), IPv4-mapped loopback/link-local
  if (
    clean.startsWith("fe80:") ||
    clean.startsWith("fc") ||
    clean.startsWith("fd") ||
    clean.startsWith("::ffff:127.") ||
    clean.startsWith("::ffff:169.254.") ||
    clean.startsWith("::ffff:10.") ||
    clean.startsWith("::ffff:192.168.")
  ) {
    const isMetadata = clean.startsWith("fe80:") || clean.startsWith("::ffff:169.254.");
    return { isLocal: clean.startsWith("::ffff:127."), isMetadata, isPrivate: true };
  }
  if (clean.endsWith(".internal") || clean.endsWith(".local")) {
    return { isLocal: false, isMetadata: false, isPrivate: true };
  }
  return { isLocal: false, isMetadata: false, isPrivate: false };
}

/**
 * Validates target URLs against SSRF, cloud metadata, and disallowed schemes.
 * Local mode explicitly permits local test targets while still blocking cloud metadata endpoints.
 */
export function validateTargetUrl(rawUrl: string, policy: UrlPolicy): UrlValidationResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, reason: "Invalid URL syntax" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, reason: `Disallowed URL scheme "${parsed.protocol}"; only http: and https: are permitted` };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Embedded credentials in URLs are not permitted" };
  }

  const host = parsed.hostname.toLowerCase();
  const classification = isPrivateOrLoopbackIp(host);

  if (classification.isMetadata) {
    return { ok: false, reason: `Blocked cloud metadata or unspecified address "${host}"` };
  }

  const explicitlyAllowed = (policy.allowedHosts ?? []).some(
    (entry) => entry.toLowerCase() === host || entry.toLowerCase() === parsed.host.toLowerCase(),
  );

  if (classification.isPrivate && !explicitlyAllowed) {
    if (classification.isLocal && policy.allowLocalTargets) {
      return { ok: true, normalizedUrl: parsed.toString(), origin: parsed.origin };
    }
    return {
      ok: false,
      reason: `Private or local host "${host}" is blocked by current URL policy`,
    };
  }

  return { ok: true, normalizedUrl: parsed.toString(), origin: parsed.origin };
}

export function resolveTargetUrl(baseUrl: string, pathOrUrl: string, policy: UrlPolicy): UrlValidationResult {
  let resolved: string;
  try {
    resolved = new URL(pathOrUrl, baseUrl).toString();
  } catch {
    return { ok: false, reason: `Could not resolve "${pathOrUrl}" against "${baseUrl}"` };
  }
  return validateTargetUrl(resolved, policy);
}

/**
 * AES-256-GCM authenticated secret encryption at rest.
 * Key comes from TESTMANIA_SECRET_KEY (hex/utf8) or a persisted 0600 local keyfile.
 */
export class SecretBox {
  private readonly key: Buffer;

  constructor(keyMaterial: Buffer) {
    if (keyMaterial.length !== 32) {
      throw new Error("SecretBox requires a 32-byte key");
    }
    this.key = keyMaterial;
  }

  static fromKeyString(rawKey: string): SecretBox {
    const trimmed = rawKey.trim();
    if (/^[0-9a-f]{64}$/i.test(trimmed)) {
      return new SecretBox(Buffer.from(trimmed, "hex"));
    }
    return new SecretBox(createHash("sha256").update(trimmed, "utf8").digest());
  }

  static fromEnvOrKeyfile(keyFilePath: string, envKey = process.env.TESTMANIA_SECRET_KEY): SecretBox {
    if (envKey && envKey.trim().length > 0) {
      return SecretBox.fromKeyString(envKey);
    }
    if (existsSync(keyFilePath)) {
      const hex = readFileSync(keyFilePath, "utf8").trim();
      return SecretBox.fromKeyString(hex);
    }
    mkdirSync(dirname(keyFilePath), { recursive: true });
    const generated = randomBytes(32).toString("hex");
    writeFileSync(keyFilePath, `${generated}\n`, { mode: 0o600 });
    try {
      chmodSync(keyFilePath, 0o600);
    } catch {
      // Non-POSIX filesystems may ignore chmod.
    }
    return SecretBox.fromKeyString(generated);
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
  }

  decrypt(encoded: string): string {
    const parts = encoded.split(":");
    if (parts.length !== 4 || parts[0] !== "v1") {
      throw new Error("Unsupported secret ciphertext format");
    }
    const iv = Buffer.from(parts[1]!, "base64url");
    const tag = Buffer.from(parts[2]!, "base64url");
    const ciphertext = Buffer.from(parts[3]!, "base64url");
    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error("Invalid secret ciphertext parameters");
    }
    const decipher = createDecipheriv("aes-256-gcm", this.key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  }
}

const SENSITIVE_KEY_PATTERN =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[-_]?key|password|passwd|secret|token|access[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|session[-_]?id)$/i;

const SECRET_VALUE_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bBasic\s+[A-Za-z0-9+/=]{8,}/gi,
  /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /([?&](?:token|access_token|api_key|apikey|password|secret|code)=)[^&\s]+/gi,
];

/**
 * Per-run/per-operation redactor. Never shared as a mutable global singleton so secrets
 * registered for one run cannot leak across unrelated executions.
 */
export class ScopedRedactor {
  private readonly literals = new Set<string>();

  addSecret(value: string | null | undefined): void {
    if (!value) return;
    const trimmed = value.trim();
    if (trimmed.length >= 4) {
      this.literals.add(trimmed);
    }
  }

  redactText(input: string): string {
    let output = input;
    for (const secret of this.literals) {
      if (output.includes(secret)) {
        output = output.split(secret).join("[REDACTED]");
      }
    }
    for (const pattern of SECRET_VALUE_PATTERNS) {
      output = output.replace(pattern, (match, prefix?: string) => {
        if (prefix && typeof prefix === "string" && match.startsWith(prefix)) {
          return `${prefix}[REDACTED]`;
        }
        return "[REDACTED]";
      });
    }
    return output;
  }

  redactObject<T>(value: T): T {
    if (typeof value === "string") {
      return this.redactText(value) as T;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.redactObject(item)) as T;
    }
    if (value !== null && typeof value === "object") {
      const result: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
          result[key] = "[REDACTED]";
        } else {
          result[key] = this.redactObject(entry);
        }
      }
      return result as T;
    }
    return value;
  }
}

export function maskSecretPreview(secret: string | null | undefined): string | null {
  if (!secret) return null;
  const trimmed = secret.trim();
  if (trimmed.length <= 6) return "••••••";
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`;
}
