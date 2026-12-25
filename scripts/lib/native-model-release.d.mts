export const ROOT: string;
export const DEFAULT_LABEL: string;
export const MODEL_FILES: {
  engine: string;
  infer: string;
  card: string;
  checksums: string;
  license: string;
};

export interface NativeReport {
  kind: string;
  label: string;
  container: string;
  containerSha256: string;
  containerBytes: number;
  params: number;
  config: {
    context: number;
    dim: number;
    hidden: number;
    steps: number;
    batch: number;
    lr: number;
    seed: number;
    vocab: number;
  };
  corpus: { path: string; bytes: number; sha256: string };
  lineage: {
    pretrained: boolean;
    externalModelBytes: number;
    initialization: string;
    corpus: string;
    trainedBy: string;
  };
  final: { heldLoss: number; bitsPerByte: number; seconds: number };
  history: unknown[];
}

export interface NativeHeader {
  kind: string;
  architecture: string;
  label: string;
  context: number;
  dim: number;
  hidden: number;
  vocab: number;
  bos: number;
  bytes: number[];
  tensors: { name: string; shape: number[]; offset: number; bytes: number }[];
  dataBytes: number;
  training: {
    corpus: string;
    corpusSha256: string;
    corpusBytes: number;
    seed: number;
    steps: number;
    batch: number;
    learningRate: number;
    finalHeldLoss: number;
    finalHeldBitsPerByte: number;
  };
  lineage: { pretrained: boolean; externalModelBytes: number };
}

export interface NativeModel {
  root: string;
  label: string;
  bytes: Buffer;
  digest: string;
  header: NativeHeader;
  report: NativeReport;
  corpus: Buffer;
  corpusDigest: string;
  engineBytes: Buffer;
  engineDigest: string;
  containerPath: string;
  reportPath: string;
  corpusPath: string;
  enginePath: string;
  source: { container: string; report: string; corpus: string; engine: string };
}

export interface NativeRun {
  info: { lineage: { pretrained: boolean; externalModelBytes: number }; parameters: number };
  prompt: string;
  steps: number;
  text: string;
  tokens: number;
  finishReason: string;
}

export interface BuildResult {
  model: NativeModel;
  run: NativeRun;
  outDir: string;
  manifest: Record<string, unknown>;
}

export interface InstallResult {
  model: NativeModel;
  run: NativeRun;
  repoDir: string;
  repoFiles: string[];
  siteFiles: string[];
  pageSha256: string;
}

export function sha256Hex(bytes: Uint8Array | Buffer | string): string;
export function isSafeLabel(label: unknown): label is string;
export function parseNativeContainer(bytes: Buffer): NativeHeader;
export function loadNativeEngine(engineSource: string): {
  describe(handle: unknown): NativeRun["info"];
  run(handle: unknown, input: Record<string, unknown>): { text: string; tokens: number[]; finishReason: string };
};
export function loadNativeModel(options?: {
  root?: string;
  label?: string;
  containerPath?: string;
  reportPath?: string;
  corpusPath?: string;
  enginePath?: string;
}): NativeModel;
export function inspectNativeRun(model: NativeModel): NativeRun;
export function renderModelCard(model: NativeModel, run: NativeRun): string;
export function renderRepoReadme(model: NativeModel, run: NativeRun): string;
export function renderInferScript(label: string): string;
export function renderKaggleMetadata(model: NativeModel, owner?: string): string;
export function renderNetworkBundle(model: NativeModel): string;
export function renderModelPage(model: NativeModel): string;
export function buildModelRelease(options?: {
  root?: string;
  label?: string;
  model?: NativeModel;
  run?: NativeRun;
  outDir?: string;
  kaggleOwner?: string;
}): BuildResult;
export function installModelArtifacts(options?: {
  root?: string;
  label?: string;
  model?: NativeModel;
  run?: NativeRun;
}): InstallResult;
