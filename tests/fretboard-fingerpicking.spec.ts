import { test, expect, type Page } from "./base";

// Theory Training › Tools › Fingerpicking: common patterns played over a progression.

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

async function openTool(page: Page, name: string) {
  await page.locator(".fb-tab", { hasText: "Tools" }).click();
  // Switching page asks to save the session only if one was started; none was here.
  await page.locator(".fb-tool-tab", { hasText: name }).click();
  await expect(page.locator(".fb-tool-tab.active")).toHaveText(name);
}

// ─── Pure functions ───────────────────────────────────────────────────────────

test("fingerpicking patterns map thumb and fingers onto a chord's strings", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/fingerpicking.ts");
    const std = [40, 45, 50, 55, 59, 64];
    const c = { frets: [null, 3, 2, 0, 1, 0], bassString: 1, score: 0 }; // x32010
    const g = { frets: [3, 2, 0, 0, 0, 3], bassString: 0, score: 0 }; // 320003
    const travis = m.PICK_PATTERNS.find((p: { id: string }) => p.id === "travis");
    const pima = m.PICK_PATTERNS.find((p: { id: string }) => p.id === "pima");
    const notes = m.patternNotes(travis, c, std);
    const at = (slot: number) => notes.filter((n: { slot: number }) => n.slot === slot).map((n: { finger: string; string: number; fret: number }) => `${n.finger}:${n.string}:${n.fret}`).sort();
    return {
      ids: m.PICK_PATTERNS.map((p: { id: string }) => p.id),
      cFingers: m.fingerStrings(c, std),
      gFingers: m.fingerStrings(g, std),
      slot0: at(0), slot1: at(1), slot2: at(2), slot3: at(3),
      pimaText: m.patternText(pima),
      travisText: m.patternText(travis),
      travisSongs: travis.songs,
      everyBar: m.PICK_PATTERNS.every((p: { steps: unknown[]; slots: number }) => p.steps.length === p.slots),
    };
  });
  expect(r.ids).toEqual(expect.arrayContaining(["pima", "pimami", "pimi", "pami", "pinch", "travis", "waltz"]));
  expect(r.everyBar).toBe(true);
  // C: thumb on the A string root, alternate bass on the D string, fingers on G, B and e.
  expect(r.cFingers).toEqual({ p: 1, p2: 2, i: 3, m: 4, a: 5 });
  // G: thumb on the low E, alternate bass on the D string.
  expect(r.gFingers).toEqual({ p: 0, p2: 2, i: 3, m: 4, a: 5 });
  expect(r.slot0).toEqual(["m:4:1", "p:1:3"]); // the pinch
  expect(r.slot1).toEqual([]);
  expect(r.slot2).toEqual(["p2:2:2"]);
  expect(r.slot3).toEqual(["i:3:0"]);
  expect(r.pimaText).toBe("p i m a p i m a");
  expect(r.travisText).toBe("p+m – p i p m p i");
  expect(r.travisSongs.join(" ")).toContain("Dust in the Wind");
});

// ─── The tool ─────────────────────────────────────────────────────────────────

test("fingerpicking: choose a pattern, read it as tab, and play it over a progression", async ({ page }) => {
  await openTool(page, "Fingerpicking");
  await page.locator(".fb-pick-pattern", { hasText: "Travis picking" }).click();
  await expect(page.locator(".fb-pick-pattern", { hasText: "Travis picking" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fb-pick-about")).toContainText("Dust in the Wind");
  await expect(page.locator(".fb-pick-about")).toContainText("p+m – p i p m p i");
  const grid = page.locator(".fb-pick-grid");
  await expect(grid.locator(".fb-pick-row")).toHaveCount(6);
  await expect(grid.locator(".fb-pick-cell--on")).not.toHaveCount(0);

  await page.locator(".fb-fingerpick button", { hasText: /^Play$/ }).click();
  await expect(page.locator(".fb-fingerpick button", { hasText: /^Stop$/ })).toBeVisible();
  await expect(page.locator(".fb-pick-col--now")).not.toHaveCount(0, { timeout: 5000 });
  await page.locator(".fb-fingerpick button", { hasText: /^Stop$/ }).click();
  await expect(page.locator(".fb-fingerpick button", { hasText: /^Play$/ })).toBeVisible();
});
