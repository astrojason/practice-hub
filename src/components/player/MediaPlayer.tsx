import {
  useEffect,
  useRef,
  useState,
  useCallback,
  type ChangeEvent,
  type MouseEvent,
} from "react";
import { XMarkIcon, BackwardIcon, ForwardIcon } from "@heroicons/react/16/solid";
import { useAudioEngine, assetUrl } from "./useAudioEngine";
import { useMetronomeEngine } from "./useMetronomeEngine";
import { useMarkers, type WaveMarker } from "./useMarkers";
import { useRegions, type Region } from "./useRegions";
import { RegionsEditorModal, type RegionEdit } from "./RegionsEditorModal";
import { PositiveIntInput } from "./PositiveIntInput";
import { OptionalMinutesInput } from "./OptionalMinutesInput";
import { OptionalIntInput } from "./OptionalIntInput";
import { useShortcuts, shortcutMeta, shortcutOrder } from "./useShortcuts";
import { seekVideo, getVideoTime } from "./videoSeek";
import { useStems, STEM_NAMES, STEM_LABELS } from "./useStems";
import { readLocalStorageJSON, writeLocalStorageJSON } from "../../hooks/useLocalStorageJSON";
import { ErrorModal } from "../ErrorModal";
import { ConfirmModal } from "../ConfirmModal";
import { ResourceLinks } from "../session/SessionModal";
import type { Resource } from "../../api/types";

// ─── Types ────────────────────────────────────────────────────────────────────

type PlayerMediaType = "audio" | "video";

interface Props {
  filePath: string;
  mediaType: PlayerMediaType;
  itemName: string;
  onClose: () => void;
  /** Session practice timer for the item associated with this file */
  timerElapsed?: number;
  /** When playing a child item: the parent's total for today (saved + running), shown as child/parent. */
  parentTimerElapsed?: number;
  isTimerActive?: boolean;
  /** When set, automatically seeks to and activates the region matching this section id */
  activeSectionId?: number | null;
  /** Auth token — required for DB region save/delete */
  token?: string;
  /** Song ID — when provided, regions are synced to the DB as song sections */
  songId?: number;
  /** The playing item's resources — lets the player swap between an item's files or open its external links without stopping playback. */
  resources?: Resource[];
  onOpenFile?: (path: string, mediaType: "audio" | "video", itemKey?: string, resources?: Resource[]) => void;
  onGpView?: (path: string, resources?: Resource[]) => void;
  /** Opens the owning item's edit form over the player, so the open resource (name, bpm, autoplay…) can be edited without stopping playback. */
  onEditResource?: () => void;
}

interface Preset {
  filePath: string;
  mediaType: string;
  playbackSpeed: number;
  loopStart: string;
  loopEnd: string;
  loopIncreaseBy: string;
  loopIncreaseAt: string;
  loopIncreaseEnabled: boolean;
  loopPlaybackEnabled: boolean;
  loopBreakEnabled?: boolean;
  loopBreakAfter?: string;
  loopBreakDuration?: string;
  metronomeBpm: number;
  pitchSemitones: number;
  pitchCents: number;
  regions: Region[];
  markers: WaveMarker[];
  sequenceRegionIds?: string[];
  sequenceLoop?: boolean;
  /** Region the first lap starts at, and the region later laps start at (blank = the first checked region). */
  sequenceStartId?: string;
  sequenceRepeatStartId?: string;
  loopMaxTimes?: number | null;
  sequenceLoopMaxTimes?: number | null;
  /** Minutes of looping after which the single loop / loop sequence stops (blank = no limit). */
  loopMaxMinutes?: number | null;
  sequenceLoopMaxMinutes?: number | null;
  /** Measure the time limit against the parent's rollup practice time instead of this loop's own playing time. */
  loopMaxUseParent?: boolean;
  sequenceLoopMaxUseParent?: boolean;
  /** Instrument stems muted for this resource (see useStems). */
  mutedStems?: string[];
  updatedAt: number;
}

interface Toast {
  id: number;
  message: string;
  icon: string;
  tone: "success" | "warning" | "info";
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PRESET_KEY = "practicePlayerPresets";
const LOOP_NUDGE = 0.5;
const MARKER_NUDGE = 0.5;
const SEEK_STEP = 5;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(s: number): string {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const totalMs = Math.round(s * 1000);
  const m = Math.floor(totalMs / 60000);
  const sec = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  const base = `${m}:${String(sec).padStart(2, "0")}`;
  return ms > 0 ? `${base}.${String(ms).padStart(3, "0").replace(/0+$/, "").padEnd(2, "0")}` : base;
}

function parseTimeInput(value: string, duration: number): number | null {
  const text = value.trim();
  if (!text) return null;
  const clock = text.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  const plain = text.match(/^\d+(\.\d+)?$/);
  let seconds: number | null = null;
  if (clock) seconds = Number(clock[1]) * 60 + Number(clock[2]);
  else if (plain) seconds = Number(text);
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
  return Math.min(seconds, duration);
}

/** The speed a daily boost climbs to: 100%, or less when the region's own tempo already reaches the target tempo (the resource's BPM) at a slower speed. */
export function boostSpeedCap(regionBpm: number | null | undefined, targetBpm: number | null | undefined): number {
  if (!regionBpm || !targetBpm || regionBpm <= 0 || targetBpm <= 0) return 1;
  return Math.min(1, Math.max(0.25, targetBpm / regionBpm));
}

function todayLocalDateStr(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function getMediaTypeFromPath(path: string): PlayerMediaType {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return ["mp4", "mov", "webm", "m4v"].includes(ext) ? "video" : "audio";
}

function normalizeKey(key: string): string {
  if (key === " ") return "Space";
  return key.length === 1 ? key.toLowerCase() : key;
}

function formatShortcutKey(key: string): string {
  if (!key) return "Unassigned";
  return key.split("+").map(p => p.length === 1 ? p.toUpperCase() : p).join("+");
}

function loadPresets(): { value: Record<string, Preset>; error: string | null } {
  const { value, error } = readLocalStorageJSON<Record<string, Preset>>(PRESET_KEY, {});
  return {
    value,
    error: error && `Couldn't load your saved player presets — loop/speed/marker settings won't be pre-filled. (${error})`,
  };
}

function savePresets(p: Record<string, Preset>): void {
  writeLocalStorageJSON(PRESET_KEY, p);
}

let toastCounter = 0;

// ─── Component ────────────────────────────────────────────────────────────────

export function MediaPlayer({ filePath, itemName, onClose, timerElapsed, parentTimerElapsed, isTimerActive, activeSectionId, token, songId, resources, onOpenFile, onGpView, onEditResource }: Props) {
  const detectedType = getMediaTypeFromPath(filePath);
  const isVideo = detectedType === "video";
  const [resourcesOpen, setResourcesOpen] = useState(false);

  const [audioState, audioActions] = useAudioEngine();

  // ── Video state ─────────────────────────────────────────────────────────────
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);

  // Derived
  const dur = isVideo ? videoDuration : audioState.duration;
  const currentTime = isVideo ? videoCurrentTime : audioState.currentTime;
  const playing = isVideo ? videoPlaying : audioState.isPlaying;

  // ── Canvas ──────────────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loopHandleContainerRef = useRef<HTMLDivElement>(null);
  const isDraggingCanvasRef = useRef(false);
  const loopDragRef = useRef<"start" | "end" | null>(null);

  // ── Loop controls ────────────────────────────────────────────────────────────
  const [loopStartInput, setLoopStartInput] = useState("");
  const [loopEndInput, setLoopEndInput] = useState("");
  const [loopEnabled, setLoopEnabledLocal] = useState(true);
  const [loopIncreaseEnabled, setLoopIncreaseEnabledLocal] = useState(false);
  const [loopIncreaseBy, setLoopIncreaseByLocal] = useState(5);
  const [loopIncreaseAt, setLoopIncreaseAtLocal] = useState(3);

  // ── Speed ───────────────────────────────────────────────────────────────────
  const [speedInput, setSpeedInput] = useState("1.00");
  const speedRef = useRef(1.0);

  // ── Loop increase refs (for use inside event handlers without stale closures) ─
  const videoLoopCountRef = useRef(0);
  // "Loop x times": null = loop forever. Passes are counted per run and reset when it stops.
  const [loopMaxTimes, setLoopMaxTimesLocal] = useState<number | null>(null);
  const loopMaxTimesRef = useRef<number | null>(null);
  const videoPassCountRef = useRef(0);
  const [sequenceLoopMaxTimes, setSequenceLoopMaxTimesLocal] = useState<number | null>(null);
  const sequenceLoopMaxTimesRef = useRef<number | null>(null);
  const sequenceLapRef = useRef(1);
  const [sequenceStartId, setSequenceStartIdLocal] = useState("");
  const sequenceStartIdRef = useRef("");
  const [sequenceRepeatStartId, setSequenceRepeatStartIdLocal] = useState("");
  const sequenceRepeatStartIdRef = useRef("");
  const [loopMaxMinutes, setLoopMaxMinutesLocal] = useState<number | null>(null);
  const loopMaxMinutesRef = useRef<number | null>(null);
  const videoLoopElapsedRef = useRef(0);
  /** performance.now() when the video loop run first played; the time limit counts from here, pauses included. */
  const videoLoopStartRef = useRef<number | null>(null);
  const [sequenceLoopMaxMinutes, setSequenceLoopMaxMinutesLocal] = useState<number | null>(null);
  const sequenceLoopMaxMinutesRef = useRef<number | null>(null);
  /** performance.now() when the sequence started; its time limit counts from here, pauses included. */
  const sequenceStartMsRef = useRef(0);
  const [loopMaxUseParent, setLoopMaxUseParentLocal] = useState(false);
  const loopMaxUseParentRef = useRef(false);
  const [sequenceLoopMaxUseParent, setSequenceLoopMaxUseParentLocal] = useState(false);
  const sequenceLoopMaxUseParentRef = useRef(false);
  // Latest parent rollup time (seconds); null when the item has no parent.
  const parentElapsedRef = useRef<number | null>(null);
  parentElapsedRef.current = parentTimerElapsed ?? null;
  // This item's own session timer (the left-hand one in the header); null when there isn't one
  // going (never started), in which case the loop's own clock is used.
  const ownElapsedRef = useRef<number | null>(null);
  ownElapsedRef.current = timerElapsed !== undefined && (isTimerActive || timerElapsed > 0) ? timerElapsed : null;
  // What a loop's time limit is measured against: the parent total when "of parent total" is
  // ticked, otherwise this item's timer, as shown. Null (no timer) means the loop's own clock.
  const limitElapsedNow = () => (loopMaxUseParentRef.current && parentElapsedRef.current !== null
    ? parentElapsedRef.current
    : ownElapsedRef.current);
  // The audio engine asks for the same time when a pass ends.
  useEffect(() => { audioActions.setLoopElapsedSource(limitElapsedNow); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const loopIncreaseEnabledRef = useRef(false);
  const loopIncreaseByRef = useRef(5);
  const loopIncreaseAtRef = useRef(3);
  const schedulePresetSaveRef = useRef<() => void>(() => {});

  // ── Loop break ───────────────────────────────────────────────────────────────
  const [loopBreakEnabled, setLoopBreakEnabledLocal] = useState(false);
  const [loopBreakAfter, setLoopBreakAfterLocal] = useState(8);
  const [loopBreakDuration, setLoopBreakDurationLocal] = useState(3);
  const loopBreakEnabledRef = useRef(false);
  const loopBreakAfterRef = useRef(8);
  const loopBreakDurationRef = useRef(3);
  const videoBreakCountRef = useRef(0);
  const videoBreakTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Pitch ───────────────────────────────────────────────────────────────────
  const [pitchSemitones, setPitchSemitonesLocal] = useState(0);
  const [pitchCents, setPitchCentsLocal] = useState(0);

  // ── Markers ─────────────────────────────────────────────────────────────────
  const markerState = useMarkers({
    dur,
    currentTime,
    getCurrentTime: () => isVideo ? (videoRef.current ? getVideoTime(videoRef.current) : currentTime) : audioActions.getCurrentTime(),
    isVideo,
    videoRef,
    seekAudio: (t) => audioActions.seek(t),
    onChange: () => schedulePresetSaveRef.current(),
  });

  // ── Regions ──────────────────────────────────────────────────────────────────
  const [regionNameInput, setRegionNameInput] = useState("");
  const [regionBpmInput, setRegionBpmInput] = useState("");
  const [editingRegionId, setEditingRegionId] = useState<string | null>(null);
  const [editingRegionName, setEditingRegionName] = useState("");
  const regionState = useRegions({
    token,
    songId,
    onServerError: (msg) => showToast(msg, { icon: "⚠️", tone: "warning" }),
  });

  // ── Region sequence playback ─────────────────────────────────────────────────
  // Plays a chronologically-ordered walk through the checked regions, applying
  // each region's own playbackSpeed as the playhead crosses into it.
  const [sequenceLoop, setSequenceLoopLocal] = useState(false);
  const sequenceLoopRef = useRef(false);
  const pendingAutoSequenceRef = useRef(false);
  const startSequenceRef = useRef<() => void>(() => {});
  const [playMode, setPlayMode] = useState<"single" | "sequence">("single");
  const playModeRef = useRef(playMode);
  playModeRef.current = playMode;
  const [sequenceActive, setSequenceActiveState] = useState(false);
  const sequenceActiveRef = useRef(false);
  const [sequenceIndex, setSequenceIndexState] = useState(0);
  const sequenceIndexRef = useRef(0);
  const sequenceOrderRef = useRef<Region[]>([]);

  const setSequenceActive = useCallback((v: boolean) => {
    setSequenceActiveState(v);
    sequenceActiveRef.current = v;
  }, []);
  const setSequenceIndex = useCallback((i: number) => {
    setSequenceIndexState(i);
    sequenceIndexRef.current = i;
  }, []);

  // Whole-resource looping is a user-owned toggle. While a sequence plays the
  // player must advance through regions instead of repeating one, so looping is
  // suppressed at the engine without touching (or later "restoring") the toggle.
  const effectiveLoop = loopEnabled && !sequenceActive;
  useEffect(() => {
    audioActions.setLoopEnabled(effectiveLoop);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveLoop]);

  // ── Toasts ──────────────────────────────────────────────────────────────────
  const [toasts, setToasts] = useState<Toast[]>([]);

  // ── Preset ──────────────────────────────────────────────────────────────────
  const [presetStatus, setPresetStatusText] = useState("Not saved");
  const presetSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const presetStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialPresetLoadRef = useRef<ReturnType<typeof loadPresets> | null>(null);
  if (initialPresetLoadRef.current === null) initialPresetLoadRef.current = loadPresets();
  const presetsRef = useRef<Record<string, Preset>>(initialPresetLoadRef.current.value);
  // Always points to the latest savePreset, used to flush on unmount
  const savePresetRef = useRef<(opts?: { silent?: boolean }) => void>(() => {});

  // ── Shortcuts ────────────────────────────────────────────────────────────────
  const shortcuts = useShortcuts({
    onPersistError: (msg) => setPersistError((prev) => prev ?? msg),
  });
  const [persistError, setPersistError] = useState<string | null>(
    initialPresetLoadRef.current.error ?? shortcuts.initialLoadError
  );

  // ── Instrument filter (stems) ───────────────────────────────────────────────
  const [mutedStems, setMutedStemsState] = useState<string[]>([]);
  const mutedStemsRef = useRef<string[]>([]);
  const setMutedStems = useCallback((next: string[]) => {
    mutedStemsRef.current = next;
    setMutedStemsState(next);
  }, []);
  // Instrument separation is for audio files; a video has nothing to separate here, so it gets none.
  const stems = useStems(isVideo ? "" : filePath, mutedStems, (msg) => setPersistError((prev) => prev ?? msg));
  // The file the audio engine is currently playing: filePath, or a stem mix.
  const loadedAudioSourceRef = useRef<string | null>(null);

  // ── Metronome ────────────────────────────────────────────────────────────────
  const [metronomeFollowSpeed, setMetronomeFollowSpeed] = useState(true);
  const [metronomeCountIn, setMetronomeCountIn] = useState(true);
  const metronomeFollowSpeedRef = useRef(true);
  const metronomeCountInRef = useRef(true);
  const metronome = useMetronomeEngine({
    getAudioContext: () => audioActions.getContext(),
    speedMultiplier: () => (metronomeFollowSpeedRef.current ? speedRef.current : 1.0),
  });

  // ── Ref sync ────────────────────────────────────────────────────────────────
  useEffect(() => { metronomeFollowSpeedRef.current = metronomeFollowSpeed; }, [metronomeFollowSpeed]);
  useEffect(() => { metronomeCountInRef.current = metronomeCountIn; }, [metronomeCountIn]);
  useEffect(() => { speedRef.current = parseFloat(speedInput) || 1.0; }, [speedInput]);
  useEffect(() => { loopIncreaseEnabledRef.current = loopIncreaseEnabled; }, [loopIncreaseEnabled]);
  useEffect(() => { loopIncreaseByRef.current = loopIncreaseBy; }, [loopIncreaseBy]);
  useEffect(() => { loopIncreaseAtRef.current = loopIncreaseAt; }, [loopIncreaseAt]);
  // Sync speedInput when the audio engine auto-increments speed
  useEffect(() => {
    if (isVideo) return;
    const s = audioState.speed.toFixed(2);
    setSpeedInput(s);
    speedRef.current = audioState.speed;
  }, [audioState.speed, isVideo]);
  useEffect(() => { loopBreakEnabledRef.current = loopBreakEnabled; }, [loopBreakEnabled]);
  useEffect(() => { loopBreakAfterRef.current = loopBreakAfter; }, [loopBreakAfter]);
  useEffect(() => { loopBreakDurationRef.current = loopBreakDuration; }, [loopBreakDuration]);
  useEffect(() => { sequenceLoopRef.current = sequenceLoop; }, [sequenceLoop]);

  // ── Keep region inputs in sync with the current region ───────────────────────
  // Sequence playback, auto-tempo and section linkage change the active region
  // without going through applyRegion, so refresh the inputs here — otherwise
  // "Update Region" would write stale bounds/name onto the newly current region.
  useEffect(() => {
    const id = regionState.activeRegionId;
    if (!id) return;
    const region = regionState.regionsRef.current.find(r => r.id === id);
    if (!region) return;
    setRegionNameInput(region.name ?? "");
    setRegionBpmInput(region.bpm != null ? String(region.bpm) : "");
    setLoopStartInput(formatTime(region.start));
    setLoopEndInput(formatTime(region.end));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionState.activeRegionId]);

  // ── Active section linkage ────────────────────────────────────────────────────
  useEffect(() => {
    if (activeSectionId == null) return;
    const region = regionState.regionsRef.current.find(r => r.section_id === activeSectionId);
    if (!region) return;
    regionState.setActiveRegionId(region.id);
    if (isVideo && videoRef.current) {
      seekVideo(videoRef.current, region.start);
    } else {
      audioActions.seek(region.start);
      audioActions.setLoopStart(region.start);
      audioActions.setLoopEnd(region.end);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSectionId]);

  // ── Toast ────────────────────────────────────────────────────────────────────

  const showToast = useCallback((message: string, { icon = "⚡", tone = "success" as Toast["tone"] } = {}) => {
    const id = ++toastCounter;
    setToasts(prev => [...prev, { id, message, icon, tone }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3200);
  }, []);

  // ── Preset helpers ───────────────────────────────────────────────────────────

  const setPresetStatus = useCallback((text: string) => {
    setPresetStatusText(text);
    if (presetStatusTimerRef.current) clearTimeout(presetStatusTimerRef.current);
    presetStatusTimerRef.current = setTimeout(() => {
      setPresetStatusText("All changes saved");
    }, 2000);
  }, []);

  const savePreset = useCallback((opts: { silent?: boolean } = {}) => {
    const presets = presetsRef.current;
    presets[filePath] = {
      filePath,
      mediaType: isVideo ? "video" : "audio",
      playbackSpeed: speedRef.current,
      loopStart: loopStartInput,
      loopEnd: loopEndInput,
      loopIncreaseBy: String(loopIncreaseBy),
      loopIncreaseAt: String(loopIncreaseAt),
      loopIncreaseEnabled,
      loopPlaybackEnabled: loopEnabled,
      loopBreakEnabled,
      loopBreakAfter: String(loopBreakAfter),
      loopBreakDuration: String(loopBreakDuration),
      metronomeBpm: metronome.bpm,
      pitchSemitones,
      pitchCents,
      regions: regionState.regionsRef.current,
      markers: markerState.markersRef.current,
      sequenceRegionIds: regionState.selectedIdsRef.current,
      sequenceLoop: sequenceLoopRef.current,
      sequenceStartId: sequenceStartIdRef.current,
      sequenceRepeatStartId: sequenceRepeatStartIdRef.current,
      loopMaxTimes: loopMaxTimesRef.current,
      sequenceLoopMaxTimes: sequenceLoopMaxTimesRef.current,
      loopMaxMinutes: loopMaxMinutesRef.current,
      sequenceLoopMaxMinutes: sequenceLoopMaxMinutesRef.current,
      loopMaxUseParent: loopMaxUseParentRef.current,
      sequenceLoopMaxUseParent: sequenceLoopMaxUseParentRef.current,
      mutedStems: mutedStemsRef.current,
      updatedAt: Date.now(),
    };
    try {
      savePresets(presets);
      if (!opts.silent) setPresetStatus("Preset saved");
      else setPresetStatusText("All changes saved");
    } catch (err) {
      setPresetStatusText("Not saved");
      setPersistError(`Couldn't save your player preset — loop/speed/marker settings won't persist. (${err instanceof Error ? err.message : String(err)})`);
    }
  }, [filePath, isVideo, loopStartInput, loopEndInput, loopIncreaseBy, loopIncreaseAt,
      loopIncreaseEnabled, loopEnabled, loopBreakEnabled, loopBreakAfter, loopBreakDuration,
      metronome.bpm, pitchSemitones, pitchCents, setPresetStatus]);

  const schedulePresetSave = useCallback(() => {
    if (presetSaveTimerRef.current) clearTimeout(presetSaveTimerRef.current);
    presetSaveTimerRef.current = setTimeout(() => savePresetRef.current(), 400);
  }, []);

  useEffect(() => { schedulePresetSaveRef.current = schedulePresetSave; }, [schedulePresetSave]);
  useEffect(() => { savePresetRef.current = savePreset; }, [savePreset]);

  // ── Apply preset on load ──────────────────────────────────────────────────

  const applyPreset = useCallback((preset: Preset | undefined) => {
    if (!preset) {
      setLoopStartInput("");
      setLoopEndInput("");
      audioActions.setLoopStart(null);
      audioActions.setLoopEnd(null);
      audioActions.setLoopEnabled(true);
      setLoopEnabledLocal(true);
      setLoopIncreaseEnabledLocal(false);
      audioActions.setLoopIncreaseEnabled(false);
      setLoopIncreaseByLocal(5);
      setLoopIncreaseAtLocal(3);
      setLoopBreakEnabledLocal(false);
      audioActions.setLoopBreakEnabled(false);
      setLoopBreakAfterLocal(8);
      audioActions.setLoopBreakAfter(8);
      setLoopBreakDurationLocal(3);
      audioActions.setLoopBreakDuration(3);
      const spd = "1.00";
      setSpeedInput(spd);
      speedRef.current = 1.0;
      if (!isVideo) audioActions.setSpeed(1.0);
      setPitchSemitonesLocal(0);
      setPitchCentsLocal(0);
      audioActions.setPitch(0, 0);
      markerState.loadMarkers([]);
      regionState.loadRegions([]);
      setRegionNameInput("");
      setRegionBpmInput("");
      setSequenceLoopLocal(false);
      sequenceLoopRef.current = false;
      setSequenceStartIdLocal("");
      sequenceStartIdRef.current = "";
      setSequenceRepeatStartIdLocal("");
      sequenceRepeatStartIdRef.current = "";
      setLoopMaxTimesLocal(null);
      loopMaxTimesRef.current = null;
      audioActions.setLoopMaxTimes(null);
      setSequenceLoopMaxTimesLocal(null);
      sequenceLoopMaxTimesRef.current = null;
      setLoopMaxMinutesLocal(null);
      loopMaxMinutesRef.current = null;
      audioActions.setLoopMaxSeconds(null);
      setSequenceLoopMaxMinutesLocal(null);
      sequenceLoopMaxMinutesRef.current = null;
      setLoopMaxUseParentLocal(false);
      loopMaxUseParentRef.current = false;
      setSequenceLoopMaxUseParentLocal(false);
      sequenceLoopMaxUseParentRef.current = false;
      setMutedStems([]);
      setPresetStatusText("Not saved");
      return;
    }
    const loopSt = preset.loopStart ?? "";
    const loopEn = preset.loopEnd ?? "";
    setLoopStartInput(loopSt);
    setLoopEndInput(loopEn);
    const ls = parseTimeInput(loopSt, preset.playbackSpeed > 0 ? 9999 : 0);
    const le = parseTimeInput(loopEn, 9999);
    audioActions.setLoopStart(ls);
    audioActions.setLoopEnd(le);
    const loopOn = typeof preset.loopPlaybackEnabled === "boolean" ? preset.loopPlaybackEnabled : true;
    setLoopEnabledLocal(loopOn);
    audioActions.setLoopEnabled(loopOn);
    const incEn = typeof preset.loopIncreaseEnabled === "boolean" ? preset.loopIncreaseEnabled : false;
    setLoopIncreaseEnabledLocal(incEn);
    audioActions.setLoopIncreaseEnabled(incEn);
    const incBy = parseFloat(preset.loopIncreaseBy) || 5;
    setLoopIncreaseByLocal(incBy);
    audioActions.setLoopIncreaseBy(incBy);
    const incAt = parseFloat(preset.loopIncreaseAt) || 3;
    setLoopIncreaseAtLocal(incAt);
    audioActions.setLoopIncreaseAt(incAt);
    const breakEn = typeof preset.loopBreakEnabled === "boolean" ? preset.loopBreakEnabled : false;
    setLoopBreakEnabledLocal(breakEn);
    audioActions.setLoopBreakEnabled(breakEn);
    const breakAfter = parseInt(preset.loopBreakAfter ?? "8") || 8;
    setLoopBreakAfterLocal(breakAfter);
    audioActions.setLoopBreakAfter(breakAfter);
    const breakDur = parseInt(preset.loopBreakDuration ?? "3") || 3;
    setLoopBreakDurationLocal(breakDur);
    audioActions.setLoopBreakDuration(breakDur);
    const spd = (preset.playbackSpeed ?? 1).toFixed(2);
    setSpeedInput(spd);
    speedRef.current = preset.playbackSpeed ?? 1;
    if (!isVideo) audioActions.setSpeed(preset.playbackSpeed ?? 1);
    const sem = Number(preset.pitchSemitones ?? 0);
    const ct = Number(preset.pitchCents ?? 0);
    setPitchSemitonesLocal(sem);
    setPitchCentsLocal(ct);
    audioActions.setPitch(sem, ct);
    if (preset.metronomeBpm) {
      metronome.setBpmImmediate(preset.metronomeBpm);
    }
    markerState.loadMarkers(preset.markers);
    regionState.loadRegions(preset.regions);
    regionState.setSelectedIds(preset.sequenceRegionIds ?? []);
    setRegionNameInput("");
    setRegionBpmInput("");
    const seqLoop = Boolean(preset.sequenceLoop);
    setSequenceLoopLocal(seqLoop);
    sequenceLoopRef.current = seqLoop;
    setSequenceStartIdLocal(preset.sequenceStartId ?? "");
    sequenceStartIdRef.current = preset.sequenceStartId ?? "";
    setSequenceRepeatStartIdLocal(preset.sequenceRepeatStartId ?? "");
    sequenceRepeatStartIdRef.current = preset.sequenceRepeatStartId ?? "";
    const maxTimes = preset.loopMaxTimes ?? null;
    setLoopMaxTimesLocal(maxTimes);
    loopMaxTimesRef.current = maxTimes;
    audioActions.setLoopMaxTimes(maxTimes);
    const seqMax = preset.sequenceLoopMaxTimes ?? null;
    setSequenceLoopMaxTimesLocal(seqMax);
    sequenceLoopMaxTimesRef.current = seqMax;
    const maxMinutes = preset.loopMaxMinutes ?? null;
    setLoopMaxMinutesLocal(maxMinutes);
    loopMaxMinutesRef.current = maxMinutes;
    audioActions.setLoopMaxSeconds(maxMinutes === null ? null : maxMinutes * 60);
    const seqMaxMinutes = preset.sequenceLoopMaxMinutes ?? null;
    setSequenceLoopMaxMinutesLocal(seqMaxMinutes);
    sequenceLoopMaxMinutesRef.current = seqMaxMinutes;
    const useParent = Boolean(preset.loopMaxUseParent);
    setLoopMaxUseParentLocal(useParent);
    loopMaxUseParentRef.current = useParent;
    
    const seqUseParent = Boolean(preset.sequenceLoopMaxUseParent);
    setSequenceLoopMaxUseParentLocal(seqUseParent);
    sequenceLoopMaxUseParentRef.current = seqUseParent;
    setMutedStems(Array.isArray(preset.mutedStems) ? preset.mutedStems : []);
    setPresetStatusText("All changes saved");
  }, [setMutedStems, audioActions, isVideo, metronome.setBpmImmediate, markerState.loadMarkers, regionState.loadRegions, regionState.setSelectedIds]);

  // ── Auto-increase bpm flash ──────────────────────────────────────────────────
  // When loop auto-increase bumps the speed, the region/resource bpm
  // indicator (below) briefly shows the transition ({prev} → {next} BPM)
  // instead of jumping straight to the new value.
  const [bpmFlash, setBpmFlash] = useState<{ prev: string; next: string; unit: "BPM" | "" } | null>(null);
  const bpmFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flashAutoIncreaseBpm = useCallback((prevSpeed: number, nextSpeed: number) => {
    const activeRegion = regionState.regionsRef.current.find(r => r.id === regionState.activeRegionIdRef.current);
    const resourceBpm = resources?.find(r => r.url === filePath)?.bpm ?? null;
    const baseBpm = activeRegion?.bpm ?? resourceBpm;
    if (bpmFlashTimerRef.current) clearTimeout(bpmFlashTimerRef.current);
    // Two decimals (bpm) / speed percent so small steps stay visible even when
    // the rounded effective bpm doesn't change; with no bpm known, show speed.
    setBpmFlash(baseBpm != null
      ? { prev: (baseBpm * prevSpeed).toFixed(2), next: (baseBpm * nextSpeed).toFixed(2), unit: "BPM" }
      : { prev: `${+(prevSpeed * 100).toFixed(1)}%`, next: `${+(nextSpeed * 100).toFixed(1)}%`, unit: "" });
    bpmFlashTimerRef.current = setTimeout(() => {
      setBpmFlash(null);
      bpmFlashTimerRef.current = null;
    }, 10000);
  }, [regionState.regionsRef, regionState.activeRegionIdRef, resources, filePath]);

  useEffect(() => {
    if (!isVideo) audioActions.setOnAutoIncrease(flashAutoIncreaseBpm);
    return () => { if (!isVideo) audioActions.setOnAutoIncrease(null); };
  }, [isVideo, audioActions, flashAutoIncreaseBpm]);

  useEffect(() => () => { if (bpmFlashTimerRef.current) clearTimeout(bpmFlashTimerRef.current); }, []);

  // ── Metronome ────────────────────────────────────────────────────────────────

  // Keep count-in callback wired into the audio engine
  useEffect(() => {
    if (!isVideo && metronome.enabled && metronomeCountIn) {
      audioActions.setCountIn(metronome.performCountIn);
    } else {
      audioActions.setCountIn(null);
    }
  }, [isVideo, metronome.enabled, metronomeCountIn, metronome.performCountIn, audioActions]);

  useEffect(() => {
    if (!isVideo) {
      audioActions.setBreakCountIn(loopBreakEnabled ? metronome.performCountIn : null);
    }
  }, [isVideo, loopBreakEnabled, metronome.performCountIn, audioActions]);

  // Auto-set BPM from detected value
  useEffect(() => {
    if (audioState.detectedBpm) metronome.setBpmImmediate(audioState.detectedBpm);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioState.detectedBpm]);

  // ── Load file ────────────────────────────────────────────────────────────────

  useEffect(() => {
    metronome.stop();
    sequenceOrderRef.current = [];
    countInTokenRef.current++;
    setCountingIn(false);
    setSequenceActive(false);
    setSequenceIndex(0);
    const preset = presetsRef.current[filePath];
    applyPreset(preset);

    // A resource saved with a region sequence opens straight into it (Sequence
    // tab, from the first region) instead of plain playback of the whole file.
    // What happens on open is the resource's `autoplay` setting (unset = full).
    const savedRegionIds = new Set((preset?.regions ?? []).map((r) => r.id));
    const hasSavedSequence = (preset?.sequenceRegionIds ?? []).some((id) => savedRegionIds.has(id));
    const hasSavedRegion = Boolean(preset?.loopStart || preset?.loopEnd);
    const autoplayMode = resources?.find((r) => r.url === filePath)?.autoplay ?? "full";
    const autoSequence = autoplayMode === "sequence" && hasSavedSequence;
    const autoplayNow = autoplayMode === "full" || autoSequence || (autoplayMode === "region" && hasSavedRegion);
    // Whole-file play starts at 0 even if a loop region was saved.
    const startAtZero = autoplayMode === "full";
    pendingAutoSequenceRef.current = autoSequence;
    setPlayMode(autoSequence ? "sequence" : "single");

    let onCanPlay: (() => void) | null = null;
    let onVideoError: (() => void) | null = null;

    if (isVideo) {
      const vid = videoRef.current;
      if (!vid) return;
      videoLoopCountRef.current = 0;
      videoPassCountRef.current = 0;
      videoLoopElapsedRef.current = 0;
      videoLoopStartRef.current = null;
      videoBreakCountRef.current = 0;
      // Restore playback speed from preset
      vid.preservesPitch = true;
      vid.playbackRate = speedRef.current;
      // Don't call play() until the video has buffered enough to actually paint
      // a frame (readyState >= HAVE_FUTURE_DATA, which "canplay" guarantees).
      // Calling it right after load() — before WebKit's decoder has caught up —
      // can leave the picture stuck on the first frame while audio keeps
      // advancing; only a later seek forces a repaint to resync them. The same
      // readiness gap is why the loop-start seek below has to go through
      // seekVideo() rather than a raw assignment (see videoSeek.ts).
      onCanPlay = () => {
        if (preset?.loopStart && !startAtZero) {
          const ls = parseTimeInput(preset.loopStart, 9999);
          if (ls !== null) seekVideo(vid, ls);
        }
        if (pendingAutoSequenceRef.current) {
          pendingAutoSequenceRef.current = false;
          startSequenceRef.current();
          return;
        }
        if (!autoplayNow) return;
        vid.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      };
      vid.addEventListener("canplay", onCanPlay, { once: true });
      onVideoError = () => {
        const code = vid.error?.code;
        const detail = vid.error?.message || (code ? `media error code ${code}` : "unknown error");
        setPersistError(`Couldn't load "${filePath}": ${detail}`);
      };
      vid.addEventListener("error", onVideoError);
      vid.src = assetUrl(filePath);
      vid.load();
      setVideoCurrentTime(0);
      setVideoDuration(0);
      setVideoPlaying(false);
    } else {
      loadedAudioSourceRef.current = filePath;
      audioActions.loadFile(filePath, { autoplay: autoplayNow && !autoSequence, startAt: startAtZero ? 0 : undefined });
    }

    return () => {
      if (!isVideo) audioActions.destroy();
      else {
        if (onCanPlay) videoRef.current?.removeEventListener("canplay", onCanPlay);
        if (onVideoError) videoRef.current?.removeEventListener("error", onVideoError);
      }
      metronome.stop();
      // Flush any pending debounced save before unmounting so settings aren't lost
      if (presetSaveTimerRef.current) {
        clearTimeout(presetSaveTimerRef.current);
        presetSaveTimerRef.current = null;
        savePresetRef.current({ silent: true });
      }
      if (presetStatusTimerRef.current) clearTimeout(presetStatusTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  // Surface audio load/decode failures in the error modal (video reports via its
  // "error" event above); the inline canvas status stays as a secondary hint.
  useEffect(() => {
    if (!isVideo && audioState.status === "error") {
      setPersistError(`Couldn't load "${filePath}": ${audioState.errorMessage ?? "unknown error"}`);
    }
  }, [isVideo, audioState.status, audioState.errorMessage, filePath]);

  // ── Instrument filter playback ───────────────────────────────────────────────
  // Audio: swap the engine's buffer to the stem mix (or back to the original)
  // once the file has loaded, keeping the playhead and play state.
  const desiredAudioSource = stems.mixPath ?? filePath;
  useEffect(() => {
    if (isVideo || audioState.status !== "ready") return;
    if (loadedAudioSourceRef.current === desiredAudioSource) return;
    loadedAudioSourceRef.current = desiredAudioSource;
    audioActions.swapSource(desiredAudioSource).catch((err) => {
      loadedAudioSourceRef.current = null;
      setPersistError(`Couldn't switch to the instrument mix: ${err instanceof Error ? err.message : String(err)}`);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVideo, audioState.status, desiredAudioSource]);

  const toggleStem = (name: string) => {
    const current = mutedStemsRef.current;
    setMutedStems(current.includes(name) ? current.filter((n) => n !== name) : [...current, name]);
    schedulePresetSave();
  };

  // ── Video event handlers ─────────────────────────────────────────────────────

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !isVideo) return;
    // Counts a finished pass; once the requested number is reached, stops at the beginning.
    const finishVideoLoopRun = (v: HTMLVideoElement, restartAt: number): boolean => {
      videoPassCountRef.current++;
      const ls = parseTimeInput(loopStartInput, v.duration) ?? 0;
      const le = parseTimeInput(loopEndInput, v.duration) ?? v.duration;
      videoLoopElapsedRef.current += Math.max(0, le - ls) / (speedRef.current || 1);
      const max = loopMaxTimesRef.current;
      const maxMin = loopMaxMinutesRef.current;
      const countDone = max !== null && videoPassCountRef.current >= max;
      const elapsed = limitElapsedNow()
        ?? (videoLoopStartRef.current === null ? videoLoopElapsedRef.current : (performance.now() - videoLoopStartRef.current) / 1000);
      const timeDone = maxMin !== null && elapsed >= maxMin * 60;
      if (!countDone && !timeDone) return false;
      videoPassCountRef.current = 0;
      videoLoopElapsedRef.current = 0;
      videoLoopStartRef.current = null;
      videoLoopCountRef.current = 0;
      videoBreakCountRef.current = 0;
      v.pause();
      v.currentTime = restartAt;
      return true;
    };
    const onTime = () => {
      if (!vid.paused && videoLoopStartRef.current === null) videoLoopStartRef.current = performance.now();
      setVideoCurrentTime(vid.currentTime);
      const le = parseTimeInput(loopEndInput, vid.duration);
      const ls = parseTimeInput(loopStartInput, vid.duration) ?? 0;
      if (effectiveLoop && le !== null && vid.currentTime >= le) {
        vid.currentTime = ls;
        if (finishVideoLoopRun(vid, ls)) return;
        videoLoopCountRef.current++;
        if (loopIncreaseEnabledRef.current && loopIncreaseAtRef.current > 0 && videoLoopCountRef.current >= loopIncreaseAtRef.current) {
          videoLoopCountRef.current = 0;
          const prevSpeed = speedRef.current;
          const next = Math.min(3.0, speedRef.current * (1 + loopIncreaseByRef.current / 100));
          const s = next.toFixed(2);
          setSpeedInput(s);
          speedRef.current = next;
          flashAutoIncreaseBpm(prevSpeed, next);
          vid.preservesPitch = true;
          vid.playbackRate = next;
          schedulePresetSaveRef.current();
        }
        if (loopBreakEnabledRef.current && loopBreakAfterRef.current > 0) {
          videoBreakCountRef.current++;
          if (videoBreakCountRef.current >= loopBreakAfterRef.current) {
            videoBreakCountRef.current = 0;
            vid.pause();
            if (videoBreakTimerRef.current) clearTimeout(videoBreakTimerRef.current);
            videoBreakTimerRef.current = setTimeout(() => {
              metronome.performCountIn().then(() => {
                videoBreakTimerRef.current = null;
                vid.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
              });
            }, loopBreakDurationRef.current * 1000);
            return;
          }
        }
        if (vid.paused) vid.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      }
    };
    const onMeta = () => setVideoDuration(vid.duration);
    const onPlay = () => {
      if (videoLoopStartRef.current === null) videoLoopStartRef.current = performance.now();
      setVideoPlaying(true);
    };
    const onPause = () => setVideoPlaying(false);
    const onEnded = () => {
      if (effectiveLoop) {
        const ls = parseTimeInput(loopStartInput, vid.duration) ?? 0;
        vid.currentTime = ls;
        if (finishVideoLoopRun(vid, ls)) return;
        vid.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      }
    };
    vid.addEventListener("timeupdate", onTime);
    vid.addEventListener("loadedmetadata", onMeta);
    vid.addEventListener("play", onPlay);
    vid.addEventListener("pause", onPause);
    vid.addEventListener("ended", onEnded);
    return () => {
      vid.removeEventListener("timeupdate", onTime);
      vid.removeEventListener("loadedmetadata", onMeta);
      vid.removeEventListener("play", onPlay);
      vid.removeEventListener("pause", onPause);
      vid.removeEventListener("ended", onEnded);
      if (videoBreakTimerRef.current) { clearTimeout(videoBreakTimerRef.current); videoBreakTimerRef.current = null; }
    };
  }, [isVideo, effectiveLoop, loopStartInput, loopEndInput, flashAutoIncreaseBpm]);

  // ── Canvas rendering ─────────────────────────────────────────────────────────

  const renderCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 600;
    const height = canvas.clientHeight || 160;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = "rgba(255,255,255,0.03)";
    ctx.fillRect(0, 0, width, height);

    const waveData = audioState.waveData;
    if (!isVideo && waveData.length > 0) {
      ctx.strokeStyle = "rgba(124, 93, 255, 0.9)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const mid = height / 2;
      const scale = width / waveData.length;
      for (let i = 0; i < waveData.length; i++) {
        const x = i * scale;
        const y = waveData[i] * mid;
        ctx.moveTo(x, mid - y);
        ctx.lineTo(x, mid + y);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(255,255,255,0.2)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();

    const tempo = parseFloat(speedInput) || 1;
    const effectiveDur = dur > 0 ? dur / tempo : 0;

    if (dur > 0) {
      const tickCount = 10;
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.font = "10px system-ui, sans-serif";
      for (let i = 0; i <= tickCount; i++) {
        const ratio = i / tickCount;
        const x = ratio * width;
        ctx.beginPath();
        ctx.moveTo(x, height - 14);
        ctx.lineTo(x, height - 7);
        ctx.strokeStyle = "rgba(255,255,255,0.2)";
        ctx.stroke();
        ctx.fillText(formatTime(effectiveDur * ratio), Math.max(0, x - 10), height - 1);
      }
    }

    // Draw saved regions
    if (dur > 0) {
      regionState.regionsRef.current.forEach((region, idx) => {
        const x1 = Math.min(1, region.start / dur) * width;
        const x2 = Math.min(1, region.end / dur) * width;
        const isActive = region.id === regionState.activeRegionIdRef.current;
        const baseColor = idx === 0 ? "124, 93, 255" : "109, 255, 203";
        ctx.fillStyle = `rgba(${baseColor}, ${isActive ? 0.32 : 0.18})`;
        ctx.strokeStyle = `rgba(${baseColor}, ${isActive ? 1 : 0.8})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(x1, height * 0.15, Math.max(1, x2 - x1), height * 0.7);
        ctx.fill();
        ctx.stroke();
        if (region.name) {
          ctx.fillStyle = "rgba(255,255,255,0.85)";
          ctx.font = "11px system-ui, sans-serif";
          ctx.fillText(region.name, x1 + 4, height * 0.15 + 12);
        }
      });
    }

    // Current loop region overlay
    if (dur > 0) {
      const ls = parseTimeInput(loopStartInput, dur);
      const le = parseTimeInput(loopEndInput, dur);
      if (ls !== null && le !== null && le > ls) {
        const x1 = (ls / dur) * width;
        const x2 = (le / dur) * width;
        ctx.fillStyle = "rgba(124, 93, 255, 0.12)";
        ctx.fillRect(x1, height * 0.1, x2 - x1, height * 0.8);
        ctx.strokeStyle = "rgba(124, 93, 255, 0.5)";
        ctx.lineWidth = 1;
        ctx.strokeRect(x1, height * 0.1, x2 - x1, height * 0.8);
      }
    }

    // Markers
    if (dur > 0) {
      markerState.markersRef.current.forEach((marker, idx) => {
        const x = Math.min(1, marker.time / dur) * width;
        ctx.strokeStyle = idx === markerState.selectedIdx ? "#6dffcb" : "rgba(255,255,255,0.45)";
        ctx.lineWidth = idx === markerState.selectedIdx ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
        if (marker.name) {
          ctx.fillStyle = "rgba(255,255,255,0.8)";
          ctx.font = "11px system-ui, sans-serif";
          ctx.fillText(marker.name, x + 4, 13);
        }
      });
    }

    // Playhead
    if (dur > 0) {
      const ratio = Math.min(1, Math.max(0, currentTime / dur));
      const px = ratio * width;
      ctx.strokeStyle = "#f472b6";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();
    }
  }, [isVideo, audioState.waveData, dur, currentTime, loopStartInput, loopEndInput, speedInput]);

  useEffect(() => { renderCanvas(); }, [renderCanvas]);

  // ── Loop handle positions ────────────────────────────────────────────────────

  const loopHandleStartPct = (() => {
    const v = parseTimeInput(loopStartInput, dur);
    return dur > 0 && v !== null ? (v / dur) * 100 : null;
  })();
  const loopHandleEndPct = (() => {
    const v = parseTimeInput(loopEndInput, dur);
    return dur > 0 && v !== null ? (v / dur) * 100 : null;
  })();

  // ── Canvas interactions ───────────────────────────────────────────────────────

  const seekFromCanvasX = useCallback((clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas || dur <= 0) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const t = ratio * dur;
    if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
    else audioActions.seek(t);
  }, [isVideo, dur, audioActions]);

  useEffect(() => {
    const onMove = (e: globalThis.MouseEvent) => {
      if (isDraggingCanvasRef.current) seekFromCanvasX(e.clientX);
      if (loopDragRef.current) {
        const container = loopHandleContainerRef.current;
        if (!container || dur <= 0) return;
        const rect = container.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const t = ratio * dur;
        if (loopDragRef.current === "start") {
          const le = parseTimeInput(loopEndInput, dur);
          if (le !== null && t >= le) return;
          const formatted = formatTime(t);
          setLoopStartInput(formatted);
          audioActions.setLoopStart(t);
        } else {
          const ls = parseTimeInput(loopStartInput, dur);
          if (ls !== null && t <= ls) return;
          const formatted = formatTime(t);
          setLoopEndInput(formatted);
          audioActions.setLoopEnd(t);
        }
      }
    };
    const onUp = () => {
      if (isDraggingCanvasRef.current) {
        isDraggingCanvasRef.current = false;
        schedulePresetSave();
      }
      if (loopDragRef.current) {
        loopDragRef.current = null;
        schedulePresetSave();
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("pointermove", onMove as unknown as EventListener);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("pointermove", onMove as unknown as EventListener);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dur, loopStartInput, loopEndInput, audioActions, seekFromCanvasX, schedulePresetSave]);

  const handleCanvasMouseDown = (e: MouseEvent<HTMLCanvasElement>) => {
    isDraggingCanvasRef.current = true;
    seekFromCanvasX(e.clientX);
  };

  const handleCanvasDblClick = (e: MouseEvent<HTMLCanvasElement>) => {
    if (dur <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    markerState.addMarkerAt(ratio * dur);
  };

  // ── Loop handle drag ─────────────────────────────────────────────────────────

  const handleHandleMouseDown = (which: "start" | "end") => () => {
    loopDragRef.current = which;
  };

  // ── Transport ─────────────────────────────────────────────────────────────────

  const handlePlayPause = () => {
    if (isVideo) {
      const vid = videoRef.current;
      if (!vid) return;
      if (vid.paused) vid.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      else vid.pause();
    } else {
      if (audioState.isPlaying) audioActions.pause();
      else audioActions.play();
    }
  };

  const jumpByPercent = (pct: number) => {
    if (dur <= 0) return;
    const delta = dur * pct;
    const t = Math.max(0, Math.min(dur, currentTime + delta));
    if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
    else audioActions.seek(t);
  };

  // ── Speed ─────────────────────────────────────────────────────────────────────

  const applySpeed = (raw: string) => {
    const v = Math.max(0.25, Math.min(2.0, parseFloat(raw) || 1.0));
    const s = v.toFixed(2);
    setSpeedInput(s);
    speedRef.current = v;
    if (isVideo) {
      if (videoRef.current) {
        // Skip no-op writes: WebKit rebuilds its audio time-stretcher on any
        // assignment, even an unchanged one, which stutters playback mid-region-switch.
        const vid = videoRef.current;
        if (!vid.preservesPitch) vid.preservesPitch = true;
        if (vid.playbackRate !== v) vid.playbackRate = v;
      }
    } else {
      audioActions.setSpeed(v);
    }
    schedulePresetSave();
  };

  // ── Pitch ─────────────────────────────────────────────────────────────────────

  const applyPitch = (sem: number, ct: number) => {
    setPitchSemitonesLocal(sem);
    setPitchCentsLocal(ct);
    audioActions.setPitch(sem, ct);
    schedulePresetSave();
  };

  // ── Loop inputs ───────────────────────────────────────────────────────────────

  const loopFocusRef = useRef<{ start: number | null; end: number | null }>({ start: null, end: null });

  /** Move playback to a loop bound that just changed (end seeks 1s before it so the cut is audible). */
  const seekForLoopChange = (which: "start" | "end", t: number, prev: number | null) => {
    if (prev !== null && Math.abs(prev - t) < 0.0005) return;
    if (which === "start") seekTo(t);
    else seekTo(Math.max(parseTimeInput(loopStartInput, dur) ?? 0, t - 1));
  };

  const commitLoopStart = (val: string, prev: number | null = parseTimeInput(loopStartInput, dur)) => {
    const t = parseTimeInput(val, dur);
    if (t === null) {
      setLoopStartInput("");
      audioActions.setLoopStart(null);
      schedulePresetSave();
      return;
    }
    const le = parseTimeInput(loopEndInput, dur);
    if (le !== null && t >= le) {
      showToast("Loop end must be after loop start.", { icon: "⚠️", tone: "warning" });
      return;
    }
    setLoopStartInput(formatTime(t));
    audioActions.setLoopStart(t);
    seekForLoopChange("start", t, prev);
    schedulePresetSave();
  };

  const commitLoopEnd = (val: string, prev: number | null = parseTimeInput(loopEndInput, dur)) => {
    const t = parseTimeInput(val, dur);
    if (t === null) {
      setLoopEndInput("");
      audioActions.setLoopEnd(null);
      schedulePresetSave();
      return;
    }
    const ls = parseTimeInput(loopStartInput, dur);
    if (ls !== null && t <= ls) {
      showToast("Loop end must be after loop start.", { icon: "⚠️", tone: "warning" });
      return;
    }
    setLoopEndInput(formatTime(t));
    audioActions.setLoopEnd(t);
    seekForLoopChange("end", t, prev);
    schedulePresetSave();
  };

  /** Fine-adjust a loop point by `delta` seconds (clamped to the resource). */
  const nudgeLoopPoint = (which: "start" | "end", delta: number) => {
    if (dur <= 0) return;
    const cur = which === "start"
      ? parseTimeInput(loopStartInput, dur) ?? 0
      : parseTimeInput(loopEndInput, dur) ?? dur;
    const next = Math.max(0, Math.min(dur, Math.round((cur + delta) * 1000) / 1000));
    (which === "start" ? commitLoopStart : commitLoopEnd)(String(next));
  };

  const nudgeKeyHandler = (which: "start" | "end") => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    nudgeLoopPoint(which, (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 0.1 : 0.01));
  };

  const setLoopPointFromPlayhead = (which: "start" | "end") => {
    if (dur <= 0) return;
    if (which === "start") {
      commitLoopStart(String(currentTime), currentTime);
      markerState.addMarkerAt(currentTime);
    } else {
      commitLoopEnd(String(currentTime), currentTime);
      markerState.addMarkerAt(currentTime);
    }
  };

  const clearLoop = () => {
    setLoopStartInput("");
    setLoopEndInput("");
    audioActions.setLoopStart(null);
    audioActions.setLoopEnd(null);
    regionState.setActiveRegionId(null);
    setPresetStatus("Loop cleared");
    schedulePresetSave();
  };

  const nudgeLoopBound = (which: "start" | "end", delta: number) => {
    if (dur <= 0) return;
    if (which === "start") {
      const cur = parseTimeInput(loopStartInput, dur) ?? 0;
      const le = parseTimeInput(loopEndInput, dur) ?? dur;
      const next = Math.max(0, Math.min(cur + delta, le - 0.01));
      setLoopStartInput(formatTime(next));
      audioActions.setLoopStart(next);
    } else {
      const cur = parseTimeInput(loopEndInput, dur) ?? dur;
      const ls = parseTimeInput(loopStartInput, dur) ?? 0;
      const next = Math.min(dur, Math.max(cur + delta, ls + 0.01));
      setLoopEndInput(formatTime(next));
      audioActions.setLoopEnd(next);
    }
    schedulePresetSave();
  };

  // ── Regions ───────────────────────────────────────────────────────────────────

  const saveRegion = async () => {
    if (dur <= 0) {
      showToast("Media not loaded.", { icon: "⚠️", tone: "warning" });
      return;
    }
    const ls = parseTimeInput(loopStartInput, dur) ?? 0;
    const le = parseTimeInput(loopEndInput, dur) ?? dur;
    if (le <= ls) {
      showToast("Loop end must be after loop start.", { icon: "⚠️", tone: "warning" });
      return;
    }
    const name = regionNameInput.trim() || `Region ${regionState.regionsRef.current.length + 1}`;
    const bpm = regionBpmInput.trim() ? Number(regionBpmInput) : null;
    const newRegion = await regionState.createRegion({
      name,
      start: ls,
      end: le,
      playbackSpeed: speedRef.current,
      speedIncreasePercent: loopIncreaseBy,
      speedIncreaseInterval: loopIncreaseAt,
      increaseEnabled: loopIncreaseEnabled,
      bpm,
    });
    setRegionNameInput("");
    setRegionBpmInput("");
    setLoopStartInput("");
    setLoopEndInput("");
    audioActions.setLoopStart(null);
    audioActions.setLoopEnd(null);
    setPresetStatus("Region saved");
    showToast(`Region "${newRegion.name}" saved.`, { icon: "📍" });
    savePreset({ silent: true });
  };

  // "1% better every day": each time a boosted region is applied on a day it
  // hasn't already been nudged, bump its saved speed 1% closer to 100% and
  // persist the new speed + today's date. Enabling the toggle records today's
  // date as a baseline without nudging — the first automatic bump happens the
  // next day the region is applied.
  // Previous → new bpm (or speed) of each region's daily +1% nudge, shown on its
  // card for as long as this resource stays open.
  const [boostNotes, setBoostNotes] = useState<Record<string, string>>({});
  useEffect(() => { setBoostNotes({}); }, [filePath]);

  const resolveDailyBoostSpeed = useCallback((region: Region): number => {
    if (!region.dailyBoostEnabled) return region.playbackSpeed;
    const today = todayLocalDateStr();
    if (region.lastBoostDate === today) return region.playbackSpeed;
    // The resource's BPM is the target tempo: the boost stops at the speed where the
    // region's own tempo reaches it, if that comes before 100%.
    const targetBpm = resources?.find(r => r.url === filePath)?.bpm ?? null;
    const cap = boostSpeedCap(region.bpm, targetBpm);
    if (region.lastBoostDate === undefined || region.playbackSpeed >= cap - 1e-9) {
      regionState.updateRegionAt(region.id, { lastBoostDate: today });
      savePreset({ silent: true });
      return region.playbackSpeed;
    }
    let boosted = Math.min(cap, region.playbackSpeed * 1.01);
    // Close enough to round to the target (the target tempo, or 100%): land on it exactly,
    // so the next day sees it as reached instead of nudging a fraction of a percent more.
    const roundsToTarget = region.bpm && targetBpm && cap < 1
      ? Math.round(region.bpm * boosted) >= Math.round(targetBpm)
      : Math.round(boosted * 100) >= 100;
    if (roundsToTarget) boosted = cap;
    const noteBpm = region.bpm ?? targetBpm;
    const note = `${noteBpm != null ? `${Math.round(noteBpm * boosted)} BPM ` : ""}(${(region.playbackSpeed * 100).toFixed(2)}-${(boosted * 100).toFixed(2)}%) on ${today}`;
    setBoostNotes(n => ({ ...n, [region.id]: note }));
    regionState.updateRegionAt(region.id, { playbackSpeed: boosted, lastBoostDate: today });
    savePreset({ silent: true });
    showToast(`"${region.name || "Region"}" nudged to ${Math.round(boosted * 100)}% (daily +1%).`, { icon: "📈" });
    return boosted;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regionState.updateRegionAt, savePreset, showToast, resources, filePath]);

  const toggleRegionDailyBoost = (id: string) => {
    const region = regionState.regionsRef.current.find(r => r.id === id);
    if (!region) return;
    const next = !region.dailyBoostEnabled;
    regionState.updateRegionAt(id, { dailyBoostEnabled: next, lastBoostDate: next ? todayLocalDateStr() : region.lastBoostDate });
    savePreset({ silent: true });
    showToast(next ? `"${region.name}" will nudge up 1% each day.` : `"${region.name}" daily boost turned off.`, { icon: "📈" });
  };

  const toggleRegionCountIn = (id: string) => {
    const region = regionState.regionsRef.current.find(r => r.id === id);
    if (!region) return;
    const next = !region.countIn;
    regionState.updateRegionAt(id, { countIn: next });
    savePreset({ silent: true });
    showToast(next ? `"${region.name}" will count in before it plays (when not at 100%).` : `"${region.name}" count-in turned off.`, { icon: "🥁" });
  };

  const [regionsModalOpen, setRegionsModalOpen] = useState(false);

  const saveRegionEdits = (edits: RegionEdit[]) => {
    for (const edit of edits) {
      const existing = regionState.regionsRef.current.find(r => r.id === edit.id);
      if (!existing) continue;
      if (existing.name === edit.name && existing.start === edit.start && existing.end === edit.end) continue;
      regionState.updateRegionAt(edit.id, { name: edit.name, start: edit.start, end: edit.end });
    }
    // Keep the live loop inputs in step if the applied region moved.
    const active = regionState.regionsRef.current.find(r => r.id === regionState.activeRegionIdRef.current);
    if (active) {
      setRegionNameInput(active.name ?? "");
      setLoopStartInput(formatTime(active.start));
      setLoopEndInput(formatTime(active.end));
      audioActions.setLoopStart(active.start);
      audioActions.setLoopEnd(active.end);
    }
    setRegionsModalOpen(false);
    setPresetStatus("Regions updated");
    savePreset({ silent: true });
  };

  const applyRegion = (id: string) => {
    if (sequenceActiveRef.current) stopSequence();
    if (regionState.activeRegionIdRef.current === id) {
      regionState.setActiveRegionId(null);
      setRegionNameInput("");
      setRegionBpmInput("");
      setLoopStartInput("");
      setLoopEndInput("");
      audioActions.setLoopStart(null);
      audioActions.setLoopEnd(null);
      return;
    }
    const region = regionState.regionsRef.current.find(r => r.id === id);
    if (!region) return;
    setLoopStartInput(formatTime(region.start));
    setLoopEndInput(formatTime(region.end));
    audioActions.setLoopStart(region.start);
    audioActions.setLoopEnd(region.end);
    applySpeed(resolveDailyBoostSpeed(region).toFixed(2));
    if (region.speedIncreasePercent !== undefined) {
      setLoopIncreaseByLocal(region.speedIncreasePercent);
      audioActions.setLoopIncreaseBy(region.speedIncreasePercent);
    }
    if (region.speedIncreaseInterval !== undefined) {
      setLoopIncreaseAtLocal(region.speedIncreaseInterval);
      audioActions.setLoopIncreaseAt(region.speedIncreaseInterval);
    }
    const incEnabled = region.increaseEnabled !== undefined
      ? Boolean(region.increaseEnabled)
      : region.speedIncreasePercent > 0;
    setLoopIncreaseEnabledLocal(incEnabled);
    audioActions.setLoopIncreaseEnabled(incEnabled);
    regionState.setActiveRegionId(id);
    setRegionNameInput(region.name ?? "");
    setRegionBpmInput(region.bpm != null ? String(region.bpm) : "");
    showToast(`Region "${region.name}" applied (${formatTime(region.start)} → ${formatTime(region.end)})`, { icon: "🎯" });
    if (isVideo && videoRef.current) seekVideo(videoRef.current, region.start);
    else audioActions.seek(region.start);
    schedulePresetSave();
  };

  // Keep the active region visible in the (scrollable) region list, however it
  // became active — sequence step, auto-tempo, dropdown or a click. Only the
  // list scrolls, never the page.
  useEffect(() => {
    const id = regionState.activeRegionId;
    if (!id) return;
    const list = document.getElementById("regionList");
    const item = list?.querySelector<HTMLElement>(`[data-region-id="${CSS.escape(id)}"]`);
    if (!list || !item) return;
    const l = list.getBoundingClientRect();
    const r = item.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop -= l.top - r.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }, [regionState.activeRegionId, regionState.regions.length]);

  const selectPlayMode = (mode: "single" | "sequence") => {
    if (mode === "single" && sequenceActiveRef.current) stopSequence();
    setPlayMode(mode);
  };

  // Single tab: "" plays the entire file, otherwise loops/plays the chosen region.
  const selectSingleRegion = (id: string) => {
    if (id === (regionState.activeRegionIdRef.current ?? "")) return;
    if (id === "") {
      clearLoop();
      setRegionNameInput("");
      setRegionBpmInput("");
      return;
    }
    applyRegion(id);
  };

  const [regionPendingDelete, setRegionPendingDelete] = useState<string | null>(null);

  const deleteRegion = (id: string) => {
    const wasActive = regionState.activeRegionIdRef.current === id;
    regionState.removeRegion(id);
    if (wasActive) { setRegionNameInput(""); setRegionBpmInput(""); }
    setPresetStatus("Region removed");
    showToast("Region removed.", { icon: "🗑", tone: "warning" });
    savePreset({ silent: true });
  };

  const renameRegion = (id: string, name: string) => {
    regionState.renameRegionAt(id, name);
    savePreset({ silent: true });
  };

  const updateActiveRegion = () => {
    const id = regionState.activeRegionIdRef.current;
    if (!id || dur <= 0) return;
    const ls = parseTimeInput(loopStartInput, dur) ?? 0;
    const le = parseTimeInput(loopEndInput, dur) ?? dur;
    if (le <= ls) {
      showToast("Loop end must be after loop start.", { icon: "⚠️", tone: "warning" });
      return;
    }
    const existing = regionState.regionsRef.current.find(r => r.id === id);
    const name = regionNameInput.trim() || existing?.name || "";
    const bpm = regionBpmInput.trim() ? Number(regionBpmInput) : null;
    regionState.updateRegionAt(id, {
      name,
      start: ls,
      end: le,
      playbackSpeed: speedRef.current,
      speedIncreasePercent: loopIncreaseBy,
      speedIncreaseInterval: loopIncreaseAt,
      increaseEnabled: loopIncreaseEnabled,
      bpm,
    });
    setPresetStatus("Region updated");
    showToast(`Region "${name}" updated.`, { icon: "✏️" });
    savePreset({ silent: true });
  };

  // ── Region sequence playback ─────────────────────────────────────────────────

  const seekTo = useCallback((t: number) => {
    if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
    else audioActions.seek(t);
  }, [isVideo, audioActions]);

  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;
  const countInTokenRef = useRef(0);
  const [countingIn, setCountingIn] = useState(false);

  const applySequenceStep = useCallback((region: Region): boolean => {
    // `region` may be a snapshot captured back when the sequence started
    // (sequenceOrderRef.current isn't refreshed while a sequence plays), so
    // it can go stale the moment resolveDailyBoostSpeed mutates the region —
    // re-fetch the live copy before checking/applying the daily boost, or a
    // looping sequence re-nudges (and re-announces) it on every lap instead
    // of once per day.
    const live = regionState.regionsRef.current.find(r => r.id === region.id) ?? region;
    const speed = resolveDailyBoostSpeed(live);
    const needsCountIn = Boolean(live.countIn) && Math.abs(speed - 1) > 0.001;
    if (needsCountIn) {
      if (isVideo) videoRef.current?.pause();
      else audioActions.pause();
    }
    // Contiguous regions play straight through: re-seeking to a start the
    // playhead is already at restarts the audio engine and audibly stutters.
    // The video's React currentTime lags the real playhead by up to a timeupdate
    // interval (~250ms), so read the live position and allow for that overshoot.
    const nowT = isVideo && videoRef.current ? getVideoTime(videoRef.current) : currentTimeRef.current;
    const tol = isVideo ? 0.3 : 0.1;
    const contiguous = !needsCountIn && nowT >= live.start - 0.1 && nowT - live.start <= tol;
    if (!contiguous) seekTo(live.start);
    applySpeed(speed.toFixed(2));
    setLoopIncreaseByLocal(live.speedIncreasePercent);
    audioActions.setLoopIncreaseBy(live.speedIncreasePercent);
    setLoopIncreaseAtLocal(live.speedIncreaseInterval);
    audioActions.setLoopIncreaseAt(live.speedIncreaseInterval);
    regionState.setActiveRegionId(live.id);
    if (!needsCountIn) return false;
    const token = ++countInTokenRef.current;
    setCountingIn(true);
    metronome.performCountIn().then(() => {
      if (countInTokenRef.current !== token) return;
      setCountingIn(false);
      if (!sequenceActiveRef.current) return;
      if (isVideo) videoRef.current?.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      else audioActions.play();
    });
    return true;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekTo, audioActions, regionState.setActiveRegionId, regionState.regionsRef, resolveDailyBoostSpeed, metronome.performCountIn]);

  const stopSequence = useCallback(() => {
    sequenceOrderRef.current = [];
    setSequenceActive(false);
    regionState.setActiveRegionId(null);
    // Drop the last step's bounds/name so
    // they aren't saved into the preset and re-selected on the next load.
    setLoopStartInput("");
    setLoopEndInput("");
    audioActions.setLoopStart(null);
    audioActions.setLoopEnd(null);
    setRegionNameInput("");
    setRegionBpmInput("");
    schedulePresetSave();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setSequenceActive, regionState.setActiveRegionId]);

  const startSequence = () => {
    const selected = regionState.regionsRef.current.filter(r => regionState.selectedIdsRef.current.includes(r.id));
    if (selected.length === 0) {
      showToast("Select at least one region to build a sequence.", { icon: "⚠️", tone: "warning" });
      return;
    }
    const order = [...selected].sort((a, b) => a.start - b.start);
    sequenceOrderRef.current = order;
    const startAt = Math.max(0, order.findIndex(r => r.id === sequenceStartIdRef.current));
    setSequenceIndex(startAt);
    sequenceLapRef.current = 1;
    sequenceStartMsRef.current = performance.now();
    setSequenceActive(true);
    // A count-in step starts playback itself once the count finishes.
    if (!applySequenceStep(order[startAt])) {
      if (isVideo) videoRef.current?.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      else audioActions.play();
    }
    showToast(`Sequence started · ${order.length} region${order.length !== 1 ? "s" : ""}.`, { icon: "▶" });
    schedulePresetSave();
  };

  startSequenceRef.current = startSequence;

  // Audio decodes asynchronously; once ready, start a sequence queued by the
  // file-load effect (video does this from its canplay handler).
  useEffect(() => {
    if (isVideo || audioState.status !== "ready" || !pendingAutoSequenceRef.current) return;
    pendingAutoSequenceRef.current = false;
    startSequenceRef.current();
  }, [isVideo, audioState.status]);

  // Moves past the current step: next region, wrap (Loop sequence), or finish.
  // Returns true when the sequence continues with a step that expects playback
  // to be running right now (i.e. not finished, and not waiting on a count-in
  // that starts playback itself).
  const advanceSequence = (): boolean => {
    const order = sequenceOrderRef.current;
    const nextIndex = sequenceIndexRef.current + 1;
    const sequenceMaxMin = sequenceLoopMaxMinutesRef.current;
    const sequenceElapsed = (sequenceLoopMaxUseParentRef.current && parentElapsedRef.current !== null
      ? parentElapsedRef.current
      : ownElapsedRef.current) ?? (performance.now() - sequenceStartMsRef.current) / 1000;
    const timeLeft = sequenceMaxMin === null || sequenceElapsed < sequenceMaxMin * 60;
    if (nextIndex < order.length) {
      setSequenceIndex(nextIndex);
      return !applySequenceStep(order[nextIndex]);
    } else if (sequenceLoopRef.current && (sequenceLoopMaxTimesRef.current === null || sequenceLapRef.current < sequenceLoopMaxTimesRef.current) && timeLeft) {
      sequenceLapRef.current++;
      const repeatAt = Math.max(0, order.findIndex(r => r.id === sequenceRepeatStartIdRef.current));
      setSequenceIndex(repeatAt);
      const countingIn = applySequenceStep(order[repeatAt]);
      // A region reaching the very end of a video leaves it ended/paused.
      if (isVideo && videoRef.current?.paused) videoRef.current.play().catch(() => {}); /* non-critical: autoplay policy rejection, no data loss */
      return !countingIn;
    } else {
      const rewindTo = sequenceLoopRef.current ? order[0]?.start : undefined;
      stopSequence();
      if (isVideo) videoRef.current?.pause();
      else audioActions.pause();
      // A bounded loop returns playback to the beginning of the sequence.
      if (rewindTo !== undefined) seekTo(rewindTo);
      showToast("Sequence finished.", { icon: "🏁" });
      return false;
    }
  };

  // Drives sequence advancement — fires on every currentTime update (seek or
  // playback), same pattern as the canvas render effect below.
  useEffect(() => {
    if (!sequenceActiveRef.current || dur <= 0) return;
    const current = sequenceOrderRef.current[sequenceIndexRef.current];
    if (!current) return;
    const EPS = 0.05;
    if (currentTime < current.end - EPS) return;
    advanceSequence();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, dur]);

  // Audio can run off the end of the file between currentTime updates (the
  // engine resets to 0 without the playhead ever being seen at the region end),
  // which would leave the sequence stalled — treat that as the step finishing.
  const advanceSequenceRef = useRef(advanceSequence);
  advanceSequenceRef.current = advanceSequence;
  useEffect(() => {
    if (isVideo) return;
    audioActions.setOnTrackEnded(() => {
      if (!sequenceActiveRef.current) return;
      const current = sequenceOrderRef.current[sequenceIndexRef.current];
      if (!current || current.end < dur - 0.1) return;
      // The engine has already stopped at the end of the file, so a step that
      // continues the sequence (loop wrap) must restart playback itself — the
      // seek alone leaves it paused when the end lands between frames.
      if (advanceSequenceRef.current()) audioActions.play();
    });
    return () => audioActions.setOnTrackEnded(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVideo, dur]);

  // ── Auto tempo for checkbox-selected regions during normal playback ─────────
  // Distinct from sequence playback: this runs during ordinary playback/scrubbing
  // and doesn't jump the playhead — it just matches tempo to whichever selected
  // region (if any) currently contains the playhead, reverting to normal outside one.
  const autoTempoRegionIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (sequenceActiveRef.current || dur <= 0) return;
    // Single mode plays the entire file or the one selected region — checked
    // (sequence) regions must not take over tempo/active region there.
    if (playModeRef.current !== "sequence") {
      if (autoTempoRegionIdRef.current !== null) {
        autoTempoRegionIdRef.current = null;
        applySpeed("1.00");
        regionState.setActiveRegionId(null);
      }
      return;
    }
    const t = currentTime;
    // The current region owns its own loop: while the playhead is inside the
    // loop being played/edited (e.g. after nudging its start back into the
    // previous region), don't hand control to whatever region lies underneath,
    // or that region would become current and overwrite the In/Out fields.
    const ls = parseTimeInput(loopStartInput, dur);
    const le = parseTimeInput(loopEndInput, dur);
    if (regionState.activeRegionIdRef.current && ls !== null && le !== null && t >= ls && t < le) return;
    const match = regionState.regionsRef.current.find(r =>
      regionState.selectedIdsRef.current.includes(r.id) && t >= r.start && t < r.end
    );
    if (match) {
      if (autoTempoRegionIdRef.current !== match.id) {
        autoTempoRegionIdRef.current = match.id;
        applySpeed(resolveDailyBoostSpeed(match).toFixed(2));
        setLoopIncreaseByLocal(match.speedIncreasePercent);
        audioActions.setLoopIncreaseBy(match.speedIncreasePercent);
        setLoopIncreaseAtLocal(match.speedIncreaseInterval);
        audioActions.setLoopIncreaseAt(match.speedIncreaseInterval);
        regionState.setActiveRegionId(match.id);
      }
    } else if (autoTempoRegionIdRef.current !== null) {
      autoTempoRegionIdRef.current = null;
      applySpeed("1.00");
      regionState.setActiveRegionId(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, dur]);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────────

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Shortcut rebind mode
      if (shortcuts.pendingRebind !== null) {
        e.preventDefault();
        if (e.key === "Escape") {
          shortcuts.setPendingRebind(null);
          return;
        }
        const base = normalizeKey(e.key);
        const mods: string[] = [];
        if (e.ctrlKey) mods.push("Ctrl");
        if (e.metaKey) mods.push("Meta");
        if (e.altKey) mods.push("Alt");
        if (e.shiftKey) mods.push("Shift");
        const key = mods.length ? `${mods.join("+")}+${base}` : base;
        shortcuts.commitRebind(shortcuts.pendingRebind, key);
        shortcuts.setPendingRebind(null);
        return;
      }

      if (e.key === "Escape" && shortcuts.paletteOpen) {
        shortcuts.setPaletteOpen(false);
        return;
      }

      const target = e.target as HTMLElement;
      const isTyping =
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLInputElement && !["range", "checkbox"].includes(target.type)) ||
        target.isContentEditable;
      if (isTyping) return;
      if (shortcuts.paletteOpen) return;

      const base = normalizeKey(e.key);
      const mods: string[] = [];
      if (e.ctrlKey) mods.push("Ctrl");
      if (e.metaKey) mods.push("Meta");
      if (e.altKey) mods.push("Alt");
      if (e.shiftKey) mods.push("Shift");
      const pressedKey = mods.length ? `${mods.join("+")}+${base}` : base;

      const bindings = shortcuts.bindingsRef.current;
      let actionId = Object.keys(bindings).find(id => bindings[id] === pressedKey);
      if (!actionId && e.key === "+" && bindings.increaseSpeed === "=") actionId = "increaseSpeed";
      if (!actionId) return;
      e.preventDefault();

      const step = 0.05;
      const curSpd = parseFloat(speedInput) || 1;

      switch (actionId) {
        case "togglePlayPause": handlePlayPause(); break;
        case "increaseSpeed": applySpeed(Math.min(2.0, curSpd + step).toFixed(2)); break;
        case "decreaseSpeed": applySpeed(Math.max(0.25, curSpd - step).toFixed(2)); break;
        case "seekBackward": {
          if (dur <= 0) break;
          const t = Math.max(0, currentTime - SEEK_STEP);
          if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
          else audioActions.seek(t);
          break;
        }
        case "seekForward": {
          if (dur <= 0) break;
          const t = Math.min(dur, currentTime + SEEK_STEP);
          if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
          else audioActions.seek(t);
          break;
        }
        case "jumpForward": jumpByPercent(0.05); break;
        case "jumpBackward": jumpByPercent(-0.05); break;
        case "setLoopStart": setLoopPointFromPlayhead("start"); break;
        case "setLoopEnd": setLoopPointFromPlayhead("end"); break;
        case "toggleLoop": {
          if (sequenceActiveRef.current) break; // locked while a sequence plays
          const next = !loopEnabled;
          setLoopEnabledLocal(next);
          audioActions.setLoopEnabled(next);
          schedulePresetSave();
          break;
        }
        case "nudgeLoopStartBack": nudgeLoopBound("start", -(dur * 0.05)); break;
        case "nudgeLoopStartForward": nudgeLoopBound("start", dur * 0.05); break;
        case "nudgeLoopEndBack": nudgeLoopBound("end", -(dur * 0.05)); break;
        case "nudgeLoopEndForward": nudgeLoopBound("end", dur * 0.05); break;
        case "nudgeLoopStartBackSmall": nudgeLoopBound("start", -LOOP_NUDGE); break;
        case "nudgeLoopStartForwardSmall": nudgeLoopBound("start", LOOP_NUDGE); break;
        case "nudgeLoopEndBackSmall": nudgeLoopBound("end", -LOOP_NUDGE); break;
        case "nudgeLoopEndForwardSmall": nudgeLoopBound("end", LOOP_NUDGE); break;
        case "nudgeMarkerBack": markerState.nudgeSelected(-MARKER_NUDGE); break;
        case "nudgeMarkerForward": markerState.nudgeSelected(MARKER_NUDGE); break;
        case "addMarker": markerState.addMarkerFromCurrentTime(); break;
        case "prevMarker": markerState.jumpToMarker("prev"); break;
        case "nextMarker": markerState.jumpToMarker("next"); break;
        case "closePlayer": onClose(); break;
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcuts.pendingRebind, shortcuts.paletteOpen, shortcuts.bindingsRef, shortcuts.commitRebind, shortcuts.setPendingRebind, shortcuts.setPaletteOpen, loopEnabled, dur, speedInput, currentTime]);

  // ── Render ───────────────────────────────────────────────────────────────────

  const atNormalSpeed = Math.abs((parseFloat(speedInput) || 1) - 1) < 0.001;

  // The active region's own bpm, adjusted live by the *current* playback
  // speed (not the region's saved speed) — recalculates as the speed
  // changes, whether from the slider, typed input, or an automatic loop
  // speed-increase, same pattern as the metronome's speed-follow display.
  const activeRegion = regionState.regions.find(r => r.id === regionState.activeRegionId);
  // Falls back to the playing resource's own bpm when no region supplies one.
  const resourceBpm = resources?.find(r => r.url === filePath)?.bpm ?? null;
  const baseBpm = activeRegion?.bpm ?? resourceBpm;
  const activeRegionBpm = baseBpm != null
    ? Math.round(baseBpm * (parseFloat(speedInput) || 1))
    : null;

  return (
    <div className="media-player" data-testid="media-player">
      {regionsModalOpen && (
        <RegionsEditorModal
          regions={regionState.regions}
          formatTime={formatTime}
          parseTime={text => parseTimeInput(text, dur)}
          onSave={saveRegionEdits}
          onClose={() => setRegionsModalOpen(false)}
        />
      )}
      {regionPendingDelete && (
        <ConfirmModal
          title="Remove region?"
          message={`Remove region "${regionState.regions.find(r => r.id === regionPendingDelete)?.name ?? ""}"? This can't be undone.`}
          confirmLabel="Remove"
          onConfirm={() => { deleteRegion(regionPendingDelete); setRegionPendingDelete(null); }}
          onCancel={() => setRegionPendingDelete(null)}
        />
      )}
      {persistError && <ErrorModal error={persistError} onDismiss={() => setPersistError(null)} />}

      {/* Toasts */}
      <div className="mp-toasts">
        {toasts.map(t => (
          <div key={t.id} className={`mp-toast mp-toast--${t.tone}`}>
            <span>{t.icon}</span> {t.message}
          </div>
        ))}
      </div>

      {/* Shortcut palette */}
      {shortcuts.paletteOpen && (
        <div className="mp-palette-backdrop" onClick={() => shortcuts.setPaletteOpen(false)}>
          <div className="mp-palette" onClick={e => e.stopPropagation()}>
            <div className="mp-palette-header">
              <span>Keyboard Shortcuts</span>
              <button className="btn-ghost btn-xs" onClick={shortcuts.resetToDefaults}>Reset defaults</button>
              <button className="btn-ghost btn-xs" onClick={() => shortcuts.setPaletteOpen(false)}>✕</button>
            </div>
            <ul className="mp-palette-list">
              {shortcutOrder.map(id => {
                const meta = shortcutMeta[id];
                if (!meta) return null;
                return (
                  <li key={id} className="mp-palette-item">
                    <div>
                      <div className="mp-palette-label">{meta.label}</div>
                      <div className="mp-palette-desc">{meta.description}</div>
                    </div>
                    <button
                      className={`mp-shortcut-key ${shortcuts.pendingRebind === id ? "is-recording" : ""}`}
                      onClick={() => shortcuts.setPendingRebind(id)}
                    >
                      {shortcuts.pendingRebind === id ? "Press a key…" : formatShortcutKey(shortcuts.bindings[id] ?? "")}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Resources — reachable without stopping playback */}
      {resourcesOpen && resources && resources.length > 0 && (
        <div className="mp-palette-backdrop" onClick={() => setResourcesOpen(false)}>
          <div className="mp-palette" onClick={e => e.stopPropagation()}>
            <div className="mp-palette-header">
              <span>Resources</span>
              <button className="btn-ghost btn-xs" onClick={() => setResourcesOpen(false)}>✕</button>
            </div>
            <div className="mp-resources-body">
              <ResourceLinks
                resources={resources}
                onOpenFile={(path, mt, itemKey, res) => {
                  onOpenFile?.(path, mt, itemKey, res);
                  setResourcesOpen(false);
                }}
                onGpView={onGpView}
              />
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="media-player__header">
        <div className="media-player__title-group">
          <span className="media-player__item-name">{itemName}</span>
          <span className="media-player__type-badge">{isVideo ? "Video" : "Audio"}</span>
          {!isVideo && audioState.detectedBpm && (
            <span className="media-player__bpm-badge">~{audioState.detectedBpm} BPM</span>
          )}
          {timerElapsed !== undefined && (
            <span className={`media-player__session-timer${isTimerActive ? " media-player__session-timer--active" : ""}`}>
              {formatTime(timerElapsed)}{parentTimerElapsed !== undefined && `/${formatTime(parentTimerElapsed)}`}
            </span>
          )}
        </div>
        <div className="media-player__header-actions">
          <span className="media-player__preset-status">{presetStatus}</span>
          {resources && resources.length > 0 && (
            <button className="btn-ghost btn-xs" onClick={() => setResourcesOpen(true)} title="Open other resources without stopping playback">
              🔗 Resources
            </button>
          )}
          {onEditResource && (
            <button className="btn-ghost btn-xs" data-testid="player-edit-resource" onClick={onEditResource} title="Edit this resource (name, BPM, what plays on open) without stopping playback">
              ✏ Edit
            </button>
          )}
          <button className="btn-ghost btn-xs" onClick={() => shortcuts.setPaletteOpen(true)} title="Keyboard shortcuts">
            ⌨ Shortcuts
          </button>
          <button className="btn-ghost media-player__close" onClick={onClose} title="Close player">
            <XMarkIcon style={{ width: 14, height: 14 }} />
          </button>
        </div>
      </div>

      {/* Video element */}
      {isVideo && (
        <div className="media-player__video-area">
          <video
            ref={videoRef}
            className="media-player__video"
            controls={false}
            playsInline
            preload="auto"
          />
        </div>
      )}

      {/* Transport */}
      <div className="media-player__transport">
        <span className="media-player__time">
          <span className="media-player__time-elapsed">{formatTime(currentTime)}</span>
          {" / "}
          <span className="media-player__time-total">{formatTime(dur)}</span>
        </span>
        <div className="media-player__transport-btns">
          <button className="btn-ghost btn-xs" onClick={() => jumpByPercent(-0.05)} title="Skip back 5%">
            <BackwardIcon />
          </button>
          <button className="btn-ghost btn-xs" onClick={() => {
            const ls = parseTimeInput(loopStartInput, dur);
            const t = ls ?? 0;
            if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
            else audioActions.seek(t);
          }} title="Go to loop start">⏮</button>
          <button
            className="btn-primary media-player__play-btn"
            onClick={handlePlayPause}
            disabled={!isVideo && audioState.status === "loading"}
            title={playing ? "Pause" : "Play"}
          >
            {playing ? "⏸" : "▶"}
          </button>
          <button className="btn-ghost btn-xs" onClick={() => {
            const le = parseTimeInput(loopEndInput, dur);
            const t = le ?? dur;
            if (isVideo && videoRef.current) seekVideo(videoRef.current, t);
            else audioActions.seek(t);
          }} title="Go to loop end">⏭</button>
          <button className="btn-ghost btn-xs" onClick={() => jumpByPercent(0.05)} title="Skip forward 5%">
            <ForwardIcon />
          </button>
        </div>

        {/* Centered in the space between the playback controls and the speed slider */}
        <div className="media-player__bpm-row">
          {countingIn && <span className="media-player__region-bpm" id="countInIndicator">🥁 Counting in…</span>}
          {!countingIn && (bpmFlash != null || activeRegionBpm != null) && (
            <span className="media-player__region-bpm" id="regionBpmIndicator" title="Active region's bpm (or the resource's, if no region has one), adjusted for the current playback speed">
              {bpmFlash != null ? `${bpmFlash.prev} → ${bpmFlash.next}${bpmFlash.unit && ` ${bpmFlash.unit}`}` : `${activeRegionBpm} BPM`}
            </span>
          )}
        </div>

        <div className="media-player__speed-group">
          <label className="media-player__speed-label">Speed</label>
          <input
            type="range"
            id="playbackSpeed"
            className="media-player__speed-slider"
            min="0.25" max="2.0" step="0.05"
            value={speedInput}
            onChange={(e: ChangeEvent<HTMLInputElement>) => applySpeed(e.target.value)}
          />
          <input
            type="number"
            className="media-player__speed-input"
            min="0.25" max="2.0" step="0.05"
            value={speedInput}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setSpeedInput(e.target.value)}
            onBlur={(e) => applySpeed(e.target.value)}
          />
          <span
            className={`media-player__speed-pct ${atNormalSpeed ? "normal-speed" : ""}`}
            id="speedIndicator"
          >
            {Math.round((parseFloat(speedInput) || 1) * 100)}%
          </span>
        </div>
      </div>

      {/* Waveform / timeline canvas */}
      <div className="media-player__canvas-wrap" data-video={isVideo ? "true" : "false"}>
        <canvas
          ref={canvasRef}
          id="waveCanvas"
          className="media-player__canvas"
          onMouseDown={handleCanvasMouseDown}
          onDoubleClick={handleCanvasDblClick}
          title="Click to seek · Double-click to add marker"
        />
        {/* Loop handles */}
        <div
          ref={loopHandleContainerRef}
          id="loopHandleContainer"
          className="media-player__loop-handles"
        >
          {loopHandleStartPct !== null && (
            <div
              id="loopHandleStart"
              className="media-player__loop-handle media-player__loop-handle--start"
              style={{ left: `${loopHandleStartPct}%` }}
              onMouseDown={handleHandleMouseDown("start")}
              onPointerDown={handleHandleMouseDown("start")}
              title="Loop start"
            >
              <div className="media-player__loop-handle-thumb" />
            </div>
          )}
          {loopHandleEndPct !== null && (
            <div
              id="loopHandleEnd"
              className="media-player__loop-handle media-player__loop-handle--end"
              style={{ left: `${loopHandleEndPct}%` }}
              onMouseDown={handleHandleMouseDown("end")}
              onPointerDown={handleHandleMouseDown("end")}
              title="Loop end"
            >
              <div className="media-player__loop-handle-thumb" />
            </div>
          )}
        </div>
        {!isVideo && audioState.status === "loading" && (
          <div className="media-player__canvas-status">Loading…</div>
        )}
        {!isVideo && audioState.status === "error" && (
          <div className="media-player__canvas-status">
            Failed to load file{audioState.errorMessage ? `: ${audioState.errorMessage}` : ""}
          </div>
        )}
      </div>

      {/* Markers — sits directly under the timeline */}
      <section className="mp-section mp-markers-bar">
        <div className="mp-section-header">
          <span className="mp-section-label">Markers</span>
          <span id="waveMarkerLabel" className="mp-marker-count">
            {markerState.markers.length} marker{markerState.markers.length !== 1 ? "s" : ""}
            {markerState.selectedIdx >= 0 ? ` · ${markerState.selectedIdx + 1}/${markerState.markers.length} selected` : ""}
          </span>
        </div>
        <div className="mp-row mp-row--wrap">
          <button className="btn-ghost btn-xs" id="waveAddMarkerBtn" onClick={markerState.addMarkerFromCurrentTime} title="Add marker at playhead">Add</button>
          <button className="btn-ghost btn-xs" id="wavePrevMarkerBtn" onClick={() => markerState.jumpToMarker("prev")} disabled={markerState.selectedIdx <= 0} title="Previous marker">◀ Prev</button>
          <button className="btn-ghost btn-xs" id="waveNextMarkerBtn" onClick={() => markerState.jumpToMarker("next")} disabled={!markerState.markers.length || markerState.selectedIdx >= markerState.markers.length - 1} title="Next marker">Next ▶</button>
          <button className="btn-ghost btn-xs" id="waveDeleteMarkerBtn" onClick={markerState.deleteSelected} disabled={markerState.selectedIdx < 0} title="Delete selected marker">Delete</button>
          <button className="btn-ghost btn-xs" id="waveClearMarkersBtn" onClick={markerState.clearAll} disabled={!markerState.markers.length} title="Clear all markers">Clear all</button>
          <span className="mp-marker-sep">·</span>
          <div className="media-player__loop-inputs">
            <div className="media-player__loop-field">
              <label>In</label>
              <input
                type="text"
                id="loopStart"
                className="media-player__loop-time-input"
                placeholder="0:00"
                value={loopStartInput}
                onChange={e => setLoopStartInput(e.target.value)}
                onFocus={() => { loopFocusRef.current.start = parseTimeInput(loopStartInput, dur); }}
                onBlur={e => commitLoopStart(e.target.value, loopFocusRef.current.start)}
                onKeyDown={nudgeKeyHandler("start")}
              />
              <button className="btn-ghost btn-xs" onClick={() => setLoopPointFromPlayhead("start")} title="Set from playhead">◁</button>
              {(["-0.1", "-0.01", "-0.001", "+0.001", "+0.01", "+0.1"] as const).map(d => (
                <button key={d} className="btn-ghost btn-xs" data-loop-nudge={`start:${d}`} title={`Move start ${d}s (↑/↓ in the field: 0.01s, Shift 0.1s)`} onClick={() => nudgeLoopPoint("start", Number(d))}>{d}</button>
              ))}
            </div>
            <div className="media-player__loop-field">
              <label>Out</label>
              <input
                type="text"
                id="loopEnd"
                className="media-player__loop-time-input"
                placeholder="end"
                value={loopEndInput}
                onChange={e => setLoopEndInput(e.target.value)}
                onFocus={() => { loopFocusRef.current.end = parseTimeInput(loopEndInput, dur); }}
                onBlur={e => commitLoopEnd(e.target.value, loopFocusRef.current.end)}
                onKeyDown={nudgeKeyHandler("end")}
              />
              <button className="btn-ghost btn-xs" onClick={() => setLoopPointFromPlayhead("end")} title="Set from playhead">▷</button>
              {(["-0.1", "-0.01", "-0.001", "+0.001", "+0.01", "+0.1"] as const).map(d => (
                <button key={d} className="btn-ghost btn-xs" data-loop-nudge={`end:${d}`} title={`Move end ${d}s (↑/↓ in the field: 0.01s, Shift 0.1s)`} onClick={() => nudgeLoopPoint("end", Number(d))}>{d}</button>
              ))}
            </div>
          </div>
          {markerState.selectedIdx >= 0 && (
            <>
              <span className="mp-marker-sep">·</span>
              <label className="mp-pitch-label">Name</label>
              <input
                type="text"
                id="waveMarkerName"
                className="mp-marker-name-input"
                value={markerState.nameInput}
                placeholder="Marker name…"
                onChange={e => markerState.renameSelected(e.target.value)}
              />
            </>
          )}
        </div>
      </section>

      {/* Controls panel */}
      <div className="media-player__controls">

        {/* Two-column controls area */}
        <div className="media-player__cols">

          {/* Left column */}
          <div className="media-player__col">

            {/* Playback: Single (entire file or one region, with loop / auto-increase / break) or Sequence */}
            <section className="mp-section mp-section--fill">
              <div className="mp-tabs" role="tablist" aria-label="Playback mode">
                {(["single", "sequence"] as const).map(mode => (
                  <button
                    key={mode}
                    role="tab"
                    className={`mp-tab ${playMode === mode ? "is-active" : ""}`}
                    data-play-mode={mode}
                    aria-selected={playMode === mode}
                    onClick={() => selectPlayMode(mode)}
                  >
                    {mode === "single" ? "Single" : "Sequence"}
                  </button>
                ))}
              </div>
              <div data-play-panel="single" hidden={playMode !== "single"}>
              <div className="mp-section-header">
                <span className="mp-section-label">Loop</span>
                <button className="btn-ghost btn-xs" onClick={clearLoop} title="Clear loop">Clear</button>
              </div>
              <div className="mp-row">
                <label className="mp-pitch-label" htmlFor="singleRegionSelect">Play</label>
                <select
                  id="singleRegionSelect"
                  className="mp-single-region-select"
                  value={regionState.activeRegionId ?? ""}
                  onChange={e => selectSingleRegion(e.target.value)}
                >
                  <option value="">Entire file</option>
                  {regionState.regions.map((r, i) => (
                    <option key={r.id} value={r.id}>{r.name || `Region ${i + 1}`}</option>
                  ))}
                </select>
              </div>
              <div className="mp-row">
                <label className="media-player__checkbox-label">
                  <input
                    type="checkbox"
                    id="loopPlayback"
                    checked={loopEnabled}
                    disabled={sequenceActive}
                    onChange={e => {
                      setLoopEnabledLocal(e.target.checked);
                      audioActions.setLoopEnabled(e.target.checked);
                      schedulePresetSave();
                    }}
                  />
                  Loop
                </label>
                <OptionalIntInput
                  id="loopMaxTimes"
                  className="media-player__loop-num-input"
                  value={loopMaxTimes}
                  placeholder="∞"
                  title="Number of passes before stopping (blank = loop forever)"
                  onCommit={v => {
                    setLoopMaxTimesLocal(v);
                    loopMaxTimesRef.current = v;
                    audioActions.setLoopMaxTimes(v);
                    videoPassCountRef.current = 0;
                    schedulePresetSave();
                  }}
                />
                <span>times</span>
                <span>or</span>
                <OptionalMinutesInput
                  id="loopMaxMinutes"
                  className="media-player__loop-num-input"
                  value={loopMaxMinutes}
                  placeholder="∞"
                  title="Time on this item's timer before stopping, as minutes (6), minutes:seconds (6:30) or seconds (90s) — stops when the next pass would start at or after this (blank = no time limit)"
                  onCommit={v => {
                    setLoopMaxMinutesLocal(v);
                    loopMaxMinutesRef.current = v;
                    audioActions.setLoopMaxSeconds(v === null ? null : v * 60);
                    schedulePresetSave();
                  }}
                />
                <span>min</span>
                <label
                  className="media-player__checkbox-label"
                  title={parentTimerElapsed === undefined
                    ? "Only available when this item belongs to a parent"
                    : "Count the parent's total practice time (the right-hand timer) toward the limit instead of this item's own timer (the left-hand one)"}
                >
                  <input
                    type="checkbox"
                    id="loopMaxUseParent"
                    checked={loopMaxUseParent}
                    disabled={parentTimerElapsed === undefined}
                    onChange={e => {
                      setLoopMaxUseParentLocal(e.target.checked);
                      loopMaxUseParentRef.current = e.target.checked;
                      
                      schedulePresetSave();
                    }}
                  />
                  of parent total
                </label>
              </div>
              <div className="media-player__loop-increase">
                <label className="media-player__checkbox-label">
                  <input
                    type="checkbox"
                    id="loopIncrease"
                    checked={loopIncreaseEnabled}
                    onChange={e => {
                      setLoopIncreaseEnabledLocal(e.target.checked);
                      audioActions.setLoopIncreaseEnabled(e.target.checked);
                      schedulePresetSave();
                    }}
                  />
                  Auto-increase
                </label>
                <PositiveIntInput
                  id="loopIncreaseBy"
                  className="media-player__loop-num-input"
                  min="1" max="50"
                  value={loopIncreaseBy}
                  onCommit={v => {
                    setLoopIncreaseByLocal(v);
                    audioActions.setLoopIncreaseBy(v);
                    schedulePresetSave();
                  }}
                  title="Percent increase"
                />
                <span>% every</span>
                <PositiveIntInput
                  id="loopIncreaseAt"
                  className="media-player__loop-num-input"
                  min="1" max="20"
                  value={loopIncreaseAt}
                  onCommit={v => {
                    setLoopIncreaseAtLocal(v);
                    audioActions.setLoopIncreaseAt(v);
                    schedulePresetSave();
                  }}
                  title="Loop count before bump"
                />
                <span>loops</span>
              </div>
              <div className="media-player__loop-increase">
                <label className="media-player__checkbox-label">
                  <input
                    type="checkbox"
                    id="loopBreak"
                    checked={loopBreakEnabled}
                    onChange={e => {
                      setLoopBreakEnabledLocal(e.target.checked);
                      audioActions.setLoopBreakEnabled(e.target.checked);
                      schedulePresetSave();
                    }}
                  />
                  Break
                </label>
                <span>Pause</span>
                <PositiveIntInput
                  id="loopBreakDuration"
                  className="media-player__loop-num-input"
                  min="1" max="60"
                  value={loopBreakDuration}
                  disabled={!loopBreakEnabled}
                  onCommit={v => {
                    setLoopBreakDurationLocal(v);
                    audioActions.setLoopBreakDuration(v);
                    schedulePresetSave();
                  }}
                  title="Seconds to pause"
                />
                <span>sec every</span>
                <PositiveIntInput
                  id="loopBreakAfter"
                  className="media-player__loop-num-input"
                  min="1" max="50"
                  value={loopBreakAfter}
                  disabled={!loopBreakEnabled}
                  onCommit={v => {
                    setLoopBreakAfterLocal(v);
                    audioActions.setLoopBreakAfter(v);
                    schedulePresetSave();
                  }}
                  title="Loops between breaks"
                />
                <span>loops + count-in</span>
              </div>
              </div>
              <div data-play-panel="sequence" hidden={playMode !== "sequence"}>
                <div className="mp-section-header">
                  <span className="mp-section-label">Sequence</span>
                </div>
                {regionState.regions.length === 0 && (
                  <p className="mp-empty-state">Save regions, then check them in the Regions list to build a sequence.</p>
                )}
                <div className="mp-row mp-row--wrap">
                  <button
                    className="btn-ghost btn-xs"
                    id="playSequenceBtn"
                    onClick={sequenceActive ? stopSequence : startSequence}
                    disabled={!sequenceActive && regionState.selectedIds.length === 0}
                    title="Play checked regions in order, applying each region's speed"
                  >
                    {sequenceActive ? "⏹ Stop Sequence" : "▶ Play Sequence"}
                  </button>
                  <label className="media-player__checkbox-label">
                    <input
                      type="checkbox"
                      id="sequenceLoopToggle"
                      checked={sequenceLoop}
                      disabled={sequenceActive}
                      onChange={e => {
                        setSequenceLoopLocal(e.target.checked);
                        schedulePresetSave();
                      }}
                    />
                    Loop sequence
                  </label>
                  <OptionalIntInput
                    id="sequenceLoopMaxTimes"
                    className="media-player__loop-num-input"
                    value={sequenceLoopMaxTimes}
                    placeholder="∞"
                    disabled={sequenceActive}
                    title="Number of laps before stopping (blank = loop forever)"
                    onCommit={v => {
                      setSequenceLoopMaxTimesLocal(v);
                      sequenceLoopMaxTimesRef.current = v;
                      schedulePresetSave();
                    }}
                  />
                  <span>times</span>
                  <span>or</span>
                  <OptionalMinutesInput
                    id="sequenceLoopMaxMinutes"
                    className="media-player__loop-num-input"
                    value={sequenceLoopMaxMinutes}
                    placeholder="∞"
                    disabled={sequenceActive}
                    title="Time on this item's timer before stopping, as minutes (6), minutes:seconds (6:30) or seconds (90s) — stops when the next lap would start at or after this (blank = no time limit)"
                    onCommit={v => {
                      setSequenceLoopMaxMinutesLocal(v);
                      sequenceLoopMaxMinutesRef.current = v;
                      schedulePresetSave();
                    }}
                  />
                  <span>min</span>
                  <label
                    className="media-player__checkbox-label"
                    title={parentTimerElapsed === undefined
                      ? "Only available when this item belongs to a parent"
                      : "Count the parent's total practice time (the right-hand timer) toward the limit instead of just this sequence's playing time"}
                  >
                    <input
                      type="checkbox"
                      id="sequenceLoopMaxUseParent"
                      checked={sequenceLoopMaxUseParent}
                      disabled={parentTimerElapsed === undefined || sequenceActive}
                      onChange={e => {
                        setSequenceLoopMaxUseParentLocal(e.target.checked);
                        sequenceLoopMaxUseParentRef.current = e.target.checked;
                        schedulePresetSave();
                      }}
                    />
                    of parent total
                  </label>
                  {(["Start at", "Repeats start at"] as const).map(label => {
                    const repeat = label !== "Start at";
                    const id = repeat ? "sequenceRepeatRegion" : "sequenceStartRegion";
                    const chosen = repeat ? sequenceRepeatStartId : sequenceStartId;
                    const checked = [...regionState.regions].filter(r => regionState.selectedIds.includes(r.id)).sort((a, b) => a.start - b.start);
                    return (
                      <label key={id} className="media-player__checkbox-label" title={repeat ? "The region each repeat of a looped sequence starts at" : "The region the first lap starts at"}>
                        {label}
                        <select
                          id={id}
                          value={checked.some(r => r.id === chosen) ? chosen : ""}
                          disabled={sequenceActive || checked.length < 2}
                          onChange={e => {
                            if (repeat) {
                              setSequenceRepeatStartIdLocal(e.target.value);
                              sequenceRepeatStartIdRef.current = e.target.value;
                            } else {
                              setSequenceStartIdLocal(e.target.value);
                              sequenceStartIdRef.current = e.target.value;
                            }
                            schedulePresetSave();
                          }}
                        >
                          <option value="">First</option>
                          {checked.map(r => (
                            <option key={r.id} value={r.id}>{r.name || `${r.start.toFixed(1)}s`}</option>
                          ))}
                        </select>
                      </label>
                    );
                  })}
                  {sequenceActive && (
                    <span id="sequenceStatus" className="mp-marker-count">
                      Playing {sequenceIndex + 1}/{sequenceOrderRef.current.length}
                      {sequenceOrderRef.current[sequenceIndex]?.name ? ` · ${sequenceOrderRef.current[sequenceIndex].name}` : ""}
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Pitch (audio only) */}
            {!isVideo && (
              <section className="mp-section">
                <div className="mp-section-header">
                  <span className="mp-section-label">Pitch</span>
                  <span id="pitchSummary" className="mp-pitch-summary">{pitchSemitones} st / {pitchCents} ct</span>
                  <button className="btn-ghost btn-xs" onClick={() => applyPitch(0, 0)} id="resetPitchBtn">Reset</button>
                </div>
                <div className="mp-pitch-row">
                  <label className="mp-pitch-label">Semitones</label>
                  <input
                    type="range"
                    id="semitoneShift"
                    className="mp-pitch-slider"
                    min="-12" max="12" step="1"
                    value={pitchSemitones}
                    onChange={e => applyPitch(Number(e.target.value), pitchCents)}
                  />
                  <span id="semitoneValue" className="mp-pitch-value">{pitchSemitones}</span>
                </div>
                <div className="mp-pitch-row">
                  <label className="mp-pitch-label">Cents</label>
                  <input
                    type="range"
                    id="centShift"
                    className="mp-pitch-slider"
                    min="-100" max="100" step="1"
                    value={pitchCents}
                    onChange={e => applyPitch(pitchSemitones, Number(e.target.value))}
                  />
                  <span id="centValue" className="mp-pitch-value">{pitchCents}</span>
                </div>
              </section>
            )}

            {/* Instrument filter (audio only) */}
            {!isVideo && <section className="mp-section mp-instruments">
              <div className="mp-section-header">
                <span className="mp-section-label">Instruments</span>
                {stems.mixing && <span className="mp-marker-count">Mixing…</span>}
                {stems.status === "ready" && mutedStems.length > 0 && (
                  <button className="btn-ghost btn-xs" onClick={() => { setMutedStems([]); schedulePresetSave(); }}>Unmute all</button>
                )}
              </div>
              {stems.status === "unavailable" && (
                <p className="mp-empty-state">Instrument separation is only available in the desktop app.</p>
              )}
              {stems.status === "checking" && (
                <p className="mp-empty-state">Checking for separated instruments…</p>
              )}
              {stems.status === "none" && (stems.runtime === "missing" || stems.runtime === "installing") && (
                <div className="mp-stem-setup" data-testid="stem-setup">
                  <p className="mp-empty-state">
                    Splitting a song into instruments needs a one-time setup. It downloads about 2 GB (Python and the
                    separation tools), takes roughly 5–15 minutes, and is kept on this Mac so you only do it once.
                    Nothing else on your computer is changed.
                  </p>
                  {stems.runtime === "missing" ? (
                    <button className="btn-primary btn-xs" onClick={stems.setup}>Set up instrument separation</button>
                  ) : (
                    <div className="mp-stem-setup__progress" role="status" aria-live="polite">
                      <strong>
                        Step {Math.max(1, stems.setupProgress?.step ?? 1)} of {stems.setupProgress?.steps ?? 4}: {stems.setupProgress?.label ?? "Starting"}
                      </strong>
                      <span className="mp-bar" aria-hidden="true">
                        <span
                          className={`mp-bar__fill ${stems.setupProgress?.percent == null ? "mp-bar__fill--busy" : ""}`}
                          style={{ width: stems.setupProgress?.percent == null ? "35%" : `${stems.setupProgress.percent}%` }}
                        />
                      </span>
                      <span className="mp-empty-state">{stems.setupProgress?.message ?? "Working…"} Please keep Practice Hub open.</span>
                    </div>
                  )}
                </div>
              )}
              {stems.status === "none" && stems.runtime !== "missing" && stems.runtime !== "installing" && (
                <div className="mp-row mp-row--wrap">
                  <button className="btn-ghost btn-xs" onClick={stems.separate}>Separate instruments</button>
                  <span className="mp-empty-state">Splits this file into vocals, drums, bass, guitar, piano and other so you can mute any of them. Takes a few minutes the first time.</span>
                </div>
              )}
              {stems.status === "separating" && (
                <p className="mp-empty-state">Separating instruments… this can take a few minutes.</p>
              )}
              {stems.status === "ready" && stems.stems && (
                <div className="mp-row mp-row--wrap mp-stem-toggles">
                  {STEM_NAMES.filter((n) => stems.stems!.some((s) => s.name === n)).map((n) => (
                    <label key={n} className="mp-stem-toggle">
                      <input type="checkbox" checked={!mutedStems.includes(n)} onChange={() => toggleStem(n)} />
                      {STEM_LABELS[n]}
                    </label>
                  ))}
                </div>
              )}
            </section>}


          </div>

          {/* Right column */}
          <div className="media-player__col">

            {/* Regions */}
            <section className="mp-section mp-section--fill">
              <div className="mp-section-header">
                <span className="mp-section-label">Regions</span>
                {regionState.regions.length > 0 && (
                  <button className="btn-ghost btn-xs" id="editRegionsBtn" onClick={() => setRegionsModalOpen(true)} title="Edit all regions' names, starts and ends">Edit all</button>
                )}
                {regionState.activeRegionId && (
                  <button
                    className="btn-ghost btn-xs"
                    onClick={() => regionState.setActiveRegionId(null)}
                    title="Deselect region"
                  >
                    Deselect
                  </button>
                )}
              </div>
              <div className="mp-row">
                <input
                  type="text"
                  id="regionNameInput"
                  className="mp-region-name-input"
                  placeholder="New region name…"
                  value={regionNameInput}
                  onChange={e => setRegionNameInput(e.target.value)}
                />
                <input
                  type="number"
                  id="regionBpmInput"
                  className="mp-region-bpm-input"
                  placeholder="BPM"
                  min="1"
                  value={regionBpmInput}
                  onChange={e => setRegionBpmInput(e.target.value)}
                  title="The region's own native tempo — shown adjusted for playback speed"
                />
                <button className="btn-ghost btn-xs" id="addRegionBtn" onClick={saveRegion} title="Save current loop as a new region">Save Region</button>
                {regionState.activeRegionId && (
                  <button className="btn-ghost btn-xs" id="updateRegionBtn" onClick={updateActiveRegion} title="Update the applied region with the current loop bounds, name, and speed">Update Region</button>
                )}
              </div>
              {regionState.regions.length > 0 && (
                <ul id="regionList" className="mp-region-list">
                  {regionState.regions.map((region, idx) => {
                    const speedLabel = `${Math.round((region.playbackSpeed ?? 1) * 100)}%`;
                    const incStr = region.increaseEnabled && region.speedIncreasePercent > 0
                      ? ` · +${region.speedIncreasePercent}% every ${region.speedIncreaseInterval} loops`
                      : "";
                    // The region's own bpm as adjusted by its own saved playback speed
                    // — e.g. a 120 BPM riff saved at 80% reads as 96 BPM here.
                    const bpmStr = region.bpm != null
                      ? ` · ${Math.round(region.bpm * (region.playbackSpeed ?? 1))} BPM`
                      : "";
                    const isEditing = editingRegionId === region.id;
                    return (
                      <li
                        key={region.id}
                        data-region-id={region.id}
                        className={`mp-region-item ${region.id === regionState.activeRegionId ? "is-active" : ""}`}
                        onClick={() => { if (!isEditing) applyRegion(region.id); }}
                        style={{ cursor: "pointer" }}
                      >
                        <div className="mp-region-row">
                          <input
                            type="checkbox"
                            className="mp-region-select-checkbox"
                            checked={regionState.selectedIds.includes(region.id)}
                            onClick={e => e.stopPropagation()}
                            onChange={() => regionState.toggleSelected(region.id)}
                            title="Include in sequence"
                          />
                          {isEditing ? (
                            <input
                              className="mp-region-name-input"
                              value={editingRegionName}
                              autoFocus
                              onClick={e => e.stopPropagation()}
                              onChange={e => setEditingRegionName(e.target.value)}
                              onBlur={() => {
                                renameRegion(region.id, editingRegionName.trim() || region.name);
                                setEditingRegionId(null);
                              }}
                              onKeyDown={e => {
                                if (e.key === "Enter") {
                                  renameRegion(region.id, editingRegionName.trim() || region.name);
                                  setEditingRegionId(null);
                                } else if (e.key === "Escape") {
                                  setEditingRegionId(null);
                                }
                              }}
                            />
                          ) : (
                            <div className="mp-region-title">
                              {region.name || `Region ${idx + 1}`}
                            </div>
                          )}
                        </div>
                        <div className="mp-region-meta">
                          {formatTime(region.start)} → {formatTime(region.end)} · {speedLabel}{bpmStr}{incStr}
                          {region.dailyBoostEnabled
                            ? <span data-boost-note={boostNotes[region.id] ? "" : undefined}> · 📈 {boostNotes[region.id] ? `(+1%/day ${boostNotes[region.id]})` : "+1%/day"}</span>
                            : ""}
                          {region.countIn ? " · 🥁 count-in" : ""}
                        </div>
                        <div className="mp-region-actions">
                          <button
                            className={`btn-ghost btn-xs ${region.dailyBoostEnabled ? "is-active" : ""}`}
                            data-region-action="daily-boost"
                            title="1% better every day — nudges this region's saved speed up 1% each day you practice it, until it reaches 100% or the speed that matches the resource's BPM (the target tempo), whichever comes first"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRegionDailyBoost(region.id);
                            }}
                          >
                            📈{region.dailyBoostEnabled ? " On" : ""}
                          </button>
                          <button
                            className={`btn-ghost btn-xs ${region.countIn ? "is-active" : ""}`}
                            data-region-action="count-in"
                            title="Count-in — when this region plays in a sequence at a speed other than 100%, pause for a 4-count metronome, then resume"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRegionCountIn(region.id);
                            }}
                          >
                            🥁{region.countIn ? " On" : ""}
                          </button>
                          <button className="btn-ghost btn-xs" data-region-action="rename" onClick={(e) => {
                            e.stopPropagation();
                            setEditingRegionId(region.id);
                            setEditingRegionName(region.name ?? "");
                          }}>Rename</button>
                          <button className="btn-ghost btn-xs" data-region-action="delete" onClick={(e) => {
                            e.stopPropagation();
                            setRegionPendingDelete(region.id);
                          }}>Remove</button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              {regionState.regions.length === 0 && (
                <p id="regionEmptyState" className="mp-empty-state">
                  Save loop settings to start a region list.
                </p>
              )}
            </section>

            {/* Metronome */}
            {!isVideo && (
              <section className="mp-section">
                <div className="mp-section-header">
                  <span className="mp-section-label">Metronome</span>
                  <span id="metronomeStatus" className="mp-metronome-status">
                    {metronome.enabled
                      ? `On · ${Math.round(metronome.bpm * (metronomeFollowSpeed ? (parseFloat(speedInput) || 1) : 1))} BPM`
                      : "Off"}
                  </span>
                </div>
                <div className="media-player__metronome-controls">
                  <PositiveIntInput
                    id="metronomeBpm"
                    className="media-player__bpm-input"
                    min="40" max="260"
                    clampMin={40} clampMax={260}
                    value={metronome.bpm}
                    onCommit={metronome.setBpm}
                    title="BPM"
                  />
                  <span className="media-player__bpm-label">BPM</span>
                  <select
                    id="metronomeAccent"
                    className="media-player__timesig"
                    value={metronome.beats}
                    onChange={e => metronome.setBeats(parseInt(e.target.value))}
                    title="Accent beats"
                  >
                    <option value={2}>2/4</option>
                    <option value={3}>3/4</option>
                    <option value={4}>4/4</option>
                    <option value={6}>6/8</option>
                    <option value={0}>No accent</option>
                  </select>
                  <div
                    className={`media-player__beat-indicator ${metronome.beatFlash ? "is-flashing" : ""}`}
                    title="Beat"
                  />
                  <button className="btn-ghost btn-xs" onClick={metronome.handleTapTempo} title="Tap tempo">Tap</button>
                  <button
                    className={`btn-ghost ${metronome.enabled ? "is-active" : ""}`}
                    id="metronomeToggle"
                    onClick={metronome.toggle}
                  >
                    {metronome.enabled ? "Stop" : "Start"}
                  </button>
                </div>
                <div className="mp-row mp-row--wrap">
                  <label className="media-player__checkbox-label">
                    <input
                      type="checkbox"
                      id="metronomeFollowSpeed"
                      checked={metronomeFollowSpeed}
                      onChange={e => setMetronomeFollowSpeed(e.target.checked)}
                    />
                    Follow speed
                  </label>
                  <label className="media-player__checkbox-label">
                    <input
                      type="checkbox"
                      id="metronomeCountIn"
                      checked={metronomeCountIn}
                      onChange={e => setMetronomeCountIn(e.target.checked)}
                    />
                    Count-in on loop
                  </label>
                </div>
              </section>
            )}

          </div>
        </div>
      </div>
    </div>
  );
}
