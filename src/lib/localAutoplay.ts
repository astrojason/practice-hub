import { readLocalStorageJSON, writeLocalStorageJSON } from "../hooks/useLocalStorageJSON";
import type { Resource, ResourceAutoplay } from "../api/types";
import { inferResourceType } from "../components/session/forms/shared/inferResourceType";

/**
 * Study materials have no `autoplay` field on the backend (only exercise and
 * song resources do), so their per-file "what to do when opened" choice is
 * kept on this computer, keyed by the file path.
 */
const KEY = "ph:resourceAutoplay";

export function readLocalAutoplay(): { value: Record<string, ResourceAutoplay>; error: string | null } {
  return readLocalStorageJSON<Record<string, ResourceAutoplay>>(KEY, {});
}

/** Throws if the choice can't be stored — callers must surface that. */
export function writeLocalAutoplay(path: string, mode: ResourceAutoplay): void {
  const { value, error } = readLocalAutoplay();
  if (error) throw new Error(error);
  writeLocalStorageJSON(KEY, { ...value, [path]: mode });
}

/**
 * A study material's playable resource list — its one url, with its bpm and the
 * Auto-start choice stored on this computer. Every place that opens a study
 * material (its card, a sequential session over a group's children) builds it
 * here so the file opens the same way wherever it's started from.
 */
export function studyMaterialResources(
  material: { url: string | null; type?: string | null; bpm?: number | null },
  localAutoplay: Record<string, ResourceAutoplay>,
): Resource[] {
  if (!material.url) return [];
  return [{
    name: "Open material",
    url: material.url,
    type: inferResourceType(material.url, material.type ?? undefined),
    bpm: material.bpm,
    autoplay: localAutoplay[material.url] ?? null,
  }];
}
