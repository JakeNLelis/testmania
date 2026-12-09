import { randomUUID } from "node:crypto";
import { z } from "zod";

export type Brand<T, B extends string> = T & { readonly __brand: B };

export type ProjectId = Brand<string, "ProjectId">;
export type EnvironmentId = Brand<string, "EnvironmentId">;
export type AccountId = Brand<string, "AccountId">;
export type SuiteId = Brand<string, "SuiteId">;
export type ScenarioId = Brand<string, "ScenarioId">;
export type RunId = Brand<string, "RunId">;
export type ScreenId = Brand<string, "ScreenId">;
export type TransitionId = Brand<string, "TransitionId">;
export type ArtifactId = Brand<string, "ArtifactId">;
export type BaselineId = Brand<string, "BaselineId">;
export type ReviewId = Brand<string, "ReviewId">;
export type AnnotationId = Brand<string, "AnnotationId">;
export type ProviderId = Brand<string, "ProviderId">;

const SAFE_ID_REGEX = /^[a-z0-9][a-z0-9_-]{2,80}$/i;

function brandedIdSchema<B extends string>(label: B) {
  return z
    .string()
    .trim()
    .regex(SAFE_ID_REGEX, `Invalid ${label} format`)
    .transform((value) => value as Brand<string, B>);
}

export const ProjectIdSchema = brandedIdSchema("ProjectId");
export const EnvironmentIdSchema = brandedIdSchema("EnvironmentId");
export const AccountIdSchema = brandedIdSchema("AccountId");
export const SuiteIdSchema = brandedIdSchema("SuiteId");
export const ScenarioIdSchema = brandedIdSchema("ScenarioId");
export const RunIdSchema = brandedIdSchema("RunId");
export const ScreenIdSchema = brandedIdSchema("ScreenId");
export const TransitionIdSchema = brandedIdSchema("TransitionId");
export const ArtifactIdSchema = brandedIdSchema("ArtifactId");
export const BaselineIdSchema = brandedIdSchema("BaselineId");
export const ReviewIdSchema = brandedIdSchema("ReviewId");
export const AnnotationIdSchema = brandedIdSchema("AnnotationId");
export const ProviderIdSchema = brandedIdSchema("ProviderId");

export function createId<B extends string>(prefix: string): Brand<string, B> {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}` as Brand<string, B>;
}

export function isSafeId(input: string): boolean {
  return SAFE_ID_REGEX.test(input);
}
