const DAY_MS = 24 * 60 * 60 * 1000;

const state = {
  games: [],
  editMode: false,
};

const gamesListEl = document.getElementById("games-list");
const summaryEl = document.getElementById("summary-pill");
const statusBannerEl = document.getElementById("status-banner");
const editBtn = document.getElementById("edit-btn");
const newGameBtn = document.getElementById("new-game-btn");
const importOpenBtn = document.getElementById("import-open-btn");

const newGameModal = document.getElementById("new-game-modal");
const newGameForm = document.getElementById("new-game-form");
const newGameInput = document.getElementById("new-game-name");
const newGameFeedback = document.getElementById("new-game-feedback");

const importModal = document.getElementById("import-modal");
const importFileInput = document.getElementById("import-file");
const importTextInput = document.getElementById("import-text");
const importSubmitBtn = document.getElementById("import-submit-btn");
const importFeedback = document.getElementById("import-feedback");

function showBanner(message, isError = false) {
  if (!message) {
    statusBannerEl.classList.add("hidden");
    statusBannerEl.textContent = "";
    statusBannerEl.classList.remove("error");
    return;
  }
  statusBannerEl.textContent = message;
  statusBannerEl.classList.toggle("error", isError);
  statusBannerEl.classList.remove("hidden");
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

function renderGames() {
  gamesListEl.innerHTML = "";

  const totalEvents = state.games.reduce((sum, g) => sum + (g.eventCount || 0), 0);
  summaryEl.textContent = `${state.games.length} games · ${totalEvents} scores`;

  if (state.games.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No games yet. Click + New Game or Import to add scores.";
    gamesListEl.appendChild(empty);
    return;
  }

  for (const game of state.games) {
    const li = document.createElement("li");
    li.className = "game-row";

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
      showBanner(
        `${game.name} — ${game.eventCount} score(s), best ${
          game.bestScore ? game.bestScore.toLocaleString() : "N/A"
        }. (Detail view & chart coming next)`
      );
    });

    gamesListEl.appendChild(li);
  }
}

async function loadGames() {
  try {
    const res = await fetch("/api/games");
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showBanner(data.error || data.message || "Failed to load games.", true);
      return;
    }
    state.games = data.games || [];
    renderGames();
  } catch (err) {
    showBanner("Error loading games: " + err, true);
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
      showBanner(data.error || "Failed to delete game.", true);
      return;
    }
    showBanner(`Deleted "${game.name}".`);
    await loadGames();
  } catch (err) {
    showBanner("Error deleting game: " + err, true);
  }
}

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
    showBanner(`Created "${data.game.name}".`);
    await loadGames();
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
      `Imported: ${data.created} created, ${data.updated} updated, ${data.unchanged} unchanged.`
    );
    await loadGames();
  } catch (err) {
    importFeedback.textContent = "Import request failed: " + err;
    importFeedback.classList.add("error");
  } finally {
    importSubmitBtn.disabled = false;
  }
});

for (const backdrop of [newGameModal, importModal]) {
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) {
      backdrop.classList.add("hidden");
    }
  });
}

loadGames();
