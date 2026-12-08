import { test, expect } from "./base";

const mockUser = {
  id: 1, firebase_uid: "test-uid", email: "test@example.com", display_name: "Test User",
  daily_minutes_goal: 30, timezone: "America/New_York", time_practiced_today: 0,
  total_time_practiced: 0, max_days_no_review: 7, min_days_between_reviews: 1, num_songs_to_learn: 5,
};
const mockDashboard = {
  scale: null, key_signature: null, overdue: [], to_review: { songs: [] }, to_learn: { songs: [] },
  project: { songs: [] }, exercises: [], study_materials: [], chord: null, progression: null, interval: null,
};
const STD = [40, 45, 50, 55, 59, 64];
type P = import("@playwright/test").Page;

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem("ph:refreshToken", "fake-refresh-token");
    // The one-hour jump below must not count as walking away.
    (window as unknown as { __trainerIdleMs: number }).__trainerIdleMs = 10 * 3600_000;
    if (!localStorage.getItem("ph:fretboard:settings")) localStorage.setItem("ph:fretboard:settings", JSON.stringify({ countIn: 0 }));
  });
  await page.route("**/securetoken.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id_token: "fake-id-token", refresh_token: "fake-refresh-token" }) })
  );
  await page.route("**/user/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockUser) }));
  await page.route("**/user/dashboard**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockDashboard) }));
  await page.goto("/");
  await page.locator("button", { hasText: "Theory Training" }).first().click();
});

const tab = (page: P, name: string) => page.locator(".fb-tab", { hasText: name }).click();
const clock = (page: P) => page.getByLabel("Practice duration");
const startPractice = (page: P) => page.getByRole("button", { name: "Start practice" }).click();

test("every tab has a way to start practising and shows the duration as h m s", async ({ page }) => {
  for (const name of ["Scales", "Quiz", "Rhythm", "Tools"]) {
    await tab(page, name);
    await expect(page.getByRole("button", { name: "Start practice" })).toBeVisible();
  }
  await expect(clock(page)).toHaveText("0s");
  await startPractice(page);
  await page.clock.runFor(65_000);
  await expect(clock(page)).toHaveText("1m 5s");
  await page.keyboard.press("Shift");
  await page.clock.fastForward("01:00:00");
  await expect(clock(page)).toHaveText(/^1h 1m \ds$/);
});

test("an item's own Start button starts the duration too", async ({ page }) => {
  await tab(page, "Tools");
  await page.getByRole("tab", { name: "Ear training" }).click();
  await page.locator(".fb-ear-start").click();
  await page.clock.runFor(3_000);
  await expect(clock(page)).toHaveText("3s");
});

test("a time limit moves to the next question and stops when time is up", async ({ page }) => {
  await tab(page, "Quiz");
  await page.getByLabel("Time limit").selectOption("1");
  await page.getByRole("button", { name: /▶ Start/ }).click();
  await page.keyboard.press("1");
  await expect(page.locator(".fb-quiz-feedback")).toBeVisible();
  await page.clock.runFor(3_500);
  await expect(page.locator(".fb-quiz-feedback")).toHaveCount(0);
  await expect(page.locator(".fb-quiz-choice")).toHaveCount(12);
  await page.clock.runFor(57_000);
  await expect(page.locator(".fb-quiz-choice")).toHaveCount(0);
  await expect(page.locator(".fb-toast")).toContainText("Time's up");
});

test("without a time limit the quiz waits for Next", async ({ page }) => {
  await tab(page, "Quiz");
  await page.getByRole("button", { name: /▶ Start/ }).click();
  await page.keyboard.press("1");
  await page.clock.runFor(10_000);
  await expect(page.locator(".fb-quiz-feedback")).toBeVisible();
});

test("the ear tools move on by themselves under a time limit", async ({ page }) => {
  await tab(page, "Tools");
  await page.getByRole("tab", { name: "Ear training" }).click();
  await page.getByLabel("Time limit").selectOption("5");
  await page.locator(".fb-ear-start").click();
  await page.locator(".fb-ear-answer").first().click();
  await expect(page.locator(".fb-interval-feedback")).toBeVisible();
  await page.clock.runFor(15_000);
  await expect(page.locator(".fb-interval-feedback")).toHaveCount(0);
});

test("name the note can be limited to strings and a fret range", async ({ page }) => {
  await tab(page, "Quiz");
  for (const n of [1, 2, 3, 4, 5]) await page.getByRole("button", { name: `Ask on string ${n}`, exact: true }).click();
  await page.getByLabel("From fret").selectOption("5");
  await page.getByLabel("To fret").selectOption("8");
  await page.getByRole("button", { name: /▶ Start/ }).click();
  for (let i = 0; i < 15; i++) {
    const el = page.locator('.fb-note[data-quiz="true"]').first();
    const s = Number(await el.getAttribute("data-string"));
    const f = Number(await el.getAttribute("data-fret"));
    expect(s).toBe(0); // string 6, the low E
    expect(f).toBeGreaterThanOrEqual(5);
    expect(f).toBeLessThanOrEqual(8);
    await page.locator(".fb-quiz-choice").nth((STD[s] + f) % 12).click();
    await page.getByRole("button", { name: /Next question/ }).click();
  }
  // The last string can't be switched off.
  await expect(page.getByRole("button", { name: "Ask on string 6", exact: true })).toBeDisabled();
});

test("find the note only offers the chosen strings and frets", async ({ page }) => {
  await tab(page, "Quiz");
  await page.locator(".fb-quiz-kind", { hasText: "Find the note" }).click();
  await page.getByLabel("From fret").selectOption("5");
  await page.getByLabel("To fret").selectOption("8");
  await page.getByRole("button", { name: "Ask on string 1", exact: true }).click();
  await page.getByRole("button", { name: /▶ Start/ }).click();
  await expect(page.locator('.fb-note[data-pickable="true"]')).toHaveCount(5 * 4);
});
