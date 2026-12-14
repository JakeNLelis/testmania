import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { type ArtifactId, isSafeId } from "@testmania/core";
import type { ArtifactStore } from "./types.js";

export function isContainedPath(
  rootDir: string,
  targetPath: string,
  pathApi: Pick<typeof import("node:path"), "relative" | "isAbsolute"> = { relative, isAbsolute },
): boolean {
  const rel = pathApi.relative(rootDir, targetPath);
  return rel === "" || (!rel.startsWith("..") && !pathApi.isAbsolute(rel));
}

export class FilesystemArtifactStore implements ArtifactStore {
  private readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = resolve(rootDir);
  }

  private resolveArtifactPath(artifactId: ArtifactId): string {
    if (!isSafeId(artifactId)) {
      throw new Error(`Unsafe artifact ID "${artifactId}"`);
    }
    const target = resolve(this.rootDir, artifactId);
    if (!isContainedPath(this.rootDir, target)) {
      throw new Error("Artifact path traversal detected");
    }
    return target;
  }

  async put(artifactId: ArtifactId, data: Buffer): Promise<{ byteLength: number; sha256: string }> {
    await mkdir(this.rootDir, { recursive: true });
    const filePath = this.resolveArtifactPath(artifactId);
    const sha256 = createHash("sha256").update(data).digest("hex");
    await writeFile(filePath, data, { mode: 0o600 });
    return { byteLength: data.byteLength, sha256 };
  }

  async get(artifactId: ArtifactId): Promise<Buffer | null> {
    const filePath = this.resolveArtifactPath(artifactId);
    try {
      return await readFile(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  async delete(artifactId: ArtifactId): Promise<void> {
    const filePath = this.resolveArtifactPath(artifactId);
    await rm(filePath, { force: true });
  }
}
