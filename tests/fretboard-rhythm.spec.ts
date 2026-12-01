import { test, expect, type Page } from "./base";

// Theory Training › Rhythm: note values with word mnemonics, tap-back, reading, subdivisions and strumming.

const mockUser = {
  id: 1, firebase_uid: "test-uid", email: "test@example.com", display_name: "Test User",
  daily_minutes_goal: 30, timezone: "America/New_York", time_practiced_today: 0,
  total_time_practiced: 0, max_days_no_review: 7, min_days_between_reviews: 1, num_songs_to_learn: 5,
};

const mockDashboard = {
  scale: null, key_signature: null, overdue: [], to_review: { songs: [] }, to_learn: { songs: [] },
  project: { songs: [] }, exercises: [], study_materials: [], chord: null, progression: null, interval: null,
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem("ph:refreshToken", "fake-refresh-token"); });
  await page.route("**/securetoken.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id_token: "fake-id-token", refresh_token: "fake-refresh-token" }) })
  );
  await page.route("**/user/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockUser) }));
  await page.route("**/user/dashboard**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockDashboard) }));
  await page.goto("/");
  await page.locator("button", { hasText: "Theory Training" }).first().click();
  await expect(page.locator(".fretboard-view")).toBeVisible();
});

async function openRhythm(page: Page, part: string) {
  await page.locator(".fb-tab", { hasText: "Rhythm" }).click();
  await page.locator(".fb-rhythm-tab", { hasText: part }).click();
  await expect(page.locator(".fb-rhythm-tab.active")).toHaveText(part);
}

// ─── Pure functions ───────────────────────────────────────────────────────────

test("every rhythm figure adds up, has a word for each note, and belongs to a level", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/rhythm.ts");
    const by = (id: string) => m.FIGURES.find((f: { id: string }) => f.id === id);
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
    return {
      sums: m.FIGURES.every((f: { durations: number[]; beats: number }) => near(f.durations.reduce((a: number, b: number) => a + Math.abs(b), 0), f.beats)),
      words: m.FIGURES.every((f: { durations: number[]; words: string[]; count: string[] }) => f.words.length === f.durations.length && f.count.length === f.durations.length),
      levels: m.LEVELS.length,
      allInLevels: m.FIGURES.every((f: { id: string }) => m.LEVELS.some((l: { figures: string[] }) => l.figures.includes(f.id))),
      triplet: by("triplet").words,
      sixteenths: by("sixteenths").words,
      eighths: by("eighths").words,
      swing: by("swing").word,
    };
  });
  expect(r.sums).toBe(true);
  expect(r.words).toBe(true);
  expect(r.levels).toBe(7);
  expect(r.allInLevels).toBe(true);
  expect(r.triplet).toEqual(["Co", "co", "nut"]);
  expect(r.sixteenths).toEqual(["Wa", "ter", "mel", "on"]);
  expect(r.eighths).toEqual(["Cof", "fee"]);
  expect(r.swing).toContain("Co");
});

test("makeRhythm fills whole bars from the level's figures, and scoreTaps judges the timing", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/rhythm.ts");
    const l1 = m.LEVELS[0].figures;
    const bars: boolean[] = [];
    let onlyLevel1 = true;
    for (let i = 0; i < 30; i++) {
      const rh = m.makeRhythm(1, 2);
      let t = 0;
      const cut = [0];
      for (const f of rh) { t += f.beats; cut.push(t); if (!l1.includes(f.id)) onlyLevel1 = false; }
      bars.push(Math.abs(t - 8) < 1e-9 && cut.includes(4));
    }
    const expected = [0, 0.5, 1, 1.5];
    return {
      bars: bars.every(Boolean),
      onlyLevel1,
      perfect: m.scoreTaps(expected, expected),
      early: m.scoreTaps(expected, expected.map((t: number) => t - 0.05)),
      late: m.scoreTaps(expected, expected.map((t: number) => t + 0.04)),
      missing: m.scoreTaps(expected, [0, 0.5, 1.5]),
      extra: m.scoreTaps(expected, [0, 0.25, 0.5, 1, 1.5]),
      onsets: m.onsets([m.FIGURES.find((f: { id: string }) => f.id === "eighths"), m.FIGURES.find((f: { id: string }) => f.id === "quarterRest"), m.FIGURES.find((f: { id: string }) => f.id === "triplet")]).map((o: { time: number; rest: boolean }) => [Math.round(o.time * 1000) / 1000, o.rest]),
    };
  });
  expect(r.bars).toBe(true);
  expect(r.onlyLevel1).toBe(true);
  expect(r.perfect.accuracy).toBe(100);
  expect(r.perfect.verdict).toBe("on time");
  expect(r.early.verdict).toBe("rushing");
  expect(Math.round(r.early.meanOffsetMs)).toBe(-50);
  expect(r.late.verdict).toBe("dragging");
  expect(r.missing.missed).toHaveLength(1);
  expect(r.extra.extra).toHaveLength(1);
  expect(r.extra.accuracy).toBeLessThan(100);
  expect(r.onsets).toEqual([[0, false], [0.5, false], [1, true], [2, false], [2.333, false], [2.667, false]]);
});

// ─── The page ─────────────────────────────────────────────────────────────────

test("rhythm: learn each note value with its word, written out and heard", async ({ page }) => {
  await openRhythm(page, "Learn");
  const triplet = page.locator(".fb-rhythm-figure", { hasText: "Eighth-note triplet" });
  await expect(triplet).toContainText("Co-co-nut");
  await expect(triplet).toContainText("1 trip let");
  await expect(triplet.locator("svg.fb-rhythm-notation")).toBeVisible();
  await expect(page.locator(".fb-rhythm-figure", { hasText: "Four sixteenth notes" })).toContainText("Wa-ter-mel-on");
  await triplet.locator("button", { hasText: "Hear it" }).click();
  await expect(triplet.locator("button", { hasText: "Playing…" })).toBeDisabled();
  await expect(triplet.locator("button", { hasText: "Hear it" })).toBeEnabled({ timeout: 8000 });
});

test("rhythm: tap it back, then see how close each tap was", async ({ page }) => {
  await openRhythm(page, "Tap it back");
  await page.locator('input[aria-label="Tempo (bpm)"]').fill("180");
  await page.locator(".fb-tap button", { hasText: /^New rhythm$/ }).click();
  await expect(page.locator(".fb-tap-phase")).toContainText("Listen");
  await expect(page.locator(".fb-tap svg.fb-rhythm-notation")).toBeVisible();
  await expect(page.locator(".fb-tap-phase")).toContainText("Your turn", { timeout: 8000 });
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
  }
  await expect(page.locator(".fb-tap-result")).toContainText("%", { timeout: 10000 });
  await expect(page.locator(".fb-tap-result")).toContainText(/on time|rushing|dragging|missed/);
  await expect(page.locator(".fb-tap-timeline")).toBeVisible();
});

test("rhythm: read it — hear a rhythm and pick the one written out", async ({ page }) => {
  await openRhythm(page, "Read it");
  await page.locator(".fb-read button", { hasText: /^Start$/ }).click();
  const options = page.locator(".fb-read-option");
  await expect(options).toHaveCount(4);
  await options.first().click();
  await expect(page.locator(".fb-read-feedback")).toContainText(/Right|Not quite/);
  await expect(page.locator(".fb-read-option--right")).toHaveCount(1);
  await expect(page.locator(".fb-read-score")).toContainText("of 1");
});

test("rhythm: subdivisions step through quarter, eighths, triplets and sixteenths with their words", async ({ page }) => {
  await openRhythm(page, "Subdivisions");
  await expect(page.locator(".fb-subdiv-plan li")).not.toHaveCount(0);
  await page.locator(".fb-subdiv button", { hasText: /^Start$/ }).click();
  await expect(page.locator(".fb-subdiv-now")).toContainText("Tea", { timeout: 5000 });
  await expect(page.locator(".fb-subdiv button", { hasText: /^Stop$/ })).toBeVisible();
  await page.locator(".fb-subdiv button", { hasText: /^Stop$/ }).click();
});

test("rhythm: strumming patterns show down and up strokes with the count, and play", async ({ page }) => {
  await openRhythm(page, "Strumming");
  const p = page.locator(".fb-strum-pattern", { hasText: "Old faithful" });
  await p.click();
  await expect(p).toHaveAttribute("aria-pressed", "true");
  const slots = page.locator(".fb-strum-slot");
  await expect(slots).toHaveCount(8);
  await expect(page.locator(".fb-strum-slot--down")).toHaveCount(3);
  await expect(page.locator(".fb-strum-slot--up")).toHaveCount(3);
  await expect(page.locator(".fb-strum-count")).toContainText("1 & 2 & 3 & 4 &");
  await page.locator(".fb-strumming button", { hasText: /^Play$/ }).click();
  await expect(page.locator(".fb-strum-slot--now")).toHaveCount(1, { timeout: 5000 });
  await page.locator(".fb-strumming button", { hasText: /^Stop$/ }).click();
});

test("rhythm: tap-back results are saved per level", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/rhythm.ts");
    localStorage.removeItem("ph:fretboard:rhythm-progress");
    let p = m.loadRhythmProgress().progress;
    p = m.recordTapScore(p, 2, 80);
    p = m.recordTapScore(p, 2, 60);
    const again = m.loadRhythmProgress().progress;
    return { best: again[2]?.best, tries: again[2]?.tries, none: again[1] ?? null };
  });
  expect(r).toEqual({ best: 80, tries: 2, none: null });
});
