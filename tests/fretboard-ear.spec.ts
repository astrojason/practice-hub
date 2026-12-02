import { test, expect, type Page } from "./base";

// Theory Training's Tools tab: ear training for scales and modes, chord progressions and melodies.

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
  // Questions are random; with no randomness the first choice is always picked, so tests know the answer.
  await page.addInitScript(() => {
    localStorage.setItem("ph:refreshToken", "fake-refresh-token");
    Math.random = () => 0;
  });
  await page.route("**/securetoken.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id_token: "fake-id-token", refresh_token: "fake-refresh-token" }) })
  );
  await page.route("**/user/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockUser) }));
  await page.route("**/user/dashboard**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mockDashboard) }));
  await page.goto("/");
  await page.locator("button", { hasText: "Theory Training" }).first().click();
  await expect(page.locator(".fretboard-view")).toBeVisible();
});

async function openEar(page: Page, mode: string) {
  await page.locator(".fb-tab", { hasText: "Tools" }).click();
  await page.locator(".fb-tool-tab", { hasText: "Ear training" }).click();
  await expect(page.locator(".fb-tool-tab.active")).toHaveText("Ear training");
  await page.locator(".fb-ear-mode", { hasText: mode }).click();
}

// ─── Pure functions ───────────────────────────────────────────────────────────

test("a scale question plays the scale up to its octave from a root, never the same scale twice in a row", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    const q = { scale: "Major (Ionian)", rootMidi: 60 };
    const dorian = { scale: "Dorian", rootMidi: 50 };
    const next = m.makeScaleQuestion(["Major (Ionian)", "Dorian"], () => 0, q);
    return {
      major: m.scaleNotes(q).map((n: { midi: number }) => n.midi),
      dorian: m.scaleNotes(dorian).map((n: { midi: number }) => n.midi),
      inOrder: m.scaleNotes(q).every((n: { at: number }, i: number, a: { at: number }[]) => i === 0 || n.at > a[i - 1].at),
      next: next.scale,
      inRange: m.makeScaleQuestion(m.SCALE_POOL, () => 0.999, undefined).rootMidi,
    };
  });
  expect(r.major).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  expect(r.dorian).toEqual([50, 52, 53, 55, 57, 59, 60, 62]);
  expect(r.inOrder).toBe(true);
  expect(r.next).toBe("Dorian");
  expect(r.inRange).toBeLessThan(60);
});

test("every scale in the quiz pool exists and has a way to tell it apart", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    const t = await import("/src/lib/fretboard/theory.ts");
    return {
      known: m.SCALE_POOL.every((n: string) => t.SCALES.some((s: { name: string }) => s.name === n)),
      clues: m.SCALE_POOL.every((n: string) => (m.SCALE_CLUES[n] ?? "").length > 10),
      starter: m.SCALE_STARTER.every((n: string) => m.SCALE_POOL.includes(n)),
    };
  });
  expect(r).toEqual({ known: true, clues: true, starter: true });
});

test("a progression question plays each chord of the progression in the key, bass note first", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    const q = { name: "I – IV – V – I", keyPc: 0 };
    const chords = m.progressionChordMidis(q);
    return {
      chords,
      names: m.progressionChordNames(q),
      starts: m.progressionNotes(q).filter((n: { at: number }, i: number, a: { at: number }[]) => i === 0 || n.at - a[i - 1].at > 0.5).map((n: { at: number }) => n.at),
      pool: m.PROGRESSION_POOL.every((n: string) => !!m.PROGRESSION_STARTER.concat(m.PROGRESSION_POOL).includes(n)),
    };
  });
  // C major, F major, G major, C major: bass an octave under the root, then the chord.
  expect(r.chords[0]).toEqual([36, 48, 52, 55]);
  expect(r.chords[1]).toEqual([41, 53, 57, 60]);
  expect(r.chords[2]).toEqual([43, 55, 59, 62]);
  expect(r.names).toEqual(["C", "F", "G", "C"]);
  expect(r.starts.length).toBe(4);
  expect(r.starts[1] - r.starts[0]).toBeGreaterThan(0.5);
  expect(r.pool).toBe(true);
});

test("a progression in another key moves every chord, and minor progressions use minor chords", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    return {
      g: m.progressionChordNames({ name: "I – V – vi – IV (pop)", keyPc: 7 }),
      minor: m.progressionChordNames({ name: "Minor i – iv – v", keyPc: 9 }),
    };
  });
  expect(r.g).toEqual(["G", "D", "Em", "C"]);
  expect(r.minor).toEqual(["Am", "Dm", "Em", "Am"]);
});

test("a melody starts on the key note, moves by step or skip inside the scale and checks your answer note by note", async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    const t = await import("/src/lib/fretboard/theory.ts");
    const q = m.makeMelodyQuestion("Major (Ionian)", 6, () => 0.7);
    const semis = t.findScale("Major (Ionian)").tones.map((x: { semis: number }) => x.semis);
    const inScale = q.midis.every((x: number) => semis.includes((((x - q.rootMidi) % 12) + 12) % 12));
    const steps = q.midis.slice(1).map((x: number, i: number) => x - q.midis[i]);
    const notes = m.melodyNotes(q);
    return {
      length: q.midis.length, first: q.midis[0] === q.rootMidi, inScale,
      noRepeat: steps.every((s: number) => s !== 0), nearby: steps.every((s: number) => Math.abs(s) <= 4),
      playsKeyNoteThenMelody: notes.length === q.midis.length + 1 && notes[0].midi === q.rootMidi && notes[1].at > 0.8,
      allRight: m.checkMelody(q, q.midis),
      oneWrong: m.checkMelody(q, q.midis.map((x: number, i: number) => (i === 2 ? x + 1 : x))),
      pitchNotOctave: m.checkMelody(q, q.midis.map((x: number) => x + 12)).correct,
    };
  });
  expect(r.length).toBe(6);
  expect(r.first).toBe(true);
  expect(r.inScale).toBe(true);
  expect(r.noRepeat).toBe(true);
  expect(r.nearby).toBe(true);
  expect(r.playsKeyNoteThenMelody).toBe(true);
  expect(r.allRight.correct).toBe(6);
  expect(r.oneWrong.correct).toBe(5);
  expect(r.oneWrong.right[2]).toBe(false);
  // The right note an octave away is the wrong note on the neck.
  expect(r.pitchNotOctave).toBe(0);
});

// ─── The tool ─────────────────────────────────────────────────────────────────

test("Ear training is a tool with scales and modes, progressions and melody", async ({ page }) => {
  await openEar(page, "Scales & modes");
  await expect(page.locator(".fb-ear-mode")).toHaveText(["Scales & modes", "Progressions", "Melody"]);
});

test("scales and modes: hear one, pick its name, see how to tell it apart", async ({ page }) => {
  await openEar(page, "Scales & modes");
  await page.locator(".fb-ear-start").click();
  await expect(page.locator(".fb-ear-question")).toContainText("Which scale or mode");
  // With no randomness the first scale in the pool is asked: Major.
  await page.locator(".fb-ear-answer", { hasText: "Dorian" }).click();
  await expect(page.locator(".fb-interval-feedback--wrong")).toContainText("It was Major (Ionian)");
  await expect(page.locator(".fb-interval-feedback--wrong")).toContainText("You picked Dorian");
  await expect(page.locator(".fb-ear-score")).toHaveText("0 of 1 right");
  await page.locator(".fb-ear-start").click(); // Next scale: never the same twice, so the first of the rest
  await page.locator(".fb-ear-answer", { hasText: "Natural Minor" }).click();
  await expect(page.locator(".fb-interval-feedback--right")).toContainText("Right");
  await expect(page.locator(".fb-ear-score")).toHaveText("1 of 2 right");
});

test("scales and modes: you choose which scales you're asked about", async ({ page }) => {
  await openEar(page, "Scales & modes");
  await expect(page.locator(".fb-ear-answers")).toHaveCount(0);
  await page.locator(".fb-ear-pool-pick", { hasText: "Phrygian" }).click();
  await page.locator(".fb-ear-start").click();
  await expect(page.locator(".fb-ear-answer", { hasText: "Phrygian" })).toBeVisible();
});

test("progressions: hear four chords, pick the progression, see its chords in the key", async ({ page }) => {
  await openEar(page, "Progressions");
  await page.locator(".fb-ear-start").click();
  await expect(page.locator(".fb-ear-question")).toContainText("Which chord progression");
  await page.locator(".fb-ear-answer", { hasText: "vi – IV – I – V" }).click();
  await expect(page.locator(".fb-interval-feedback--wrong")).toContainText("It was I – IV – V – I");
  await expect(page.locator(".fb-interval-feedback--wrong")).toContainText("C – F – G – C");
  await page.locator(".fb-ear-start").click();
  await page.locator(".fb-ear-answer", { hasText: "I – V – vi – IV" }).click();
  await expect(page.locator(".fb-interval-feedback--right")).toContainText("Right");
});

test("melody: hear it, click the notes on the neck in order, get each note marked right or wrong", async ({ page }) => {
  await openEar(page, "Melody");
  await page.locator(".fb-ear-start").click();
  await expect(page.locator(".fb-ear-question")).toContainText("Play it back");
  const midis: number[] = await page.evaluate(async () => {
    const m = await import("/src/lib/fretboard/earTraining.ts");
    return m.makeMelodyQuestion("Major (Ionian)", 4, () => 0).midis;
  });
  const open = [40, 45, 50, 55, 59, 64];
  const spot = (midi: number) => { for (let s = 0; s < 6; s++) { const f = midi - open[s]; if (f >= 0 && f <= 22) return { s, f }; } throw new Error(`no spot for ${midi}`); };
  // Wrong on the last note: another note of the scale.
  for (const [i, midi] of midis.entries()) {
    const { s, f } = spot(i === 3 ? midi + 2 : midi);
    await page.locator(`.fb-note[data-string="${s}"][data-fret="${f}"]`).click();
  }
  await expect(page.locator(".fb-interval-feedback--wrong")).toContainText("3 of 4");
  await expect(page.locator(".fb-ear-picked .fb-ear-picked--right")).toHaveCount(3);
  await expect(page.locator(".fb-ear-picked .fb-ear-picked--wrong")).toHaveCount(1);
  // Try again with the right notes.
  await page.locator(".fb-ear-clear").click();
  for (const midi of midis) {
    const { s, f } = spot(midi);
    await page.locator(`.fb-note[data-string="${s}"][data-fret="${f}"]`).click();
  }
  await expect(page.locator(".fb-interval-feedback--right")).toContainText("4 of 4");
});

test("melody: play it again, hear what you played, and show the notes", async ({ page }) => {
  await openEar(page, "Melody");
  await expect(page.locator(".fb-ear-replay")).toBeDisabled();
  await page.locator(".fb-ear-start").click();
  await expect(page.locator(".fb-ear-replay")).toBeEnabled({ timeout: 10000 });
  await page.locator(".fb-ear-reveal").click();
  await expect(page.locator(".fb-ear-answer-notes")).toBeVisible();
});
