import { test, expect, type Page } from "./base";

// Theory Training › Tools › Triads: every closed triad shape on each set of three strings, by inversion.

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

test("triadShapes finds root position and both inversions on a string set", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/triads.ts");
    const std = [40, 45, 50, 55, 59, 64];
    const sets = m.stringSets(std);
    const top = sets.find((s: { name: string }) => s.name === "Strings 3-2-1");
    const c = m.triadShapes(std, top.strings, 0, m.TRIAD_TYPES[0].chord);
    const key = (sh: { notes: [number, number][] }) => sh.notes.map(([s, f]: [number, number]) => `${s}:${f}`).join(" ");
    const find = (k: string) => c.find((sh: { notes: [number, number][] }) => key(sh) === k);
    const am = m.triadShapes(std, top.strings, 9, m.TRIAD_TYPES[1].chord);
    return {
      setNames: sets.map((s: { name: string }) => s.name),
      types: m.TRIAD_TYPES.map((t: { name: string }) => t.name),
      open: find("3:0 4:1 5:0"),
      rootPos: find("3:5 4:5 5:3"),
      first: find("3:9 4:8 5:8"),
      ascending: c.every((sh: { lowFret: number }, i: number) => i === 0 || sh.lowFret >= c[i - 1].lowFret),
      amOrders: [...new Set(am.map((sh: { order: string[] }) => sh.order.join(" ")))].sort(),
      bassAm: am.map((sh: { inversion: number; order: string[] }) => [sh.inversion, sh.order[0]]),
    };
  });
  expect(r.setNames).toEqual(["Strings 6-5-4", "Strings 5-4-3", "Strings 4-3-2", "Strings 3-2-1"]);
  expect(r.types).toEqual(["Major", "Minor", "Diminished", "Augmented", "Sus2", "Sus4"]);
  expect(r.open.inversion).toBe(2);
  expect(r.open.inversionName).toBe("2nd inversion");
  expect(r.open.order).toEqual(["5", "R", "3"]);
  expect(r.rootPos.inversionName).toBe("Root position");
  expect(r.rootPos.order).toEqual(["R", "3", "5"]);
  expect(r.first.inversionName).toBe("1st inversion");
  expect(r.first.order).toEqual(["3", "5", "R"]);
  expect(r.ascending).toBe(true);
  expect(r.amOrders).toEqual(["5 R b3", "R b3 5", "b3 5 R"]);
  for (const [inv, bass] of r.bassAm) expect(bass).toBe(["R", "b3", "5"][inv]);
});

// ─── The tool ─────────────────────────────────────────────────────────────────

test("triads: pick a string set and see every inversion up the neck, then play them", async ({ page }) => {
  await openTool(page, "Triads");
  await page.locator('select[aria-label="String set"]').selectOption({ label: "Strings 3-2-1" });
  const shapes = page.locator(".fb-triad-shape");
  expect(await shapes.count()).toBeGreaterThanOrEqual(6);
  await expect(shapes.filter({ hasText: "Root position" }).first()).toBeVisible();
  await expect(shapes.filter({ hasText: "1st inversion" }).first()).toBeVisible();
  await expect(shapes.filter({ hasText: "2nd inversion" }).first()).toBeVisible();
  // The first shape is selected and its three notes are bright on the neck.
  await expect(page.locator(".fb-triad-shape--on")).toHaveCount(1);
  await expect(page.locator('.fb-triads .fb-note[data-in-position="true"]')).toHaveCount(3);

  await shapes.nth(2).click();
  await expect(shapes.nth(2)).toHaveClass(/fb-triad-shape--on/);

  await page.locator('select[aria-label="Triad"]').selectOption({ label: "Minor" });
  await expect(shapes.first()).toContainText("b3");

  const play = page.locator(".fb-triads button", { hasText: /^Play up the neck$/ });
  await play.click();
  await expect(page.locator(".fb-triads button", { hasText: /^Stop$/ })).toBeVisible();
  await page.locator(".fb-triads button", { hasText: /^Stop$/ }).click();
  await expect(play).toBeVisible();
});
