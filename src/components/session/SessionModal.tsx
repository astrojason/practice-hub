import { useEffect, useState, useLayoutEffect } from "react";
import { ArrowTopRightOnSquareIcon, FolderOpenIcon, XMarkIcon } from "@heroicons/react/16/solid";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ErrorModal } from "../ErrorModal";
import type { Resource } from "../../api/types";

// Infer file type from extension — GP files open in the tab player, others in the media player.
function fileTypeFromPath(path: string): "audio" | "video" | "guitar_pro" {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (["gp", "gp3", "gp4", "gp5", "gpx"].includes(ext)) return "guitar_pro";
  if (["mp4", "mov", "webm", "m4v"].includes(ext)) return "video";
  return "audio";
}

interface FolderEntry {
  path: string;
  filename: string;
}

interface LocalFolderResourceProps {
  name: string;
  folderPath: string;
  onOpenFile?: (path: string, mediaType: "audio" | "video") => void;
  onGpView?: (path: string, resources?: Resource[]) => void;
}

function LocalFolderResource({ name, folderPath, onOpenFile, onGpView }: LocalFolderResourceProps) {
  const [files, setFiles] = useState<FolderEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded || files !== null) return;
    invoke<string>("list_local_folder", { path: folderPath })
      .then((json) => setFiles(JSON.parse(json) as FolderEntry[]))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [expanded, files, folderPath]);

  return (
    <div className="modal-resource-folder">
      <button
        className="modal-resource-link modal-resource-link--folder-toggle"
        onClick={() => setExpanded((v) => !v)}
      >
        <FolderOpenIcon style={{ width: 11, height: 11 }} />
        {name}
        <span className="modal-resource-folder-arrow">{expanded ? "▾" : "▸"}</span>
      </button>
      {expanded && (
        <div className="modal-resource-folder-files">
          {error && <span className="modal-resource-folder-error">{error}</span>}
          {!error && files === null && <span className="modal-resource-folder-loading">Loading…</span>}
          {!error && files !== null && files.length === 0 && (
            <span className="modal-resource-folder-empty">No media files found</span>
          )}
          {!error && files !== null && files.map((f) => {
            const ft = fileTypeFromPath(f.path);
            return (
              <button
                key={f.path}
                className="modal-resource-link modal-resource-link--local modal-resource-folder-file"
                onClick={() => ft === "guitar_pro" ? onGpView?.(f.path) : onOpenFile?.(f.path, ft)}
              >
                {f.filename}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface ResourceLinksProps {
  resources: Resource[];
  onOpenFile?: (path: string, mediaType: "audio" | "video", itemKey?: string, resources?: Resource[]) => void;
  onGpView?: (path: string, resources?: Resource[]) => void;
  /** Called after a local file/folder resource is opened for playback — lets callers e.g. hide a wrapping modal. Not called for external links or GP files. */
  onLocalMediaOpen?: () => void;
}

/**
 * Renders a resource list (local files/folders, Guitar Pro files, external links).
 * Shared between SessionModal and the in-app MediaPlayer so resources stay reachable
 * while a local file is already playing.
 */
/** What a link shows: its name; with no name, "Lick Library" for that site, otherwise the site's address. */
export function resourceLinkLabel(r: { name?: string | null; url: string }): string {
  const name = (r.name ?? "").trim();
  if (name) return name;
  let host = "";
  try {
    host = new URL(r.url).hostname.replace(/^www\./, "");
  } catch {
    return r.url;
  }
  return host === "licklibrary.com" || host.endsWith(".licklibrary.com") ? "Lick Library" : host || r.url;
}

export function ResourceLinks({ resources, onOpenFile, onGpView, onLocalMediaOpen }: ResourceLinksProps) {
  const [error, setError] = useState<string | null>(null);

  if (resources.length === 0) return null;

  return (
    <div className="modal-resource-links">
      {resources.map((r) => {
        if (r.type === "local_folder") {
          return (
            <LocalFolderResource
              key={r.url}
              name={r.name}
              folderPath={r.url}
              onOpenFile={onOpenFile ? (path, mt) => { onOpenFile(path, mt, undefined, resources); onLocalMediaOpen?.(); } : undefined}
              onGpView={onGpView ? (path) => onGpView(path, resources) : undefined}
            />
          );
        }
        if (r.type === "local_file") {
          const ft = fileTypeFromPath(r.url);
          return (
            <button
              key={r.url}
              className="modal-resource-link modal-resource-link--local"
              onClick={() => {
                if (ft === "guitar_pro") {
                  // Opens in the in-app tab player (an overlay), with the
                  // item's other resources available as a backing recording.
                  onGpView?.(r.url, resources);
                } else {
                  onOpenFile?.(r.url, ft, undefined, resources);
                  onLocalMediaOpen?.();
                }
              }}
            >
              <FolderOpenIcon style={{ width: 11, height: 11 }} />
              {r.name}
            </button>
          );
        }
        if (r.type === "guitar_pro") {
          return (
            <button
              key={r.url}
              className="modal-resource-link modal-resource-link--local"
              onClick={() => onGpView?.(r.url, resources)}
            >
              <FolderOpenIcon style={{ width: 11, height: 11 }} />
              {r.name}
            </button>
          );
        }
        // All other types (url, youtube, unknown) → system browser
        return (
          <button
            key={r.url}
            className="modal-resource-link"
            onClick={() => {
              openUrl(r.url).catch((err) => setError(err instanceof Error ? err.message : String(err)));
            }}
          >
            <ArrowTopRightOnSquareIcon style={{ width: 11, height: 11 }} />
            {resourceLinkLabel(r)}
          </button>
        );
      })}
      {error && <ErrorModal error={error} onDismiss={() => setError(null)} />}
    </div>
  );
}

interface Props {
  title: string;
  subtitle?: string;
  resources?: Resource[];
  onClose: () => void;
  onOpenFile?: (path: string, mediaType: "audio" | "video", itemKey?: string, resources?: Resource[]) => void;
  onGpView?: (path: string, resources?: Resource[]) => void;
  /** Called instead of onClose when a resource opens media, so callers can distinguish "hide while media plays" from an explicit close/cancel. Defaults to onClose. */
  onMediaOpen?: () => void;
  children: React.ReactNode;
}

export function SessionModal({ title, subtitle, resources, onClose, onOpenFile, onGpView, onMediaOpen, children }: Props) {
  const closeForMedia = onMediaOpen ?? onClose;
  // A layout effect, so Escape works from the moment the dialog is on screen.
  useLayoutEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title-group">
            <h2 className="modal-title">{title}</h2>
            {subtitle && <span className="modal-subtitle">{subtitle}</span>}
          </div>
          <button className="btn-ghost modal-close" onClick={onClose} title="Close">
            <XMarkIcon />
          </button>
        </div>

        {resources && resources.length > 0 && (
          <div className="modal-resources">
            <span className="modal-section-label">Resources</span>
            <ResourceLinks
              resources={resources}
              onOpenFile={onOpenFile}
              onGpView={onGpView}
              onLocalMediaOpen={closeForMedia}
            />
          </div>
        )}

        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
