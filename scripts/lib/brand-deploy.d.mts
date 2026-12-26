export const BRAND_ORIGIN: string;
export const BRAND_PROJECT: string;

export function parseEnvText(text: string): Record<string, string>;

export function resolveCloudflareToken(options?: {
  env?: Record<string, string | undefined>;
  envFile?: string;
}): string | null;

export interface BrandExpectation {
  label: string;
  engine: string;
  root: string;
  weightsSha256: string;
  engineSha256: string;
}

export function brandExpectation(root: string): BrandExpectation;

export interface BrandVerification {
  ok: boolean;
  attempts: number;
  problems: string[];
  observed: Record<string, unknown>;
}

export function verifyBrandMirror(options: {
  expected: BrandExpectation;
  fetchImpl?: typeof fetch;
  origin?: string;
  attempts?: number;
  delayMs?: number;
  now?: () => number;
}): Promise<BrandVerification>;
