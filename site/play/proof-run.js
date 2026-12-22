// Proof Run — the page. All verification happens here, in the browser, against
// the copy of the registry bundle the build script produced. Nothing is sent to
// a server, and the only state is localStorage.

import * as core from "./proof-run-core.mjs";

const $ = (id) => document.getElementById(id);
const show = (element) => {
  element.hidden = false;
};

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

function hex(value, length = 12) {
  return core.shortHex(value || "", length);
}

function formatClock(seconds) {
  const safe = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function readState() {
  try {
    const raw = localStorage.getItem(core.STORAGE_KEY);
    if (!raw) return core.emptyState();
    const parsed = JSON.parse(raw);
    return { ...core.emptyState(), ...parsed, achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [] };
  } catch {
    return core.emptyState();
  }
}

function writeState(state) {
  try {
    localStorage.setItem(core.STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Private mode or a full quota: the run still renders, it just will not
    // survive a reload. Saying so beats a silent failure.
    setText("today-status", "This browser will not store the run — private mode? The result is still shown.");
  }
}

/* ── boot ─────────────────────────────────────────────────────────────── */

let data;
try {
  data = await fetch("./proofs.json", { cache: "no-cache" }).then((response) => {
    if (!response.ok) throw new Error(`proofs.json -> ${response.status}`);
    return response.json();
  });
} catch (error) {
  setText("today-status", `Could not load the registry snapshot (${error.message}).`);
  throw error;
}

const root = data.registry.root;
const publications = data.publications;
let state = readState();
let course = null;
let run = null;

function renderRegistry() {
  const apps = Object.keys(data.registry.apps || {});
  setText("stat-publications", String(data.registry.publications));
  setText("stat-apps", String(apps.length));
  setText("stat-challenges", String(data.registry.challenges));
  setText("stat-anchors", String(data.registry.anchors));
  setText("season-root", hex(root, 12));
  const anchored = data.registry.anchoredAt ? new Date(data.registry.anchoredAt) : null;
  setText("season-date", anchored ? anchored.toISOString().slice(0, 10) : "unknown");
}

function renderChain() {
  const progress = core.rankProgress(state.xp || 0);
  setText("rank-name", progress.current.name);
  setText("rank-line", progress.current.line);
  $("rank-fill").style.width = `${Math.round(progress.fraction * 100)}%`;
  setText(
    "rank-next",
    progress.next ? `${progress.toNext} XP to ${progress.next.name}` : "Top of the ladder.",
  );
  setText("card-xp", String(state.xp || 0));
  setText("card-runs", String(state.runs || 0));
  setText("card-correct", String(state.correct || 0));

  const list = $("achievements");
  list.replaceChildren(
    ...core.ACHIEVEMENTS.map((achievement) => {
      const item = document.createElement("li");
      const earned = (state.achievements || []).includes(achievement.id);
      if (earned) item.className = "earned";
      const name = document.createElement("strong");
      name.textContent = achievement.name;
      const detail = document.createElement("span");
      detail.textContent = achievement.detail;
      item.append(name, detail);
      return item;
    }),
  );
}

function renderSectors() {
  const counts = core.sectorCounts(publications);
  const list = $("sectors");
  list.replaceChildren(
    ...core.sectors(publications).map((sector) => {
      const right = (state.perApp || {})[sector.apps[0]] || 0;
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = sector.label;

      const bar = document.createElement("span");
      bar.className = "bar";
      const fill = document.createElement("span");
      fill.style.width = `${Math.min(100, Math.round((right / Math.max(1, sector.total * 3)) * 100))}%`;
      bar.append(fill);

      const count = document.createElement("span");
      count.className = "count";
      count.textContent =
        sector.apps.length === 1
          ? `${right} right · ${counts[sector.apps[0]] || 0} anchored`
          : `${right} right · ${sector.total} anchored`;

      item.append(name, bar, count);
      return item;
    }),
  );
}

function renderDayStatus() {
  const today = core.dayKey();
  if (state.lastRun === today) {
    setText("today-status", `Today's run is banked (${state.history?.[0]?.score ?? 0} pts). A new course unlocks at 00:00 UTC.`);
    $("start-run").textContent = "Practice today's course again";
  } else {
    setText("today-status", "One scored run a day. Nothing is sent anywhere.");
  }
}

renderRegistry();
renderChain();
renderSectors();
renderDayStatus();

/* ── theme ────────────────────────────────────────────────────────────── */

const themeButton = $("theme-toggle");
themeButton?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("rarext-theme", next);
  } catch {
    /* the choice just will not persist */
  }
  themeButton.setAttribute("aria-pressed", String(next === "light"));
});

const menu = $("mobile-nav");
$("menu-open")?.addEventListener("click", () => {
  menu.showModal();
  $("menu-open").setAttribute("aria-expanded", "true");
});
$("menu-close")?.addEventListener("click", () => {
  menu.close();
  $("menu-open").setAttribute("aria-expanded", "false");
});
menu?.addEventListener("close", () => $("menu-open").setAttribute("aria-expanded", "false"));

/* ── run ──────────────────────────────────────────────────────────────── */

function newRun() {
  return {
    index: 0,
    results: [],
    points: 0,
    startedAt: performance.now(),
    roundStartedAt: performance.now(),
    deadline: null,
    timer: null,
    finished: false,
  };
}

function renderRound() {
  const round = course.rounds[run.index];
  setText("round-counter", `ROUND ${run.index + 1} / ${course.rounds.length}`);
  setText("round-title", round.title);
  setText("round-hint", round.hint);
  $("run-progress").style.width = `${(run.index / course.rounds.length) * 100}%`;
  $("round-feedback").replaceChildren();

  const options = $("round-options");
  options.replaceChildren(
    ...round.options.map((option, at) => {
      const button = document.createElement("button");
      button.type = "button";
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = String.fromCharCode(65 + at);
      const label = document.createElement("span");
      label.textContent = option.label;
      button.append(key, label);
      button.addEventListener("click", () => answer(at));
      return button;
    }),
  );
  run.roundStartedAt = performance.now();
}

async function evidence(round, chosenIndex) {
  if (round.type === "path") {
    const shown = await core.rootFromPath(round.verify.leaf, round.verify.index, round.verify.pathShown);
    const restored = await core.rootFromPath(round.verify.leaf, round.verify.index, round.verify.correctPath);
    const wasRight = chosenIndex === round.correctIndex;
    return {
      line: wasRight
        ? `Sibling ${round.correctIndex + 1} was the swapped one.`
        : `The swapped sibling was ${round.correctIndex + 1}.`,
      parts: [
        `as handed to you: ${hex(shown, 16)}  ${shown === round.verify.anchorRoot ? "=" : "≠"} anchor ${hex(root, 16)}`,
        `restore the real sibling: ${hex(restored, 16)}  ${restored === round.verify.anchorRoot ? "=" : "≠"} anchor ${hex(root, 16)}`,
      ],
    };
  }
  if (round.type === "leaf") {
    const found = publications.find((publication) => publication.id === round.verify.publicationId);
    const proof = await core.rootFromPath(found.leaf, found.index, found.path);
    return {
      line: `Leaf ${hex(found.leaf, 16)} belongs to “${found.title}” (${found.app}).`,
      parts: [
        `folded up ${found.path.length} siblings: ${hex(proof, 16)}  ${proof === root ? "=" : "≠"} anchored root`,
      ],
    };
  }
  const computed = await core.merkleRoot(round.verify.leaves);
  return {
    line: `The four leaves hash to ${hex(computed, 16)}.`,
    parts: [
      `pair-wise SHA-256 over ${round.verify.leaves.length} leaves · the decoys differ by one character`,
    ],
  };
}

async function answer(chosenIndex) {
  const round = course.rounds[run.index];
  const buttons = [...$("round-options").querySelectorAll("button")];
  buttons.forEach((button, at) => {
    button.disabled = true;
    if (at === round.correctIndex) button.classList.add("correct");
    if (at === chosenIndex && at !== round.correctIndex) button.classList.add("wrong");
  });

  const correct = chosenIndex === round.correctIndex;
  const elapsed = performance.now() - run.roundStartedAt;
  const points = core.scoreRound(correct, elapsed);
  const publication = publications.find((entry) => entry.id === round.verify.publicationId);
  run.results.push({ correct, points, app: publication?.app || null });
  run.points += points;
  setText("run-score", `${run.points} pts`);

  const proof = await evidence(round, chosenIndex);
  const feedback = $("round-feedback");
  const headline = document.createElement("div");
  headline.textContent = `${correct ? "Correct." : "Not quite."} ${proof.line}`;
  feedback.append(headline);
  proof.parts.forEach((part, at) => {
    const line = document.createElement("span");
    line.className = "proof";
    const isEqual = part.includes("  = ");
    const isNotEqual = part.includes("  ≠ ");
    line.innerHTML = "";
    const code = document.createElement("span");
    code.className = isEqual ? "eq" : isNotEqual ? "neq" : "";
    code.textContent = part;
    line.append(code);
    feedback.append(line);
  });

  const next = document.createElement("button");
  next.type = "button";
  next.className = "btn small";
  next.style.marginTop = "12px";
  next.textContent = run.index + 1 >= course.rounds.length ? "See the result" : "Next check →";
  next.addEventListener("click", () => {
    run.index += 1;
    if (run.index >= course.rounds.length) finish();
    else renderRound();
  });
  feedback.append(next);
}

async function finish() {
  if (run.finished) return;
  run.finished = true;
  clearInterval(run.timer);
  const elapsedSeconds = (performance.now() - run.startedAt) / 1000;
  const result = core.runScore(run.results);
  const perApp = run.results
    .filter((entry) => entry.correct && entry.app)
    .map((entry) => ({ app: entry.app, correct: 1 }));
  const applied = core.applyRun(state, core.dayKey(), { ...result, elapsedSeconds, perApp });
  state = applied.state;
  if (applied.banked) writeState(state);

  const receipt = await core.receiptFor(core.dayKey(), result.score, root);
  $("run-panel").hidden = true;
  show($("result-panel"));
  setText("result-score", String(result.score));
  const elapsedLabel = elapsedSeconds < 10 ? `${elapsedSeconds.toFixed(1)}s` : `${Math.round(elapsedSeconds)}s`;
  setText("result-line", `${result.correct} of ${result.total} checks · ${elapsedLabel}${result.perfect ? " · perfect run (+200)" : ""}`);
  setText("result-correct", `${result.correct}/${result.total}`);
  setText("result-best", String(state.best || 0));
  setText("result-streak", String(state.streak || 0));
  setText("result-receipt", receipt);
  setText(
    "result-note",
    applied.banked
      ? "Banked in this browser. The receipt is a checksum you can re-check, not a signature."
      : "Today's scored run was already banked, so this practice run added no XP.",
  );

  const unlocked = $("unlocked-list");
  unlocked.replaceChildren(
    ...applied.unlocked.map((id) => {
      const achievement = core.ACHIEVEMENTS.find((entry) => entry.id === id);
      const item = document.createElement("li");
      item.textContent = `Unlocked · ${achievement?.name || id}`;
      return item;
    }),
  );

  renderChain();
  renderSectors();
  renderDayStatus();
  $("result-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function tick() {
  if (!run || run.finished) return;
  const left = core.RUN_SECONDS - (performance.now() - run.startedAt) / 1000;
  setText("run-clock", formatClock(left));
  if (left <= 0) {
    while (run.results.length < course.rounds.length) run.results.push({ correct: false, points: 0, app: null });
    finish();
  }
}

async function start() {
  course = await core.buildCourse(publications, core.dayKey(), root);
  run = newRun();
  $("run-panel").hidden = false;
  $("result-panel").hidden = true;
  setText("run-clock", formatClock(core.RUN_SECONDS));
  setText("run-score", "0 pts");
  renderRound();
  run.timer = setInterval(tick, 250);
  $("run-panel").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("start-run").addEventListener("click", start);

$("copy-receipt").addEventListener("click", async () => {
  const text = $("result-receipt").textContent.trim();
  try {
    await navigator.clipboard.writeText(text);
    $("copy-receipt").textContent = "Copied";
    setTimeout(() => ($("copy-receipt").textContent = "Copy"), 1400);
  } catch {
    $("copy-receipt").textContent = "Select it";
  }
});

$("check-day-receipt").addEventListener("click", async () => {
  const code = $("result-receipt").textContent.trim();
  $("receipt-input").value = code;
  const verdict = await core.verifyReceipt(code, root);
  const out = $("receipt-out");
  out.className = `console-out ${verdict.ok ? "ok" : "bad"}`;
  out.textContent = verdict.ok
    ? `Receipt checksum matches: ${verdict.dateISO} · ${verdict.score} points.`
    : `Receipt does not check out (${verdict.reason}).`;
  $("receipt-form").scrollIntoView({ behavior: "smooth", block: "center" });
});

/* ── console ──────────────────────────────────────────────────────────── */

$("leaf-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("leaf-out");
  const value = $("leaf-input").value;
  const verdict = await core.verifyLeaf(publications, value, root);
  if (verdict.ok) {
    out.className = "console-out ok";
    out.textContent = `Verified: leaf belongs to “${verdict.publication.title}” (${verdict.publication.app}) and folds to the anchored root.`;
  } else if (verdict.reason === "unknown") {
    out.className = "console-out bad";
    out.textContent = "No publication in this snapshot owns that leaf. Check the hex, or the registry has moved on.";
  } else {
    out.className = "console-out bad";
    out.textContent = `Not a leaf: ${verdict.reason}.`;
  }
});

$("receipt-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const out = $("receipt-out");
  const verdict = await core.verifyReceipt($("receipt-input").value, root);
  if (verdict.ok) {
    out.className = "console-out ok";
    out.textContent = `Checksum matches: ${verdict.dateISO} · ${verdict.score} points.`;
  } else {
    out.className = "console-out bad";
    out.textContent = `Does not check out (${verdict.reason}).`;
  }
});
