import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { userInfo } from "node:os";
import { dirname } from "node:path";

export interface UrlPolicy {
  allowLocalTargets: boolean;
  allowedHosts?: readonly string[];
}

export type UrlValidationResult =
  | { ok: true; normalizedUrl: string; origin: string }
  | { ok: false; reason: string };

export interface AddressClassification {
  isLocal: boolean;
  isMetadata: boolean;
  isPrivate: boolean;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const BLOCKED_METADATA_HOSTS = new Set([
  "169.254.169.254",
  "169.254.170.2",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
  "100.100.100.200",
]);

function classifyIpv4Parts(a: number, b: number, c: number, d: number): AddressClassification {
  if (a === 169 && b === 254) {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }
  if (a === 100 && b === 100 && c === 100 && d === 200) {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }
  if (a === 0) {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }
  if (a === 127) {
    return { isLocal: true, isMetadata: false, isPrivate: true };
  }
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return { isLocal: false, isMetadata: false, isPrivate: true };
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return { isLocal: false, isMetadata: false, isPrivate: true };
  }
  return { isLocal: false, isMetadata: false, isPrivate: false };
}

function parseIpv6Groups(raw: string): number[] | null {
  const withoutZone = raw.split("%")[0] ?? raw;
  const parts = withoutZone.toLowerCase().split("::");
  if (parts.length > 2) return null;

  const parseSegment = (segment: string): number[] | null => {
    if (!segment) return [];
    const tokens = segment.split(":");
    const out: number[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i]!;
      if (tok.includes(".")) {
        if (i !== tokens.length - 1) return null;
        const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(tok);
        if (!v4) return null;
        const octets = [Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4])];
        if (octets.some((o) => o < 0 || o > 255)) return null;
        out.push((octets[0]! << 8) | octets[1]!, (octets[2]! << 8) | octets[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        out.push(parseInt(tok, 16));
      }
    }
    return out;
  };

  if (parts.length === 1) {
    const groups = parseSegment(parts[0]!);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSegment(parts[0]!);
  const right = parseSegment(parts[1]!);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function classifyAddress(rawHost: string): AddressClassification {
  const clean = rawHost.replace(/^\[|\]$/g, "").split("%")[0]!.toLowerCase();
  if (clean === "localhost" || clean === "host.docker.internal") {
    return { isLocal: true, isMetadata: false, isPrivate: true };
  }
  if (BLOCKED_METADATA_HOSTS.has(clean)) {
    return { isLocal: false, isMetadata: true, isPrivate: true };
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(clean);
  if (ipv4Match) {
    return classifyIpv4Parts(
      Number(ipv4Match[1]),
      Number(ipv4Match[2]),
      Number(ipv4Match[3]),
      Number(ipv4Match[4]),
    );
  }

  const v6 = parseIpv6Groups(clean);
  if (v6) {
    // :: (unspecified)
    if (v6.every((g) => g === 0)) {
      return { isLocal: false, isMetadata: true, isPrivate: true };
    }
    // ::1 (loopback)
    if (v6.slice(0, 7).every((g) => g === 0) && v6[7] === 1) {
      return { isLocal: true, isMetadata: false, isPrivate: true };
    }
    // ::ffff:0:0/96 (IPv4-mapped IPv6, including normalized hex like ::ffff:a9fe:a9fe)
    if (v6.slice(0, 5).every((g) => g === 0) && v6[5] === 0xffff) {
      const a = (v6[6]! >> 8) & 0xff;
      const b = v6[6]! & 0xff;
      const c = (v6[7]! >> 8) & 0xff;
      const d = v6[7]! & 0xff;
      return classifyIpv4Parts(a, b, c, d);
    }
    // fe80::/10 (link-local, fe80 .. febf)
    if ((v6[0]! & 0xffc0) === 0xfe80) {
      return { isLocal: false, isMetadata: true, isPrivate: true };
    }
    // fc00::/7 (unique local IPv6)
    if ((v6[0]! & 0xfe00) === 0xfc00) {
      return { isLocal: false, isMetadata: false, isPrivate: true };
    }
    // ff00::/8 (multicast)
    if ((v6[0]! & 0xff00) === 0xff00) {
      return { isLocal: false, isMetadata: false, isPrivate: true };
    }
  }

  if (clean.endsWith(".internal") || clean.endsWith(".local")) {
    return { isLocal: false, isMetadata: false, isPrivate: true };
  }
  return { isLocal: false, isMetadata: false, isPrivate: false };
}

function checkClassifiedHost(
  host: string,
  hostWithPort: string,
  classification: AddressClassification,
  policy: UrlPolicy,
): string | null {
  if (classification.isMetadata) {
    return `Blocked cloud metadata, link-local, or unspecified address "${host}"`;
  }
  const explicitlyAllowed = (policy.allowedHosts ?? []).some(
    (entry) => entry.toLowerCase() === host || entry.toLowerCase() === hostWithPort,
  );
  if (classification.isPrivate && !explicitlyAllowed) {
    if (classification.isLocal && policy.allowLocalTargets) {
      return null;
    }
    return `Private or local host "${host}" is blocked by current URL policy`;
  }
  return null;
}

/**
 * Validates target URLs lexically against SSRF, cloud metadata, IPv4-mapped IPv6,
 * link-local IPv6, and disallowed schemes.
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
  const classification = classifyAddress(host);
  const failure = checkClassifiedHost(host, parsed.host.toLowerCase(), classification, policy);
  if (failure) {
    return { ok: false, reason: failure };
  }

  return { ok: true, normalizedUrl: parsed.toString(), origin: parsed.origin };
}

/**
 * Validates both the lexical URL and all DNS-resolved destination IP addresses
 * to prevent DNS aliases or rebinding from reaching blocked internal/metadata targets.
 */
export async function validateTargetDestination(
  rawUrl: string,
  policy: UrlPolicy,
  lookupFn: DnsLookupFn = (hostname, opts) => dnsLookup(hostname, opts),
): Promise<UrlValidationResult> {
  const lexical = validateTargetUrl(rawUrl, policy);
  if (!lexical.ok) return lexical;

  const parsed = new URL(lexical.normalizedUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (isIP(host) !== 0) {
    return lexical;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(host, { all: true });
  } catch (error) {
    return {
      ok: false,
      reason: `DNS resolution failed for "${host}": ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (records.length === 0) {
    return { ok: false, reason: `DNS resolution returned no addresses for "${host}"` };
  }

  for (const record of records) {
    const classification = classifyAddress(record.address);
    const failure = checkClassifiedHost(
      record.address,
      parsed.host.toLowerCase(),
      classification,
      policy,
    );
    if (failure) {
      return { ok: false, reason: `Resolved destination for "${host}" blocked: ${failure}` };
    }
  }

  return lexical;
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

export function protectSecretFile(filePath: string, platform: NodeJS.Platform = process.platform): {
  platform: NodeJS.Platform;
  restricted: boolean;
} {
  if (platform === "win32") {
    try {
      const username = userInfo().username;
      execFileSync("icacls", [filePath, "/inheritance:r", "/grant:r", `${username}:(R,W)`], {
        stdio: "ignore",
      });
      return { platform, restricted: true };
    } catch {
      return { platform, restricted: false };
    }
  }
  chmodSync(filePath, 0o600);
  return { platform, restricted: true };
}

/**
 * AES-256-GCM authenticated secret encryption at rest.
 * Key comes from TESTMANIA_SECRET_KEY (hex/utf8) or a persisted local keyfile.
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
    protectSecretFile(keyFilePath);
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
