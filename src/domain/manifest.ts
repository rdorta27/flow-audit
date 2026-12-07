// SPDX-License-Identifier: MIT
/** A manifest of the files a run wrote and the inputs it read (M5-16). Optional HMAC. */

import type { AuditReport } from "./model.ts";

export interface Manifest {
  schema: "manifest/1";
  run_id: string;
  engine_version: string;
  files: { name: string; sha256: string }[];
  inputs: { name: string; system: string; sha256: string; records: number }[];
  sampling: AuditReport["sampling"] | null;
  /** HMAC-SHA256 of the manifest without this field, when a key was supplied. */
  signature?: string;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Stable text of a manifest before the signature is added. */
export function manifestText(manifest: Omit<Manifest, "signature">): string {
  return JSON.stringify(manifest);
}

export async function signManifest(text: string, key: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function manifestOf(
  report: AuditReport,
  files: { name: string; sha256: string }[],
): Omit<Manifest, "signature"> {
  return {
    schema: "manifest/1",
    run_id: report.run.id,
    engine_version: report.engineVersion,
    files: [...files].sort((a, b) => a.name.localeCompare(b.name)),
    inputs: report.sources.map((source) => ({
      name: source.name,
      system: source.system,
      sha256: source.sha256,
      records: source.records,
    })),
    sampling: report.sampling ?? null,
  };
}
