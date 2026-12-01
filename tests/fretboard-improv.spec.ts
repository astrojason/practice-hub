import { test, expect, type Page } from "./base";

// Theory Training › Practice: improvising over a progression — target notes, call and response, limits.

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

const chips = (page: Page) => page.locator(".fb-step-chip");

const PLAN = async (page: Page, routine: string, extra: Record<string, unknown> = {}) =>
  page.evaluate(async ([routine, extra]) => {
    const p = await import("/src/lib/fretboard/practice.ts");
    const t = await import("/src/lib/fretboard/theory.ts");
    const std = [40, 45, 50, 55, 59, 64];
    const major = t.SCALES.find((s: { name: string }) => s.name === "Major (Ionian)");
    const ci = (sym: string) => t.chordIndex(sym);
    const prog = [
      { root: 0, chord: ci(""), beats: 4, name: "C", voicing: null },
      { root: 5, chord: ci(""), beats: 4, name: "F", voicing: null },
      { root: 7, chord: ci("7"), beats: 4, name: "G7", voicing: null },
    ];
    const plan = p.buildPlan({ ...p.DEFAULT_PRACTICE, routine, ...extra }, 2, std, true, 0, major, 0, prog);
    const pc = (n: [number, number]) => (std[n[0]] + n[1]) % 12;
    return {
      message: plan.message,
      titles: plan.steps.map((s: { title: string }) => s.title),
      targets: plan.steps.map((s: { targets?: [number, number][] }) => [...new Set((s.targets ?? []).map(pc))].sort((a, b) => a - b)),
      next: plan.steps.map((s: { nextTargets?: [number, number][] }) => [...new Set((s.nextTargets ?? []).map(pc))].sort((a, b) => a - b)),
      notes: plan.steps.map((s: { notes: [number, number][] }) => s.notes.length),
      notesInShow: plan.steps.every((s: { notes: [number, number][]; show: [number, number][] }) => s.notes.every((n) => s.show.some((m) => m[0] === n[0] && m[1] === n[1]))),
      shows: plan.steps.map((s: { show: [number, number][] }) => s.show.map((n) => `${n[0]}:${n[1]}`).sort().join(" ")),
    };
  }, [routine, extra] as [string, Record<string, unknown>]);

test("target notes: each chord's 3rd is the target, and the next chord's is shown ahead", async ({ page }) => {
  const r = await PLAN(page, "targets", { improvTarget: "3" });
  expect(r.message).toBeNull();
  expect(r.titles).toHaveLength(3);
  expect(r.titles[0]).toContain("land on the 3rd");
  expect(r.titles[0]).toContain("E");
  expect(r.targets).toEqual([[4], [9], [11]]); // E, A, B
  expect(r.next).toEqual([[9], [11], [4]]);
  expect(r.notes).toEqual([0, 0, 0]); // you play; the app only backs you
  const guide = await PLAN(page, "targets", { improvTarget: "guide" });
  expect(guide.targets[2]).toEqual([5, 11]); // G7: B and F
});

test("call and response: the app plays a phrase, then leaves a gap the same length for your answer", async ({ page }) => {
  const r = await PLAN(page, "callresponse");
  expect(r.titles).toHaveLength(6);
  expect(r.titles[0]).toMatch(/^Call/);
  expect(r.titles[1]).toMatch(/^Your answer/);
  expect(r.notes[0]).toBeGreaterThanOrEqual(3);
  expect(r.notes[1]).toBe(0);
  expect(r.notesInShow).toBe(true);
  const again = await PLAN(page, "callresponse", { improvSeed: 7 });
  expect(again.titles).toHaveLength(6);
});

test("limits: three notes only, the same three over every chord", async ({ page }) => {
  const r = await PLAN(page, "limits", { improvLimit: "three" });
  expect(r.titles[0]).toContain("3 notes");
  expect(new Set(r.shows).size).toBe(1);
  expect(r.shows[0].split(" ")).toHaveLength(3);
  const one = await PLAN(page, "limits", { improvLimit: "onestring" });
  expect(new Set(one.shows[0].split(" ").map((k: string) => k.split(":")[0])).size).toBe(1);
  const note = await PLAN(page, "limits", { improvLimit: "onenote" });
  expect(note.shows[0].split(" ")).toHaveLength(1);
});

test("improvise on the Practice page: target the 3rds and see them ringed on the neck", async ({ page }) => {
  await page.locator(".fb-tab", { hasText: "Practice" }).click();
  await page.locator('select[aria-label="Routine"]').selectOption({ label: "Improvise: target notes" });
  await page.locator('select[aria-label="Target"]').selectOption({ label: "The 3rd" });
  await expect(chips(page).first()).toContainText("land on the 3rd");
  await chips(page).first().click();
  await expect(page.locator(".fb-note--chordtone").first()).toBeVisible();
  await expect(page.locator(".fb-note--next").first()).toBeVisible();
  await page.locator('select[aria-label="Routine"]').selectOption({ label: "Improvise: call and response" });
  await expect(chips(page).nth(1)).toContainText("Your answer");
  await expect(page.locator(".fb-practice button", { hasText: "New phrases" })).toBeVisible();
  await page.locator('select[aria-label="Routine"]').selectOption({ label: "Improvise with limits" });
  await expect(page.locator('select[aria-label="Limit"]')).toBeVisible();
});
