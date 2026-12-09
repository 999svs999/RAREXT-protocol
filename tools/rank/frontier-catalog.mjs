#!/usr/bin/env node
/**
 * frontier-catalog.mjs — the ONE rival catalog.
 *
 * The runner asks these models; the log parser reads the lines they printed.
 * If the two kept their own lists, a model could be renamed in one place and
 * the ledger would key on a name that no longer exists — a silent hole in the
 * evidence. So the catalog lives here and both sides import it.
 *
 * Every entry names the provider it is reached at, the label the runner prints
 * (label → id is what the log parser reverses), and the note the receipt
 * publishes.
 */
export const PROVIDERS = {
  groq: { base: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY", name: "groq" },
  openrouter: { base: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY", name: "openrouter" },
  gemini: { base: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY", name: "google" },
  // agnes is reached through the NVIDIA-compatible hub whose base URL the
  // operator's environment supplies.
  agnes: { base: null, key: "NVIDIA_API_KEY", name: "agnes" },
};

export const CATALOG = [
  { id: "openai/gpt-oss-120b", provider: "groq", label: "gpt-oss-120b (120B) @ groq", note: "open-weight 120B reasoning model, served live by Groq", params: { reasoning_effort: "low" } },
  { id: "openai/gpt-oss-20b", provider: "groq", label: "gpt-oss-20b (20B) @ groq", note: "open-weight 20B model, served live by Groq", params: { reasoning_effort: "low" } },
  // qwen3.8-27b publishes a 1000-token/minute OUTPUT budget on Groq, which is
  // tighter than the org's 8000-token/minute limit. The runner paces to it.
  { id: "qwen/qwen3.8-27b", provider: "groq", label: "qwen3.8-27b (27B) @ groq", note: "27B model, served live by Groq", otpmLimit: 1000 },
  { id: "agnes-3.0-pro", provider: "agnes", label: "agnes-3.0-pro @ agnes", note: "the operator's hosted pro endpoint" },
  { id: "agnes-2.5-pro", provider: "agnes", label: "agnes-2.5-pro @ agnes", note: "the operator's hosted pro endpoint, previous generation" },
  { id: "agnes-3.0-flash", provider: "agnes", label: "agnes-3.0-flash @ agnes", note: "the operator's hosted fast endpoint" },
  { id: "nvidia/nemotron-3-ultra-550b-a55b:free", provider: "openrouter", label: "nemotron-3-ultra-550b (550B) @ openrouter:free", note: "550B frontier-scale open model, OpenRouter free tier" },
  { id: "nvidia/nemotron-3.5-super-vl:free", provider: "openrouter", label: "nemotron-3.5-super-vl (vision) @ openrouter:free", note: "vision-language frontier-scale model, OpenRouter free tier" },
  { id: "gemini-2.5-pro", provider: "gemini", label: "gemini-2.5-pro @ google", note: "closed frontier model, Google AI Studio" },
];

/** label → model id, as printed by the runner and read back by the log parser. */
export const LABEL_TO_ID = new Map(CATALOG.map((entry) => [entry.label, entry.id]));
