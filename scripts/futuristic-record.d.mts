// Types for the shared FUTURISTIC record builder (scripts/futuristic-record.mjs).
//
// The module stays plain JavaScript so the publisher and the watchdog — two
// Node scripts that must agree exactly — can import it with no build step.
// This declaration gives the TypeScript tests the same shape, so a change to
// the record's fields is a compile error rather than a silent divergence.

export interface FutureRecord {
  run_id: string;
  theme: string;
  prompt: string;
  model: string | null;
  duration_s: number | null;
  video: {
    r2_url?: string;
    sha256?: string;
    bytes?: number;
  };
  platforms: Array<{ platform: string; id: string; url?: string }>;
  drive?: Record<string, string>;
}

/** Where each measured field came from: null means "never measured". */
export interface FutureRecordMeasured {
  model: "ledger" | "media-meta" | null;
  seconds: "ledger" | "media-meta" | null;
  videoDigest: boolean;
}

export interface BuiltRecord {
  record: FutureRecord;
  measured: FutureRecordMeasured;
}

export const MEDIA_ROOT: string;
export const VETTED_MODELS_PATH: string;
export const DEFAULT_DURATION_S: number;

export function sha256File(path: string): string;

export function vettedModelPatterns(root: string): RegExp[];

export function isVettedModel(model: unknown, patterns: RegExp[]): boolean;

export function buildRecord(
  d: Record<string, unknown>,
  opts?: { defaultSeconds?: number | null },
): BuiltRecord | null;

export function recordForRun(d: Record<string, unknown>): FutureRecord | null;

export function stableStringify(value: unknown): string;

/** The problems found between an anchored record and the measured one. */
export function compareRecord(anchoredBody: unknown, built: BuiltRecord): string[];
