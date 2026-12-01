import { test, expect } from "./base";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// A video resource set to autoplay its saved sequence, whose regions run back
// to back and where the second plays below 100% with count-in on — the shape
// of a real play-along workout (Main → slower tempo steps).
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = "/path/to/practice.mp4";

const mockUser = {
  id: 1, firebase_uid: "test-uid", email: "test@example.com", display_name: "Test User",
  daily_minutes_goal: 30, timezone: "America/New_York", time_practiced_today: 0,
  total_time_practiced: 0, max_days_no_review: 7, min_days_between_reviews: 1, num_songs_to_learn: 5,
};

const mockDashboard = (autoplay: string) => ({
  scale: null, key_signature: null, overdue: [], to_review: { songs: [] }, to_learn: { songs: [] },
  project: { songs: [] },
  exercises: [{
    id: 1, name: "Test Exercise", order: 1, session_type: "exercise", parent_exercise_id: null,
    created_timestamp: 0, updated_timestamp: 0, child_exercises: [],
    resources: [{ name: "Practice Video", url: FILE, type: "local_file", autoplay }],
    meta: { user_exercise: null, sessions: [] },
  }],
  study_materials: [], chord: null, progression: null, interval: null,
});

const preset = {
  filePath: FILE, mediaType: "video", playbackSpeed: 1, loopStart: "", loopEnd: "",
  loopIncreaseBy: "5", loopIncreaseAt: "3", loopIncreaseEnabled: false, loopPlaybackEnabled: false,
  loopBreakEnabled: false, loopBreakAfter: "8", loopBreakDuration: "3", metronomeBpm: 120,
  pitchSemitones: 0, pitchCents: 0,
  regions: [
    { id: "r-main", name: "Main", start: 0, end: 2, playbackSpeed: 1, speedIncreasePercent: 5, speedIncreaseInterval: 3, increaseEnabled: false },
    { id: "r-slow", name: "Slow", start: 2, end: 4, playbackSpeed: 0.9, speedIncreasePercent: 5, speedIncreaseInterval: 3, increaseEnabled: false, countIn: true },
  ],
  markers: [],
  sequenceRegionIds: ["r-main", "r-slow"],
  sequenceLoop: false, loopMaxTimes: null, sequenceLoopMaxTimes: null, loopMaxMinutes: null,
  sequenceLoopMaxMinutes: null, loopMaxUseParent: false, sequenceLoopMaxUseParent: false, mutedStems: [],
  updatedAt: 1,
};

test.use({ viewport: { width: 1280, height: 1600 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(([p]) => {
    localStorage.setItem("ph:refreshToken", "fake-refresh-token");
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("practicePlayerPresets", JSON.stringify({ [p.filePath]: p }));
      sessionStorage.setItem("seeded", "1");
    }
  }, [preset]);
  await page.route("**/securetoken.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id_token: "fake-id-token", refresh_token: "fake-refresh-token" }) })
  );
  await page.route("**/user/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockUser) }));
  await page.route("**/user/dashboard**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockDashboard("sequence")) }));
  const videoBuf = fs.readFileSync(path.join(__dirname, "fixtures", "test-video.mp4"));
  await page.route("**/127.0.0.1:17865/**", (route) => {
    const range = route.request().headers()["range"];
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      const start = m ? parseInt(m[1], 10) : 0;
      const end = m && m[2] ? parseInt(m[2], 10) : videoBuf.length - 1;
      return route.fulfill({
        status: 206,
        headers: { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${videoBuf.length}` },
        body: videoBuf.subarray(start, end + 1),
      });
    }
    return route.fulfill({ status: 200, headers: { "Content-Type": "video/mp4", "Accept-Ranges": "bytes" }, body: videoBuf });
  });
  await page.goto("/");
});

async function openVideo(page: import("@playwright/test").Page) {
  await expect(page.locator("h1", { hasText: "Practice Hub" })).toBeVisible();
  await page.locator(".item-group", { hasText: "Exercises" }).locator(".item-group-header").click();
  await page.locator(".item-card").first().locator('button[title="Log session"]').click();
  await page.locator(".modal-resource-link--local", { hasText: "Practice Video" }).click();
  await expect(page.locator("video")).toBeVisible();
}

test("a video set to autoplay its sequence starts the sequence on open", async ({ page }) => {
  await openVideo(page);
  await expect(page.locator("#playSequenceBtn")).toContainText("Stop Sequence", { timeout: 10000 });
  await expect(page.locator("#sequenceStatus")).toContainText("1/2");
  await expect(page.locator("video")).toHaveJSProperty("paused", false);
  await expect(page.locator(".error-modal")).toHaveCount(0);
});

test("a video sequence counts in before a count-in region below 100%, then resumes", async ({ page }) => {
  await openVideo(page);
  await expect(page.locator("#sequenceStatus")).toContainText("1/2", { timeout: 10000 });
  await expect(page.locator("#sequenceStatus")).toContainText("2/2", { timeout: 8000 });
  await expect(page.locator("#countInIndicator")).toBeVisible();
  await expect(page.locator("video")).toHaveJSProperty("paused", true);
  await expect(page.locator("#countInIndicator")).toHaveCount(0, { timeout: 10000 });
  await expect(page.locator("video")).toHaveJSProperty("paused", false);
  await expect(page.locator(".error-modal")).toHaveCount(0);
});
