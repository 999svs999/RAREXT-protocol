// Types for the browser measurement module (apps/web/public/future-frame-measure.js).
//
// The module stays plain JavaScript so the published page loads it directly
// from the mirror with no build step and no bundler in the loop — but the
// TypeScript test that calls the SAME function still gets types. One source,
// two runtimes, no drift between them.

export interface FutureFrameRow {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface FutureFrameArtifact {
  name: string | null;
  factors: number | null;
  context: number;
  weights: string;
  engine: string;
}

export interface FutureFrameMeasurement {
  ok: boolean;
  rows: FutureFrameRow[];
  artifact: FutureFrameArtifact;
}

export function measureFutureFrame(opts: {
  engineSource: string;
  weightsBytes: Uint8Array;
  pinnedWeights?: string;
}): Promise<FutureFrameMeasurement>;
