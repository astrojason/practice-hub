import { test, expect, type Page } from "./base";

// Theory Training's Tools tab: the interval trainer, with a well-known song for each interval.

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

test("every interval has a name, a sound and a well-known song going up", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/intervalTrainer.ts");
    const by = (s: number) => m.INTERVAL_INFO.find((i: { semis: number }) => i.semis === s);
    return {
      semis: m.INTERVAL_INFO.map((i: { semis: number }) => i.semis),
      allUp: m.INTERVAL_INFO.every((i: { up: { song: string } | null; sound: string }) => !!i.up?.song && !!i.sound),
      p5: by(7).up.song,
      p5Down: by(7).down.song,
      m3Down: by(3).down.song,
      tt: by(6).up.song,
      octave: by(12).up.song,
    };
  });
  expect(r.semis).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  expect(r.allUp).toBe(true);
  expect(r.p5).toContain("Star Wars");
  expect(r.p5Down).toContain("Flintstones");
  expect(r.m3Down).toContain("Hey Jude");
  expect(r.tt).toContain("The Simpsons");
  expect(r.octave).toContain("Over the Rainbow");
});

test("intervalShapes finds every place an interval can be played under one hand", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/intervalTrainer.ts");
    const std = [40, 45, 50, 55, 59, 64];
    const p5 = m.intervalShapes(std, 9, 7); // a 5th from A
    const key = (n: { string: number; fret: number }) => `${n.string}:${n.fret}`;
    return {
      pairs: p5.map((p: { root: { string: number; fret: number }; other: { string: number; fret: number } }) => `${key(p.root)}>${key(p.other)}`),
      allRight: p5.every((p: { root: { midi: number; fret: number }; other: { midi: number; fret: number } }) =>
        p.other.midi - p.root.midi === 7 && Math.abs(p.other.fret - p.root.fret) <= 4 && p.root.midi % 12 === 9),
      shapes: [...new Set(p5.map((p: { shape: string }) => p.shape))],
      demo: m.demoShape(p5) && `${key(m.demoShape(p5).root)}>${key(m.demoShape(p5).other)}`,
    };
  });
  // The power-chord shape from the low E string's 5th fret, and from the open A string.
  expect(r.pairs).toContain("0:5>1:7");
  expect(r.pairs).toContain("1:0>2:2");
  // Across the G and B strings the shape shifts up a fret.
  expect(r.pairs).toContain("3:2>4:5");
  expect(r.allRight).toBe(true);
  expect(r.shapes).toContain("next string, 2 frets higher");
  expect(r.demo).toBe("0:5>1:7");
});

test("makeIntervalQuestion plays the interval in the asked direction and doesn't repeat itself", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/intervalTrainer.ts");
    const up = m.makeIntervalQuestion([7], "up");
    const down = m.makeIntervalQuestion([7], "down");
    const both = m.makeIntervalQuestion([4], "together");
    let prev = m.makeIntervalQuestion([3, 4, 5], "mixed");
    let repeats = 0;
    const dirs = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const q = m.makeIntervalQuestion([3, 4, 5], "mixed", Math.random, prev);
      if (q.semis === prev.semis) repeats++;
      dirs.add(q.direction);
      prev = q;
    }
    return {
      up: up.second - up.first, upDir: up.direction,
      down: down.first - down.second, downDir: down.direction,
      both: both.second - both.first, bothNotes: m.intervalNotes(both).map((n: { at: number }) => n.at),
      repeats, dirs: [...dirs].sort(),
      p5Down: m.exampleFor(7, "down")?.song, together: m.exampleFor(7, "together")?.song,
    };
  });
  expect([r.up, r.upDir]).toEqual([7, "up"]);
  expect([r.down, r.downDir]).toEqual([7, "down"]);
  expect(r.both).toBe(4);
  expect(r.bothNotes).toEqual([0, 0]);
  expect(r.repeats).toBe(0);
  expect(r.dirs).toEqual(["down", "together", "up"]);
  expect(r.p5Down).toContain("Flintstones");
  // Played together there's no tune; the upward song is the reminder.
  expect(r.together).toContain("Star Wars");
});

// ─── The tool ─────────────────────────────────────────────────────────────────

test("interval trainer: picking an interval plays its notes one at a time, shows where it's played, then plays it together", async ({ page }) => {
  await openTool(page, "Interval trainer");
  const steps = page.locator(".fb-interval-step");
  await expect(steps).toHaveText([/one at a time/i, /where to play it/i, /together/i]);
  const marks = page.locator(".fb-interval-neck .fb-note");

  await page.locator(".fb-interval-pick", { hasText: "Perfect 5th" }).click();
  await expect(page.locator(".fb-interval-pick", { hasText: "Perfect 5th" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fb-interval-song")).toContainText("Star Wars");
  await expect(page.locator(".fb-interval-song")).toContainText("Flintstones");

  // 1: just the two notes, from A on the low E string.
  await expect(steps.nth(0)).toHaveClass(/fb-interval-step--now/);
  await expect(page.locator(".fb-interval-trainer button", { hasText: "Training…" })).toBeDisabled();
  await expect(marks).toHaveCount(2);

  // 2: every place a 5th from A sits under one hand.
  const where = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/intervalTrainer.ts");
    const spots = new Set<string>();
    for (const p of m.intervalShapes([40, 45, 50, 55, 59, 64], 9, 7)) { spots.add(`${p.root.string}:${p.root.fret}`); spots.add(`${p.other.string}:${p.other.fret}`); }
    return spots.size;
  });
  await expect(steps.nth(1)).toHaveClass(/fb-interval-step--now/, { timeout: 5000 });
  await expect(marks).toHaveCount(where);
  await expect(page.locator(".fb-interval-shape").first()).toBeVisible();

  // 3: both notes at once, then it's done and the shapes stay up to explore.
  await expect(steps.nth(2)).toHaveClass(/fb-interval-step--now/, { timeout: 6000 });
  await expect(page.locator(".fb-interval-done")).toContainText("Perfect 5th", { timeout: 6000 });
  await expect(page.locator(".fb-interval-trainer button", { hasText: "Play it again" })).toBeEnabled();
  await expect(marks).toHaveCount(where);

  // A shape narrows the neck to just that shape.
  await page.locator(".fb-interval-shape", { hasText: "next string, 2 frets higher" }).click();
  await expect(page.locator(".fb-interval-shape", { hasText: "next string, 2 frets higher" })).toHaveAttribute("aria-pressed", "true");
  expect(await marks.count()).toBeLessThan(where);
});

test("interval trainer: the table lists a song for every interval, and Train runs that interval", async ({ page }) => {
  await openTool(page, "Interval trainer");
  const rows = page.locator(".fb-interval-ref__row");
  await expect(rows).toHaveCount(12);
  const m3 = rows.filter({ hasText: "Minor 3rd" });
  await expect(m3).toContainText("Smoke on the Water");
  await expect(m3).toContainText("Hey Jude");
  await m3.locator("button", { hasText: "Train" }).click();
  await expect(m3).toHaveClass(/fb-interval-ref__row--on/);
  await expect(page.locator(".fb-interval-pick", { hasText: "Minor 3rd" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fb-interval-step").nth(0)).toHaveClass(/fb-interval-step--now/);
});

async function openQuiz(page: Page) {
  await openTool(page, "Interval trainer");
  await page.locator(".fb-interval-mode", { hasText: "Quiz" }).click();
  await expect(page.locator(".fb-interval-mode", { hasText: "Quiz" })).toHaveAttribute("aria-pressed", "true");
}

test("interval quiz: hear an interval, answer, and get the song that goes with it", async ({ page }) => {
  // Make the "random" picks predictable: always the first choice.
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.reload();
  await page.locator("button", { hasText: "Theory Training" }).first().click();
  await openQuiz(page);

  const quiz = page.locator(".fb-interval-quiz");
  await expect(page.locator(".fb-interval-answer")).toHaveCount(0);
  await quiz.locator("button", { hasText: /^Start$/ }).click();
  await expect(page.locator(".fb-interval-answer")).toHaveCount(12);
  await page.locator(".fb-interval-answer", { hasText: "Minor 2nd" }).click();
  const feedback = page.locator(".fb-interval-feedback");
  await expect(feedback).toHaveClass(/fb-interval-feedback--right/);
  await expect(feedback).toContainText("Minor 2nd up");
  await expect(feedback).toContainText("Jaws");
  await expect(page.locator(".fb-interval-score")).toContainText("1 of 1 right");
  // One answer per question.
  await expect(page.locator(".fb-interval-answer").first()).toBeDisabled();

  // The next question is never the same interval twice in a row: here the Major 2nd.
  await quiz.locator("button", { hasText: /^Next interval$/ }).click();
  await expect(feedback).toHaveCount(0);
  await page.locator(".fb-interval-answer", { hasText: "Minor 3rd" }).click();
  await expect(feedback).toHaveClass(/fb-interval-feedback--wrong/);
  await expect(feedback).toContainText("Major 2nd up");
  await expect(feedback).toContainText("Happy Birthday");
  await expect(feedback).toContainText("Smoke on the Water");
  await expect(feedback.locator("button", { hasText: "Hear yours" })).toBeVisible();
  await expect(page.locator(".fb-interval-score")).toContainText("1 of 2 right");
  // From the answer, Learn trains the interval it really was.
  await feedback.locator("button", { hasText: "Learn the Major 2nd" }).click();
  await expect(page.locator(".fb-interval-mode", { hasText: "Learn" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fb-interval-pick", { hasText: "Major 2nd" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".fb-interval-step").nth(0)).toHaveClass(/fb-interval-step--now/);
});

test("interval quiz: choose which intervals to be asked", async ({ page }) => {
  await openQuiz(page);
  const quiz = page.locator(".fb-interval-quiz");
  const picks = quiz.locator(".fb-interval-quiz-pick");
  await expect(picks).toHaveCount(12);
  await quiz.locator("button", { hasText: "Starter set" }).click();
  await expect(quiz.locator('.fb-interval-quiz-pick[aria-pressed="true"]')).toHaveCount(5);
  await quiz.locator("button", { hasText: /^Start$/ }).click();
  await expect(page.locator(".fb-interval-answer")).toHaveCount(5);
  // Down to one interval there's nothing to tell apart.
  for (const name of ["Major 2nd", "Major 3rd", "Perfect 4th", "Perfect 5th"]) await picks.filter({ hasText: name }).click();
  await expect(quiz.locator('.fb-interval-quiz-pick[aria-pressed="true"]')).toHaveCount(1);
  await expect(quiz.locator("button", { hasText: /^(Start|Next interval)$/ })).toBeDisabled();
  await expect(quiz).toContainText("Pick at least two intervals");
});
