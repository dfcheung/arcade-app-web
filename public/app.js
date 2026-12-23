const DAY_MS = 24 * 60 * 60 * 1000;
const FILTER_ORDER = ["all", "1y", "ytd", "1m"];

const state = {
  games: [],
  editMode: false,
  selectedGameId: null,
  selectedGame: null,
  allEvents: [],
  filteredEvents: [],
  mostRecentEventId: null,
  filterMode: "all",
  autoFilter: true,
  cycleTimerId: null,
  editingEvent: null,
};

const appLayoutEl = document.getElementById("app-layout");
const gamesListEl = document.getElementById("games-list");
const statusBannerEl = document.getElementById("status-banner");
const editBtn = document.getElementById("edit-btn");
const newGameBtn = document.getElementById("new-game-btn");
const importOpenBtn = document.getElementById("import-open-btn");

// Detail pane elements
const detailPlaceholderEl = document.getElementById("detail-placeholder");
const detailContentEl = document.getElementById("detail-content");
const detailTitleEl = document.getElementById("detail-title");
const detailCountEl = document.getElementById("detail-count");
const detailBannerEl = document.getElementById("detail-banner");
const backBtn = document.getElementById("back-btn");
const renameGameBtn = document.getElementById("rename-game-btn");
const deleteGameBtn = document.getElementById("delete-game-btn");

const scoreForm = document.getElementById("score-form");
const scoreInput = document.getElementById("score-input");
const dateInput = document.getElementById("date-input");
const scoreSubmitBtn = document.getElementById("score-submit-btn");
const scoreCancelBtn = document.getElementById("score-cancel-btn");
const scoreDeleteBtn = document.getElementById("score-delete-btn");
const refreshBtn = document.getElementById("refresh-btn");

const filterPillButtons = Array.from(document.querySelectorAll(".filter-pill"));
const autoCycleBtn = document.getElementById("auto-cycle-btn");
const scoresScrollEl = document.getElementById("scores-scroll");
const scoresListEl = document.getElementById("scores-list");
const statCanvas = document.getElementById("stat-canvas");

// Modals
const newGameModal = document.getElementById("new-game-modal");
const newGameForm = document.getElementById("new-game-form");
const newGameInput = document.getElementById("new-game-name");
const newGameFeedback = document.getElementById("new-game-feedback");

const renameGameModal = document.getElementById("rename-game-modal");
const renameGameForm = document.getElementById("rename-game-form");
const renameGameInput = document.getElementById("rename-game-name");
const renameGameFeedback = document.getElementById("rename-game-feedback");

const importModal = document.getElementById("import-modal");
const importFileInput = document.getElementById("import-file");
const importTextInput = document.getElementById("import-text");
const importSubmitBtn = document.getElementById("import-submit-btn");
const importFeedback = document.getElementById("import-feedback");

function showBanner(el, message, isError = false) {
  if (!message) {
    el.classList.add("hidden");
    el.textContent = "";
    el.classList.remove("error");
    return;
  }
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.remove("hidden");
}

async function forceRefresh() {
  if ("caches" in window) {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    } catch (_) {
      // Cache API can be unavailable (e.g. private browsing); ignore.
    }
  }
  const url = new URL(window.location.href);
  url.searchParams.set("_refresh", String(Date.now()));
  window.location.replace(url.toString());
}

function getIndentClass(mostRecentScoreTime) {
  if (!mostRecentScoreTime) return "indent-0";
  const ms = Date.parse(mostRecentScoreTime);
  if (Number.isNaN(ms)) return "indent-0";
  const elapsed = Date.now() - ms;
  if (elapsed < 7 * DAY_MS) return "indent-0";
  if (elapsed < 30 * DAY_MS) return "indent-1";
  if (elapsed < 90 * DAY_MS) return "indent-2";
  return "indent-3";
}

function getAgeClass(bestScore, bestScoreTime) {
  if (!bestScore || bestScore <= 0 || !bestScoreTime) return "age-medium";
  const ms = Date.parse(bestScoreTime);
  if (Number.isNaN(ms)) return "age-medium";
  const elapsed = Date.now() - ms;
  if (elapsed < 7 * DAY_MS) return "age-recent";
  if (elapsed < 90 * DAY_MS) return "age-medium";
  return "age-old";
}

function formatDisplayDate(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}/${dd}/${yyyy} ${hh}:${min}`;
}

function parseDateInputValue(value) {
  const match = value
    .trim()
    .match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!match) return null;

  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;

  const d = new Date(year, month - 1, day, hour, minute);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute
  ) {
    return null;
  }
  return d;
}

function getFilterCutoffMs(filterMode) {
  const now = Date.now();
  switch (filterMode) {
    case "1y":
      return now - 365 * DAY_MS;
    case "1m":
      return now - 30 * DAY_MS;
    case "ytd": {
      const nowDate = new Date(now);
      return new Date(nowDate.getFullYear(), 0, 1, 0, 0, 0).getTime();
    }
    case "all":
    default:
      return null;
  }
}

function nextFilterMode(current) {
  const idx = FILTER_ORDER.indexOf(current);
  return FILTER_ORDER[(idx + 1) % FILTER_ORDER.length];
}

function stopCycleTimer() {
  if (state.cycleTimerId !== null) {
    clearInterval(state.cycleTimerId);
    state.cycleTimerId = null;
  }
}

function startCycleTimer() {
  stopCycleTimer();
  if (!state.autoFilter || !state.selectedGameId) return;
  state.cycleTimerId = window.setInterval(() => {
    setFilterMode(nextFilterMode(state.filterMode));
  }, 5000);
}

function updateAutoCycleButton() {
  autoCycleBtn.classList.toggle("auto-on", state.autoFilter);
  autoCycleBtn.classList.toggle("auto-off", !state.autoFilter);
  autoCycleBtn.textContent = state.autoFilter ? "Auto: ON" : "Auto: OFF";
}

function setAutoFilter(enabled) {
  state.autoFilter = enabled;
  updateAutoCycleButton();
  if (enabled) {
    startCycleTimer();
  } else {
    stopCycleTimer();
  }
}

function filterAndSortEvents() {
  if (state.allEvents.length === 0) {
    state.filteredEvents = [];
    state.mostRecentEventId = null;
    return;
  }

  let attempts = 0;
  let filtered = [];
  while (attempts < FILTER_ORDER.length) {
    const cutoffMs = getFilterCutoffMs(state.filterMode);
    filtered = state.allEvents
      .filter((ev) => {
        if (cutoffMs === null) return true;
        const ms = Date.parse(ev.timestamp);
        return !Number.isNaN(ms) && ms >= cutoffMs;
      })
      .sort((a, b) => {
        if (a.score !== b.score) return b.score - a.score;
        return Date.parse(b.timestamp) - Date.parse(a.timestamp);
      });

    if (filtered.length > 0 || state.filterMode === "all") {
      break;
    }
    state.filterMode = nextFilterMode(state.filterMode);
    attempts++;
  }

  state.filteredEvents = filtered;

  let recentId = null;
  let recentMs = -Infinity;
  for (const ev of filtered) {
    const ms = Date.parse(ev.timestamp);
    if (!Number.isNaN(ms) && ms > recentMs) {
      recentMs = ms;
      recentId = ev.id;
    }
  }
  state.mostRecentEventId = recentId;
}

function setFilterMode(mode) {
  state.filterMode = mode;
  filterAndSortEvents();
  renderDetail();
}

function drawStatChart() {
  const ctx = statCanvas.getContext("2d");
  if (!ctx) return;

  const rect = statCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(rect.width));
  const height = Math.max(1, Math.floor(rect.height));

  statCanvas.width = width * dpr;
  statCanvas.height = height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const events = state.filteredEvents;
  if (events.length <= 1) return;

  const sorted = [...events].sort(
    (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)
  );

  const xValues = sorted.map((_, idx) => idx);
  const xTimes = sorted.map((ev) => Date.parse(ev.timestamp) / 1000);
  const yValues = sorted.map((ev) => ev.score);

  const minX = 0;
  const maxX = Math.max(1, xValues.length - 1);
  const minXTime = Math.min(...xTimes);
  const maxXTime = Math.max(minXTime + 1, Math.max(...xTimes));
  const minY = Math.min(...yValues);
  const maxY = Math.max(minY + 1, Math.max(...yValues));

  const xMargin = 40;
  const yMargin = 40;
  const plotW = Math.max(10, width - 2 * xMargin);
  const plotH = Math.max(10, height - 2 * yMargin);

  const tx = (x) => ((x - minX) / (maxX - minX)) * plotW + xMargin;
  const txTime = (t) => ((t - minXTime) / (maxXTime - minXTime)) * plotW + xMargin;
  const ty = (y) => height - (((y - minY) / (maxY - minY)) * plotH + yMargin);

  // Orange dots plotted by actual timestamp (matching StatView.swift)
  ctx.fillStyle = "rgba(255, 128, 0, 0.35)";
  for (let i = 0; i < sorted.length; i++) {
    ctx.beginPath();
    ctx.arc(txTime(xTimes[i]), ty(yValues[i]), 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Green line plotted by chronological play index (matching StatView.swift)
  ctx.beginPath();
  ctx.lineWidth = 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(0, 180, 0, 0.32)";
  ctx.moveTo(tx(xValues[0]), ty(yValues[0]));
  for (let i = 1; i < sorted.length; i++) {
    ctx.lineTo(tx(xValues[i]), ty(yValues[i]));
  }
  ctx.stroke();
}

function resetScoreEditor() {
  state.editingEvent = null;
  scoreInput.value = "";
  dateInput.value = "";
  scoreSubmitBtn.textContent = "Add";
  scoreCancelBtn.classList.add("hidden");
  scoreDeleteBtn.classList.add("hidden");
}

function renderGames() {
  gamesListEl.innerHTML = "";

  if (state.games.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No games yet. Click + New or Import to add scores.";
    gamesListEl.appendChild(empty);
    return;
  }

  for (const game of state.games) {
    const li = document.createElement("li");
    li.className = "game-row";
    if (game.id === state.selectedGameId) {
      li.classList.add("selected");
    }

    const indentClass = getIndentClass(game.mostRecentScoreTime);
    const ageClass = getAgeClass(game.bestScore, game.bestScoreTime);

    const left = document.createElement("div");
    left.className = `game-name-cell ${indentClass} ${ageClass}`;

    const nameSpan = document.createElement("span");
    nameSpan.className = "game-name-text";
    nameSpan.textContent = game.name;

    const countSpan = document.createElement("span");
    countSpan.className = "game-count";
    countSpan.textContent = `(${game.eventCount ?? 0})`;

    left.appendChild(nameSpan);
    left.appendChild(countSpan);

    const right = document.createElement("div");
    right.className = "game-right";

    const scoreSpan = document.createElement("span");
    scoreSpan.className = `game-score ${ageClass}`;
    scoreSpan.textContent =
      game.bestScore && game.bestScore > 0 ? game.bestScore.toLocaleString() : "";
    right.appendChild(scoreSpan);

    if (state.editMode) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "danger";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await deleteGame(game);
      });
      right.appendChild(delBtn);
    }

    li.appendChild(left);
    li.appendChild(right);

    li.addEventListener("click", () => {
      if (state.editMode) return;
      selectGame(game.id);
    });

    gamesListEl.appendChild(li);
  }
}

function renderDetail() {
  if (!state.selectedGame) {
    detailPlaceholderEl.classList.remove("hidden");
    detailContentEl.classList.add("hidden");
    appLayoutEl.classList.remove("mobile-detail-open");
    return;
  }

  detailPlaceholderEl.classList.add("hidden");
  detailContentEl.classList.remove("hidden");
  appLayoutEl.classList.add("mobile-detail-open");

  detailTitleEl.textContent = state.selectedGame.name;
  detailCountEl.textContent =
    state.filteredEvents.length === state.allEvents.length
      ? `${state.allEvents.length} scores`
      : `${state.filteredEvents.length} / ${state.allEvents.length} scores`;

  for (const btn of filterPillButtons) {
    btn.classList.toggle("active", btn.dataset.filter === state.filterMode);
  }
  updateAutoCycleButton();

  scoresListEl.innerHTML = "";
  if (state.filteredEvents.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No scores yet for this game. Add one above!";
    scoresListEl.appendChild(empty);
  } else {
    let mostRecentRowEl = null;
    state.filteredEvents.forEach((ev, idx) => {
      const li = document.createElement("li");
      li.className = "score-row";
      if (state.editingEvent && state.editingEvent.id === ev.id) {
        li.classList.add("selected");
      }

      if (ev.id === state.mostRecentEventId) {
        li.classList.add("is-most-recent");
        mostRecentRowEl = li;
      } else if (state.filterMode === "all" && idx < 3) {
        li.classList.add("is-top-three");
      }

      const dateSpan = document.createElement("span");
      dateSpan.textContent = `${idx + 1}) ${formatDisplayDate(ev.timestamp)}`;

      const valSpan = document.createElement("span");
      valSpan.className = "score-value";
      valSpan.textContent = ev.score.toLocaleString();

      li.appendChild(dateSpan);
      li.appendChild(valSpan);

      li.addEventListener("click", () => {
        if (state.editingEvent && state.editingEvent.id === ev.id) {
          resetScoreEditor();
          renderDetail();
          return;
        }
        state.editingEvent = ev;
        scoreInput.value = String(ev.score);
        dateInput.value = formatDisplayDate(ev.timestamp);
        scoreSubmitBtn.textContent = "Set";
        scoreCancelBtn.classList.remove("hidden");
        scoreDeleteBtn.classList.remove("hidden");
        setAutoFilter(false);
        renderDetail();
      });

      scoresListEl.appendChild(li);
    });

    if (mostRecentRowEl && !state.editingEvent) {
      mostRecentRowEl.scrollIntoView({ block: "nearest" });
    }
  }

  requestAnimationFrame(drawStatChart);
}

async function loadGames() {
  try {
    const res = await fetch("/api/games");
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showBanner(statusBannerEl, data.error || data.message || "Failed to load games.", true);
      return;
    }
    state.games = data.games || [];
    renderGames();
  } catch (err) {
    showBanner(statusBannerEl, "Error loading games: " + err, true);
  }
}

async function selectGame(gameId, resetFilter = true) {
  state.selectedGameId = gameId;
  resetScoreEditor();
  showBanner(detailBannerEl, "");
  renderGames();

  try {
    const res = await fetch(`/api/games/${gameId}/events?filter=all`);
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showBanner(detailBannerEl, data.error || "Failed to load game scores.", true);
      return;
    }
    state.selectedGame = data.game;
    state.allEvents = data.events || [];
    if (resetFilter) {
      state.filterMode = "all";
      state.autoFilter = true;
    }
    filterAndSortEvents();
    renderDetail();
    startCycleTimer();
  } catch (err) {
    showBanner(detailBannerEl, "Error loading scores: " + err, true);
  }
}

async function deleteGame(game) {
  const confirmed = window.confirm(
    `Delete "${game.name}" and all ${game.eventCount ?? 0} score(s)?`
  );
  if (!confirmed) return;

  try {
    const res = await fetch(`/api/games/${game.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showBanner(statusBannerEl, data.error || "Failed to delete game.", true);
      return;
    }
    if (state.selectedGameId === game.id) {
      stopCycleTimer();
      state.selectedGameId = null;
      state.selectedGame = null;
      state.allEvents = [];
      state.filteredEvents = [];
      renderDetail();
    }
    showBanner(statusBannerEl, `Deleted "${game.name}".`);
    await loadGames();
  } catch (err) {
    showBanner(statusBannerEl, "Error deleting game: " + err, true);
  }
}

// Event listeners
refreshBtn.addEventListener("click", forceRefresh);

backBtn.addEventListener("click", () => {
  stopCycleTimer();
  appLayoutEl.classList.remove("mobile-detail-open");
});

for (const btn of filterPillButtons) {
  btn.addEventListener("click", () => {
    setFilterMode(btn.dataset.filter);
    setAutoFilter(true);
  });
}

autoCycleBtn.addEventListener("click", () => {
  setAutoFilter(!state.autoFilter);
});

scoresScrollEl.addEventListener("wheel", () => {
  if (state.autoFilter) setAutoFilter(false);
});

scoresScrollEl.addEventListener("touchstart", () => {
  if (state.autoFilter) setAutoFilter(false);
});

scoreCancelBtn.addEventListener("click", () => {
  resetScoreEditor();
  renderDetail();
});

scoreDeleteBtn.addEventListener("click", async () => {
  if (!state.editingEvent) return;
  const ev = state.editingEvent;
  try {
    const res = await fetch(`/api/events/${ev.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showBanner(detailBannerEl, data.error || "Failed to delete score.", true);
      return;
    }
    resetScoreEditor();
    await Promise.all([loadGames(), selectGame(state.selectedGameId, false)]);
  } catch (err) {
    showBanner(detailBannerEl, "Error deleting score: " + err, true);
  }
});

scoreForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.selectedGameId) return;

  const score = Number(scoreInput.value);
  if (!Number.isInteger(score) || score < 0) {
    showBanner(detailBannerEl, "Score must be a whole number.", true);
    return;
  }

  let timestampIso;
  if (dateInput.value.trim()) {
    const parsed = parseDateInputValue(dateInput.value);
    if (!parsed) {
      showBanner(detailBannerEl, "Invalid date/time (use MM/DD/YYYY HH:MM).", true);
      return;
    }
    timestampIso = parsed.toISOString();
  }

  try {
    if (state.editingEvent) {
      if (score === 0) {
        const res = await fetch(`/api/events/${state.editingEvent.id}`, {
          method: "DELETE",
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showBanner(detailBannerEl, data.error || "Failed to delete score.", true);
          return;
        }
      } else {
        const res = await fetch(`/api/events/${state.editingEvent.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            score,
            ...(timestampIso ? { timestamp: timestampIso } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          showBanner(detailBannerEl, data.error || "Failed to update score.", true);
          return;
        }
      }
      resetScoreEditor();
      await Promise.all([loadGames(), selectGame(state.selectedGameId, false)]);
    } else {
      if (score <= 0) {
        showBanner(detailBannerEl, "Score must be greater than 0.", true);
        return;
      }
      const res = await fetch(`/api/games/${state.selectedGameId}/events`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          score,
          ...(timestampIso ? { timestamp: timestampIso } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showBanner(detailBannerEl, data.error || "Failed to add score.", true);
        return;
      }
      resetScoreEditor();
      state.filterMode = "all";
      await Promise.all([loadGames(), selectGame(state.selectedGameId, false)]);
      if (state.autoFilter) startCycleTimer();
    }
  } catch (err) {
    showBanner(detailBannerEl, "Error saving score: " + err, true);
  }
});

renameGameBtn.addEventListener("click", () => {
  if (!state.selectedGame) return;
  renameGameInput.value = state.selectedGame.name;
  renameGameFeedback.textContent = "";
  renameGameFeedback.classList.remove("error");
  renameGameModal.classList.remove("hidden");
  renameGameInput.focus();
  renameGameInput.select();
});

document.getElementById("rename-game-cancel").addEventListener("click", () => {
  renameGameModal.classList.add("hidden");
});

renameGameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.selectedGameId) return;
  const name = renameGameInput.value.trim();
  if (!name) {
    renameGameFeedback.textContent = "Please enter a game name.";
    renameGameFeedback.classList.add("error");
    return;
  }

  try {
    const res = await fetch(`/api/games/${state.selectedGameId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      renameGameFeedback.textContent = data.error || "Could not rename game.";
      renameGameFeedback.classList.add("error");
      return;
    }
    renameGameModal.classList.add("hidden");
    state.selectedGame = data.game;
    await loadGames();
    renderDetail();
  } catch (err) {
    renameGameFeedback.textContent = "Request failed: " + err;
    renameGameFeedback.classList.add("error");
  }
});

deleteGameBtn.addEventListener("click", async () => {
  if (!state.selectedGame) return;
  const summaryGame = state.games.find((g) => g.id === state.selectedGame.id) || {
    ...state.selectedGame,
    eventCount: state.allEvents.length,
  };
  await deleteGame(summaryGame);
});

editBtn.addEventListener("click", () => {
  state.editMode = !state.editMode;
  editBtn.classList.toggle("active", state.editMode);
  editBtn.textContent = state.editMode ? "Done" : "Edit";
  renderGames();
});

newGameBtn.addEventListener("click", () => {
  newGameInput.value = "";
  newGameFeedback.textContent = "";
  newGameFeedback.classList.remove("error");
  newGameModal.classList.remove("hidden");
  newGameInput.focus();
});

document.getElementById("new-game-cancel").addEventListener("click", () => {
  newGameModal.classList.add("hidden");
});

newGameForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = newGameInput.value.trim();
  if (!name) {
    newGameFeedback.textContent = "Please enter a game name.";
    newGameFeedback.classList.add("error");
    return;
  }

  try {
    const res = await fetch("/api/games", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      newGameFeedback.textContent = data.error || "Could not create game.";
      newGameFeedback.classList.add("error");
      return;
    }
    newGameModal.classList.add("hidden");
    showBanner(statusBannerEl, `Created "${data.game.name}".`);
    await loadGames();
    await selectGame(data.game.id);
  } catch (err) {
    newGameFeedback.textContent = "Request failed: " + err;
    newGameFeedback.classList.add("error");
  }
});

importOpenBtn.addEventListener("click", () => {
  importFeedback.textContent = "";
  importFeedback.classList.remove("error");
  importModal.classList.remove("hidden");
});

document.getElementById("import-cancel").addEventListener("click", () => {
  importModal.classList.add("hidden");
});

importFileInput.addEventListener("change", async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  importTextInput.value = await file.text();
});

importSubmitBtn.addEventListener("click", async () => {
  const text = importTextInput.value;
  if (!text.trim()) {
    importFeedback.textContent = "Select a data2.txt file or paste lines first.";
    importFeedback.classList.add("error");
    return;
  }

  importSubmitBtn.disabled = true;
  importFeedback.classList.remove("error");
  importFeedback.textContent = "Importing...";
  try {
    const res = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      importFeedback.textContent = data.error || "Import failed.";
      importFeedback.classList.add("error");
      return;
    }
    importModal.classList.add("hidden");
    showBanner(
      statusBannerEl,
      `Imported: ${data.created} created, ${data.updated} updated, ${data.unchanged} unchanged.`
    );
    await loadGames();
    if (state.selectedGameId) {
      await selectGame(state.selectedGameId, false);
    }
  } catch (err) {
    importFeedback.textContent = "Import request failed: " + err;
    importFeedback.classList.add("error");
  } finally {
    importSubmitBtn.disabled = false;
  }
});

for (const backdrop of [newGameModal, renameGameModal, importModal]) {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) {
      backdrop.classList.add("hidden");
    }
  });
}

window.addEventListener("resize", () => {
  if (state.selectedGame) {
    drawStatChart();
  }
});

loadGames();
