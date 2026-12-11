import {
  fetchAniListUserList,
  fetchAniListMediaByIds,
  searchAnimeFromAniList,
  getAiringSchedule,
  getNextAiringForAnime,
  getLocalAiringDay,
  getLocalAiringTime,
  getReleasedEpisodeCount,
  escapeHtml,
  readStoredValue,
  writeStoredValue,
  removeStoredValue,
  parseStoredWatchlist,
  isCompletedAnime,
  getUpdatedProgress,
  isUpcomingAnime,
  getPremiereTimestamp,
  getPremiereLabel,
} from "./api";
import { DAYS_OF_WEEK } from "./constants";

const GUEST_WATCHLIST_KEY = "guest_watchlist_data";
const LEGACY_STORAGE_KEYS = ["local_progress_cache", "mal_import_username"];
const LEGACY_STORAGE_PREFIXES = [
  "mal_import_watchlist_cache:",
  "anilist_sync_failure:",
];

let animeWatchlist: any[] = [];
let currentSearchResults: any[] = [];

const activeFilters = {
  sort: "countdown",
  airingStatus: "all",
};
let activeTimerInterval: ReturnType<typeof setInterval> | null = null;
let elements: Record<string, HTMLElement | null> = {};
let previouslyFocusedElement: HTMLElement | null = null;
let dashboardLoadId = 0;
let watchlistRevision = 0;

document.addEventListener("DOMContentLoaded", () => {
  cacheDomElements();
  initApp();
});

function cacheDomElements() {
  elements = {
    loginView: document.getElementById("loginView"),
    dashboardView: document.getElementById("dashboardView"),
    anilistForm: document.getElementById("anilistForm"),
    usernameInput: document.getElementById("usernameInput"),
    loginNotice: document.getElementById("loginNotice"),
    anilistSyncBtn: document.getElementById("anilistSyncBtn"),
    demoBtn: document.getElementById("demoBtn"),
    logoutBtn: document.getElementById("logoutBtn"),
    refreshSyncBtn: document.getElementById("refreshSyncBtn"),
    userProfile: document.getElementById("userProfile"),
    dashboardNotice: document.getElementById("dashboardNotice"),
    dashboardNoticeText: document.getElementById("dashboardNoticeText"),
    dashboardRetryBtn: document.getElementById("dashboardRetryBtn"),
    dashboardGuestBtn: document.getElementById("dashboardGuestBtn"),
    calendarDaysGrid: document.getElementById("calendarDaysGrid"),
    animeGrid: document.getElementById("animeGrid"),
    watchlistEmptyState: document.getElementById("watchlistEmptyState"),
    watchlistEmptyTitle: document.getElementById("watchlistEmptyTitle"),
    watchlistEmptyText: document.getElementById("watchlistEmptyText"),
    totalAnimeCount: document.getElementById("totalAnimeCount"),
    totalBehindCount: document.getElementById("totalBehindCount"),
    currentTimeZone: document.getElementById("currentTimeZone"),
    sortSelect: document.getElementById("sortSelect"),
    airingFilter: document.getElementById("airingFilter"),
    detailsModal: document.getElementById("detailsModal"),
    closeModalBtn: document.getElementById("closeModalBtn"),
    modalPoster: document.getElementById("modalPoster"),
    modalStatusBadge: document.getElementById("modalStatusBadge"),
    modalScoreBadge: document.getElementById("modalScoreBadge"),
    modalScore: document.getElementById("modalScore"),
    modalTitle: document.getElementById("modalTitle"),
    modalTitleEnglish: document.getElementById("modalTitleEnglish"),
    modalBroadcast: document.getElementById("modalBroadcast"),
    modalStudio: document.getElementById("modalStudio"),
    modalEpisodes: document.getElementById("modalEpisodes"),
    modalSeason: document.getElementById("modalSeason"),
    modalSynopsis: document.getElementById("modalSynopsis"),
    modalGenres: document.getElementById("modalGenres"),
    modalTrailerBtn: document.getElementById("modalTrailerBtn"),
    modalMalLink: document.getElementById("modalMalLink"),

    // Guest UI Elements
    guestSearchArea: document.getElementById("guestSearchArea"),
    guestSearchForm: document.getElementById("guestSearchForm"),
    guestSearchInput: document.getElementById("guestSearchInput"),
    guestSearchBtn: document.getElementById("guestSearchBtn"),
    searchResultsContainer: document.getElementById("searchResultsContainer"),
    offlineAnimeTitle: document.getElementById("offlineAnimeTitle"),
    offlineAnimeEpisodes: document.getElementById("offlineAnimeEpisodes"),
    offlineAnimeForm: document.getElementById("offlineAnimeForm"),
  };
}

function initApp() {
  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", (event) => {
      if (!readStoredValue("theme")) applyTheme(event.matches);
    });

  const timezoneStr = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (elements.currentTimeZone) {
    elements.currentTimeZone.textContent = timezoneStr.replace(/_/g, " ");
  }

  clearLegacyStorage();

  const savedUsername = readStoredValue("anilist_username");
  const guestMode = readStoredValue("mal_guest_mode") === "true";

  if (savedUsername) {
    loadAniListProfileAndWatchlist(savedUsername);
  } else if (guestMode) {
    loadGuestDashboard();
  } else {
    elements.loginView?.classList.remove("hidden");
  }

  elements.anilistForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const inputVal = (
      elements.usernameInput as HTMLInputElement | null
    )?.value.trim();
    if (inputVal) {
      removeStoredValue("mal_guest_mode");
      removeStoredValue("login_notice");
      loadAniListProfileAndWatchlist(inputVal);
    }
  });

  elements.demoBtn?.addEventListener("click", () => {
    writeStoredValue("mal_guest_mode", "true");
    removeStoredValue("anilist_username");
    loadGuestDashboard(true);
  });

  elements.logoutBtn?.addEventListener("click", () => {
    dashboardLoadId += 1;
    removeStoredValue("anilist_username");
    removeStoredValue("mal_guest_mode");

    elements.dashboardView?.classList.add("hidden");
    elements.guestSearchArea?.classList.add("hidden");
    elements.dashboardNotice?.classList.add("hidden");
    elements.loginView?.classList.remove("hidden");

    if (activeTimerInterval) clearInterval(activeTimerInterval);
    animeWatchlist = [];
  });

  elements.closeModalBtn?.addEventListener("click", () => {
    closeDetailsModal();
  });

  // Safely narrow elements.detailsModal using local const
  const detailsModal = elements.detailsModal;
  if (detailsModal) {
    detailsModal.addEventListener("click", (e) => {
      if (e.target === detailsModal) {
        closeDetailsModal();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (elements.detailsModal?.classList.contains("hidden")) return;
    if (event.key === "Escape") {
      closeDetailsModal();
      return;
    }
    if (event.key !== "Tab" || !elements.detailsModal) return;

    const focusable = Array.from(
      elements.detailsModal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (focusable.length === 0) {
      event.preventDefault();
      elements.detailsModal.focus();
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!elements.detailsModal.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  elements.sortSelect?.addEventListener("change", (e) => {
    activeFilters.sort = (e.target as HTMLSelectElement).value;
    renderWatchlist();
  });

  elements.airingFilter?.addEventListener("change", (e) => {
    activeFilters.airingStatus = (e.target as HTMLSelectElement).value;
    renderWatchlist();
  });

  elements.dashboardRetryBtn?.addEventListener("click", () => {
    const username = readStoredValue("anilist_username");
    if (username) {
      loadAniListProfileAndWatchlist(username, true);
    } else {
      loadGuestDashboard(true);
    }
  });

  elements.refreshSyncBtn?.addEventListener("click", () => {
    const username = readStoredValue("anilist_username");
    if (username) {
      loadAniListProfileAndWatchlist(username, true);
    } else {
      loadGuestDashboard(true);
    }
  });

  elements.dashboardGuestBtn?.addEventListener("click", () => {
    writeStoredValue("mal_guest_mode", "true");
    removeStoredValue("anilist_username");
    loadGuestDashboard(true);
  });

  elements.guestSearchForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    void executeGuestSearch();
  });
  elements.offlineAnimeForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    addOfflineAnime();
  });
  document.addEventListener("click", handleDelegatedClick);
  document.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.dataset.action !== "set-progress") return;
    const value = Math.floor(Number(input.value));
    setProgress(Number(input.dataset.id), input.value.trim() === "" ? NaN : value);
  });
  document.addEventListener("keydown", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.dataset.action !== "set-progress") return;
    if (event.key === "Enter") {
      input.blur();
    } else if (event.key === "Escape") {
      const anime = animeWatchlist.find((a) => a.mal_id === Number(input.dataset.id));
      input.value = String(anime?.episodes_watched_local ?? 0);
      input.blur();
    }
  });
  document.addEventListener("focusin", (event) => {
    const input = event.target;
    if (input instanceof HTMLInputElement && input.dataset.action === "set-progress") {
      input.select();
    }
  });
}

function handleDelegatedClick(event: Event) {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest<HTMLElement>("[data-action]");
  const action = button?.dataset.action;
  if (!button || !action) return;

  const id = Number(button.dataset.id);
  const total = Number(button.dataset.total);
  switch (action) {
    case "open-details":
      openAnimeDetails(id);
      break;
    case "increase-progress":
      incrementProgress(id, total);
      break;
    case "decrease-progress":
      decrementProgress(id, total);
      break;
    case "remove-anime":
      removeAnime(id);
      break;
    case "toggle-theme":
      toggleTheme();
      break;
    case "add-search-result":
      addSearchedAnimeByIndex(Number(button.dataset.index));
      break;
  }
}

function clearLegacyStorage() {
  LEGACY_STORAGE_KEYS.forEach(removeStoredValue);
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && LEGACY_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        localStorage.removeItem(key);
      }
    }
  } catch (error) {
    console.error("Unable to clear old saved data:", error);
  }
}

function setDashboardNotice(
  message: string,
  retry = false,
  allowGuestMode = false,
) {
  const notice = elements.dashboardNotice;
  const text = elements.dashboardNoticeText;
  if (!notice || !text) return;

  text.textContent = message;
  notice.classList.toggle("hidden", !message);
  elements.dashboardRetryBtn?.classList.toggle("hidden", !retry);
  elements.dashboardGuestBtn?.classList.toggle("hidden", !allowGuestMode);
}

function closeDetailsModal() {
  elements.detailsModal?.classList.add("hidden");
  previouslyFocusedElement?.focus();
  previouslyFocusedElement = null;
}

async function executeGuestSearch() {
  const queryInput = elements.guestSearchInput as HTMLInputElement | null;
  const container = elements.searchResultsContainer;
  if (!queryInput || !container) return;

  const query = queryInput.value.trim();
  if (!query) return;

  setDashboardNotice("");
  currentSearchResults = [];
  container.innerHTML = "";
  container.classList.add("hidden");
  if (elements.guestSearchBtn) {
    (elements.guestSearchBtn as HTMLButtonElement).disabled = true;
    elements.guestSearchBtn.textContent = "Searching...";
  }
  setDashboardNotice("Searching AniList...");
  try {
    const results = await searchAnimeFromAniList(query);
    currentSearchResults = results;
    container.innerHTML = "";

    if (results.length === 0) {
      container.innerHTML = `<div class="md:col-span-2 text-center text-subtle text-sm py-6">No matching results found</div>`;
    } else {
      results.forEach((show, index) => {
        const row = document.createElement("div");
        row.className =
          "flex items-center justify-between p-2 pr-2.5 rounded-xl hover:bg-surface2 transition-colors gap-3 animate-fade-in";
        row.style.animationDelay = `${index * 40}ms`;

        const showTitle = show.title_english || show.title;
        const poster = getSafeHttpUrl(show.image_url);

        row.innerHTML = `
                    <div class="flex items-center gap-3 min-w-0">
                        ${poster ? `<img src="${escapeHtml(poster)}" class="w-9 h-[3.25rem] object-cover rounded-md ring-1 ring-line pointer-events-none flex-shrink-0" alt="">` : `<span class="w-9 h-[3.25rem] rounded-md bg-surface2 flex-shrink-0"></span>`}
                        <div class="min-w-0">
                            <div class="text-sm font-semibold truncate leading-snug">${escapeHtml(showTitle)}</div>
                            <div class="text-xs text-subtle mt-0.5">${isUpcomingAnime(show) ? `Premieres ${escapeHtml(getPremiereLabel(show))}` : escapeHtml(show.status)} · ${show.episodes_total || "?"} eps${show.season && show.season !== "TBA" ? ` · ${escapeHtml(show.season)}` : ""}</div>
                        </div>
                    </div>
                    <button type="button" data-action="add-search-result" data-index="${index}" aria-label="Add ${escapeHtml(showTitle)} to watchlist" class="btn-secondary px-3 py-1.5 text-xs flex-shrink-0">Add</button>
                `;
        container.appendChild(row);
      });
    }
    container.classList.remove("hidden");
    setDashboardNotice("");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown search error.";
    setDashboardNotice(
      `Online search is unavailable: ${message} You can still add shows manually below.`,
    );
  } finally {
    if (elements.guestSearchBtn) {
      (elements.guestSearchBtn as HTMLButtonElement).disabled = false;
      elements.guestSearchBtn.textContent = "Search";
    }
  }
}

async function loadAniListProfileAndWatchlist(username: string, forceSync = false) {
  const loadId = ++dashboardLoadId;
  const cacheKey = getAniListWatchlistCacheKey(username);
  const cached = parseStoredWatchlist(readStoredValue(cacheKey));
  animeWatchlist = cached.anime;

  writeStoredValue("anilist_username", username);
  writeStoredValue("login_notice", "");
  renderUserHeader({
    username,
    avatar: "",
    watchingCount: animeWatchlist.length,
  });
  elements.loginView?.classList.add("hidden");
  elements.guestSearchArea?.classList.add("hidden");
  elements.dashboardView?.classList.remove("hidden");
  renderWatchlist();
  startCountdownLoop();

  setDashboardNotice(
    cached.invalid
      ? "Some invalid saved shows were removed. Checking AniList for updates."
      : animeWatchlist.length > 0
        ? "Showing your saved list while checking AniList for updates."
        : "Your dashboard is ready. Connecting to AniList in the background.",
  );

  try {
    const account = await fetchAniListUserList(username);
    if (loadId !== dashboardLoadId) return;

    animeWatchlist = account.anime;
    writeStoredValue(cacheKey, JSON.stringify(animeWatchlist));
    renderUserHeader({
      username: account.user.name,
      avatar: account.user.avatar,
      watchingCount: animeWatchlist.length,
    });
    renderWatchlist();
    setDashboardNotice("");
  } catch (error: any) {
    if (loadId !== dashboardLoadId) return;
    const message =
      error?.code === "NOT_FOUND"
        ? `AniList user "${username}" wasn't found. Check the username and retry.`
        : `AniList sync failed: ${error instanceof Error ? error.message : "The public list could not be loaded."} ${animeWatchlist.length > 0 ? "The list below is from your last successful sync and may be out of date." : "Retry in a moment."}`;
    writeStoredValue("login_notice", message);
    setDashboardNotice(message, true, true);
  }
}

function getAniListWatchlistCacheKey(username: string): string {
  return `anilist_watchlist_cache:${username.trim().toLowerCase()}`;
}

async function loadGuestDashboard(forceRefresh = false) {
  const loadId = ++dashboardLoadId;
  const startingRevision = watchlistRevision;
  const savedList = readStoredValue(GUEST_WATCHLIST_KEY);
  const parsed = parseStoredWatchlist(savedList);
  animeWatchlist = parsed.anime;
  if (parsed.invalid) {
    writeStoredValue(GUEST_WATCHLIST_KEY, JSON.stringify(animeWatchlist));
  }

  renderUserHeader({
    username: "Guest Watcher",
    avatar: "",
    watchingCount: animeWatchlist.length,
  });
  elements.guestSearchArea?.classList.remove("hidden");
  elements.loginView?.classList.add("hidden");
  elements.dashboardView?.classList.remove("hidden");
  renderWatchlist();
  startCountdownLoop();

  if (parsed.invalid) {
    setDashboardNotice("Some invalid saved shows were removed.");
  } else {
    setDashboardNotice(
      forceRefresh || savedList !== null
        ? "Refreshing airing data from AniList in the background."
        : "Guest Mode is ready. Search above to add shows.",
    );
  }

  const anilistIds: number[] = [];
  const malIds: number[] = [];
  for (const anime of animeWatchlist) {
    if (Number(anime.anilist_id) > 0) anilistIds.push(Number(anime.anilist_id));
    else if (anime.mal_id > 0) malIds.push(anime.mal_id);
  }
  if (anilistIds.length === 0 && malIds.length === 0) {
    if (!parsed.invalid) {
      setDashboardNotice(
        animeWatchlist.length === 0
          ? "Your guest watchlist is empty. Search above to add shows."
          : "",
      );
    }
    return;
  }

  try {
    const liveShows = await fetchAniListMediaByIds(anilistIds, malIds);
    if (
      loadId !== dashboardLoadId ||
      watchlistRevision !== startingRevision
    ) {
      return;
    }
    const liveByAniListId = new Map(
      liveShows.map((anime) => [anime.anilist_id, anime]),
    );
    const liveByMalId = new Map(
      liveShows.filter((anime) => anime.mal_id > 0).map((anime) => [anime.mal_id, anime]),
    );
    animeWatchlist = animeWatchlist.map((savedAnime) => {
      const liveAnime =
        liveByAniListId.get(savedAnime.anilist_id) ||
        (savedAnime.mal_id > 0 ? liveByMalId.get(savedAnime.mal_id) : undefined);
      if (!liveAnime) return savedAnime;
      return {
        ...savedAnime,
        ...liveAnime,
        mal_id: savedAnime.mal_id,
        episodes_watched_mal: savedAnime.episodes_watched_local,
        episodes_watched_local: savedAnime.episodes_watched_local,
      };
    });
    writeStoredValue(GUEST_WATCHLIST_KEY, JSON.stringify(animeWatchlist));
    renderUserHeader({
      username: "Guest Watcher",
      avatar: "",
      watchingCount: animeWatchlist.length,
    });
    renderWatchlist();
    setDashboardNotice("");
  } catch (error) {
    if (loadId !== dashboardLoadId) return;
    const message =
      error instanceof Error ? error.message : "Unknown schedule error.";
    setDashboardNotice(
      `Couldn't refresh airing data from AniList: ${message} Your saved list and progress are still here.`,
    );
  }
}

function addOfflineAnime() {
  const titleInput = elements.offlineAnimeTitle as HTMLInputElement | null;
  const episodesInput = elements.offlineAnimeEpisodes as HTMLInputElement | null;
  const title = titleInput?.value.trim();
  if (!title) {
    titleInput?.focus();
    return;
  }

  const parsedEpisodes = Number(episodesInput?.value);
  const episodes = Number.isFinite(parsedEpisodes)
    ? Math.max(Math.floor(parsedEpisodes), 0)
    : 0;
  let malId = -1;
  while (animeWatchlist.some((anime) => anime.mal_id === malId)) {
    malId -= 1;
  }

  const anime = {
    mal_id: malId,
    title,
    title_english: title,
    image_url: "",
    airing: false,
    status: "Unknown",
    episodes_total: episodes,
    episodes_watched_mal: 0,
    episodes_watched_local: 0,
    score: 0,
    broadcast: null,
    synopsis: "",
    studio: "Unknown Studio",
    trailer_url: "",
    genres: [],
    season: "Added manually",
    url: "",
  };
  watchlistRevision += 1;
  animeWatchlist.unshift(anime);
  const saved = writeStoredValue(
    GUEST_WATCHLIST_KEY,
    JSON.stringify(animeWatchlist),
  );
  if (titleInput) titleInput.value = "";
  if (episodesInput) episodesInput.value = "";
  renderUserHeader({
    username: "Guest Watcher",
    avatar: "",
    watchingCount: animeWatchlist.length,
  });
  renderWatchlist();
  setDashboardNotice(
    saved
      ? ""
      : "This show was added for this session, but browser storage is unavailable.",
  );
}

function renderUserHeader({ username, avatar }: any) {
  const upcomingCount = animeWatchlist.filter(isUpcomingAnime).length;
  const watchingCount = animeWatchlist.length - upcomingCount;
  if (elements.userProfile) {
    const avatarUrl = getSafeHttpUrl(avatar);
    elements.userProfile.innerHTML = `
            ${
              avatarUrl
                ? `<img class="h-7 w-7 rounded-full bg-surface2 object-cover flex-shrink-0" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(username)} avatar">`
                : `<div class="h-7 w-7 rounded-full bg-surface2 border border-line flex items-center justify-center text-xs font-bold text-muted flex-shrink-0" aria-hidden="true">${escapeHtml(username.slice(0, 1).toUpperCase())}</div>`
            }
            <div class="min-w-0 leading-tight">
                <div class="text-sm font-semibold truncate">${escapeHtml(username)}</div>
                <div class="text-[11px] text-subtle hidden sm:block">${watchingCount} watching${upcomingCount > 0 ? ` · ${upcomingCount} upcoming` : ""}</div>
            </div>
        `;
  }
}

const JP_DAY_NAMES = ["日", "月", "火", "水", "木", "金", "土"];

function getUpcomingEpisode(anime: any, now = Date.now()): number | null {
  const upcoming = getAiringSchedule(anime).find(
    (entry) => entry.airingAt * 1000 > now,
  );
  return upcoming?.episode ?? null;
}

function getCountdownParts(diff: number) {
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff / 3_600_000) % 24),
    minutes: Math.floor((diff / 60_000) % 60),
    seconds: Math.floor((diff / 1000) % 60),
  };
}

function isAiringNow(anime: any, now = Date.now()): boolean {
  return getAiringSchedule(anime).some((entry) => {
    const time = entry.airingAt * 1000;
    return time <= now && now - time < 90 * 60 * 1000;
  });
}

function getLocalMinuteOfDay(anime: any): number {
  const next = getNextAiringForAnime(anime);
  if (!next) return Number.MAX_SAFE_INTEGER;
  const date = new Date(next);
  return date.getHours() * 60 + date.getMinutes();
}

function getShortSchedule(anime: any): string {
  if (!anime.broadcast?.day) return "";
  return `${String(anime.broadcast.day).slice(0, 3)} ${getLocalAiringTime(anime.broadcast)}`;
}

function getBehindEpisodes(anime: any): number | null {
  const releasedEpisodes = getReleasedEpisodeCount(anime);
  if (releasedEpisodes === null) return null;
  const watchedEpisodes = Number(anime.episodes_watched_local) || 0;
  return Math.max(releasedEpisodes - watchedEpisodes, 0);
}

function getBehindIndicatorData(anime: any) {
  const behindEpisodes = getBehindEpisodes(anime);
  const base = "text-xs";
  if (isUpcomingAnime(anime)) {
    return { text: "Not aired yet", className: `${base} text-subtle` };
  }
  if (behindEpisodes === null) {
    return { text: "Release count unknown", className: `${base} text-subtle` };
  }
  if (behindEpisodes <= 0) {
    return { text: "Caught up", className: `${base} text-subtle` };
  }
  return {
    text: `${behindEpisodes} new episode${behindEpisodes === 1 ? "" : "s"}`,
    className: `${base} font-semibold text-accent`,
  };
}

function updateBehindSummary(list = animeWatchlist) {
  if (!elements.totalBehindCount) return;
  const totalBehind = list.reduce(
    (sum, anime) => sum + (getBehindEpisodes(anime) ?? 0),
    0,
  );
  elements.totalBehindCount.textContent =
    totalBehind === 0
      ? "You're all caught up."
      : `${totalBehind} episode${totalBehind === 1 ? "" : "s"} waiting for you.`;
}

function updateGuestStats() {
  const statsBar = document.getElementById("guestStatsBar");
  if (!statsBar) return;

  const isGuest = readStoredValue("mal_guest_mode") === "true";
  if (!isGuest) {
    statsBar.classList.add("hidden");
    return;
  }

  statsBar.classList.remove("hidden");

  const trackedEl = document.getElementById("statTrackedCount");
  const watchedEl = document.getElementById("statWatchedCount");
  const completedEl = document.getElementById("statCompletedCount");

  if (trackedEl) trackedEl.textContent = String(animeWatchlist.length);

  const totalWatched = animeWatchlist.reduce(
    (sum, a) => sum + (a.episodes_watched_local || 0),
    0,
  );
  if (watchedEl) watchedEl.textContent = totalWatched.toLocaleString();

  const completedCount = animeWatchlist.filter((a) => {
    return a.episodes_total > 0 && a.episodes_watched_local >= a.episodes_total;
  }).length;
  if (completedEl) completedEl.textContent = String(completedCount);
}

function saveLocalWatchlistProgress(): boolean {
  if (readStoredValue("mal_guest_mode") !== "true") return true;
  return writeStoredValue(GUEST_WATCHLIST_KEY, JSON.stringify(animeWatchlist));
}

function updateProgressButtonStates(anime: any) {
  const id = String(anime.mal_id);
  const decrease = document.querySelector<HTMLButtonElement>(
    `[data-action="decrease-progress"][data-id="${id}"]`,
  );
  const increase = document.querySelector<HTMLButtonElement>(
    `[data-action="increase-progress"][data-id="${id}"]`,
  );
  if (decrease) decrease.disabled = anime.episodes_watched_local <= 0;
  if (increase) {
    increase.disabled =
      anime.episodes_total > 0 &&
      anime.episodes_watched_local >= anime.episodes_total;
  }
}

function renderCalendar() {
  const calendarGrid = elements.calendarDaysGrid;
  if (!calendarGrid) return;
  calendarGrid.innerHTML = "";

  const todayIndex = new Date().getDay();
  const weekDaysOrdered = [1, 2, 3, 4, 5, 6, 0];

  weekDaysOrdered.forEach((dayNum) => {
    const dayName = DAYS_OF_WEEK[dayNum];
    const isToday = todayIndex === dayNum;

    const airingTodayAnime = animeWatchlist
      .filter((anime) => {
        if (!anime.airing || !anime.broadcast || !anime.broadcast.day)
          return false;
        return getLocalAiringDay(anime.broadcast) === dayNum;
      })
      .sort((a, b) => getLocalMinuteOfDay(a) - getLocalMinuteOfDay(b));

    const rows =
      airingTodayAnime.length === 0
        ? `<div class="px-2 py-2 text-xs text-subtle">—</div>`
        : airingTodayAnime
            .map(
              (anime) => `
                <button type="button" aria-label="Open details for ${escapeHtml(anime.title)}" data-action="open-details" data-id="${anime.mal_id}" class="w-full text-left px-2 py-1.5 rounded-lg hover:bg-surface2 transition-colors">
                    <div class="font-mono text-[11px] ${isAiringNow(anime) ? "text-accent" : "text-subtle"}">${isAiringNow(anime) ? "On air" : escapeHtml(getLocalAiringTime(anime.broadcast))}</div>
                    <div class="text-[13px] font-medium leading-snug line-clamp-2 mt-0.5">${escapeHtml(anime.title)}</div>
                </button>`,
            )
            .join("");

    const dayColumn = document.createElement("div");
    dayColumn.className = `flex flex-col min-h-[11rem] ${isToday ? "bg-accent/[0.04]" : ""}`;
    dayColumn.innerHTML = `
            <div class="px-3.5 py-2.5 flex items-baseline gap-2 border-b ${isToday ? "border-accent" : "border-line"}">
                <span class="font-jp font-bold text-[15px] ${isToday ? "text-accent" : ""}">${JP_DAY_NAMES[dayNum]}</span>
                <span class="text-xs font-semibold ${isToday ? "text-accent" : "text-muted"}">${dayName.substring(0, 3)}</span>
                ${isToday ? `<span class="ml-auto text-[11px] font-semibold text-accent">Today</span>` : ""}
            </div>
            <div class="p-1.5 space-y-0.5">${rows}</div>
        `;
    calendarGrid.appendChild(dayColumn);
  });
}

function renderSpotlight() {
  const spotlight = document.getElementById("spotlight");
  if (!spotlight) return;

  const now = Date.now();
  const candidates = animeWatchlist
    .filter((anime) => anime.airing && anime.broadcast?.day)
    .map((anime) => ({ anime, next: getNextAiringForAnime(anime, now) }))
    .filter((entry): entry is { anime: any; next: number } => Boolean(entry.next))
    .sort((a, b) => a.next - b.next);
  const pick = candidates[0]?.anime;
  if (!pick) {
    spotlight.classList.add("hidden");
    spotlight.innerHTML = "";
    spotlight.dataset.id = "";
    return;
  }

  const banner = getSafeHttpUrl(pick.banner_image);
  const poster = getSafeHttpUrl(pick.image_url);
  const backdrop = banner || poster;
  const episode = getUpcomingEpisode(pick, now);
  const behind = getBehindEpisodes(pick) ?? 0;
  const meta = [
    getShortSchedule(pick),
    pick.studio && pick.studio !== "Unknown Studio" ? pick.studio : "",
  ].filter(Boolean);
  const segment = (id: string, unit: string) =>
    `<div><span id="${id}" class="text-4xl sm:text-5xl font-medium tracking-tight">00</span><span class="text-sm text-white/45 ml-1">${unit}</span></div>`;

  spotlight.dataset.id = String(pick.mal_id);
  spotlight.classList.remove("hidden");
  spotlight.innerHTML = `
        <div class="relative overflow-hidden rounded-2xl bg-neutral-950 text-white animate-fade-in">
            ${
              backdrop
                ? `<img src="${escapeHtml(backdrop)}" alt="" class="absolute inset-0 w-full h-full object-cover ${banner ? "opacity-55" : "opacity-35 blur-2xl scale-110"}">`
                : ""
            }
            <div class="absolute inset-0 bg-gradient-to-r from-black/90 via-black/65 to-black/10"></div>
            <div class="relative p-5 sm:p-8 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
                <div class="flex gap-5 items-end min-w-0">
                    ${
                      poster
                        ? `<button type="button" data-action="open-details" data-id="${pick.mal_id}" aria-label="Open details for ${escapeHtml(pick.title)}" class="hidden sm:block w-24 lg:w-28 flex-shrink-0 aspect-[2/3] rounded-lg overflow-hidden ring-1 ring-white/15">
                            <img src="${escapeHtml(poster)}" alt="" class="w-full h-full object-cover">
                          </button>`
                        : ""
                    }
                    <div class="min-w-0">
                        <p class="text-xs font-semibold text-white/60">
                            Up next${episode ? ` · Episode ${episode}` : ""}${pick.rewatching ? " · Rewatching" : ""}
                        </p>
                        <h2 class="font-display font-semibold text-2xl sm:text-3xl mt-2 tracking-tight leading-tight line-clamp-2 max-w-2xl">
                            <button type="button" data-action="open-details" data-id="${pick.mal_id}" class="text-left hover:underline decoration-white/30 underline-offset-4">${escapeHtml(pick.title)}</button>
                        </h2>
                        <p class="text-sm text-white/60 mt-2">
                            ${escapeHtml(meta.join(" · "))}${behind > 0 ? `<span class="text-white/30"> · </span><span class="font-semibold text-white">${behind} new to watch</span>` : ""}
                        </p>
                    </div>
                </div>
                <div class="flex-shrink-0 font-mono tabular-nums">
                    <div id="spotlight-countdown" class="flex items-baseline gap-4 sm:gap-5">
                        ${segment("spot-days", "d")}
                        ${segment("spot-hours", "h")}
                        ${segment("spot-minutes", "m")}
                        ${segment("spot-seconds", "s")}
                    </div>
                    <div id="spotlight-live" class="hidden text-3xl font-medium">On air now</div>
                </div>
            </div>
        </div>
    `;
}

function renderWatchlist() {
  renderCalendar();
  renderSpotlight();
  updateGuestStats();

  const animeGrid = elements.animeGrid;
  if (!animeGrid) return;

  let filteredList = [...animeWatchlist];

  if (activeFilters.airingStatus === "airing") {
    filteredList = filteredList.filter((a) => a.airing);
  } else if (activeFilters.airingStatus === "finished") {
    filteredList = filteredList.filter((a) => isCompletedAnime(a.status));
  } else if (activeFilters.airingStatus === "upcoming") {
    filteredList = filteredList.filter(isUpcomingAnime);
  }

  if (activeFilters.sort === "countdown") {
    const rank = (a: any) => (a.airing ? 0 : isUpcomingAnime(a) ? 1 : 2);
    const time = (a: any) =>
      (a.airing ? getNextAiringForAnime(a) : getPremiereTimestamp(a)) || Infinity;
    filteredList.sort((a, b) => {
      const rankDiff = rank(a) - rank(b);
      if (rankDiff !== 0 || rank(a) === 2) return rankDiff;
      return time(a) - time(b);
    });
  } else if (activeFilters.sort === "score") {
    filteredList.sort((a, b) => b.score - a.score);
  } else if (activeFilters.sort === "title") {
    filteredList.sort((a, b) => a.title.localeCompare(b.title));
  } else if (activeFilters.sort === "progress") {
    filteredList.sort((a, b) => {
      const behindDiff = (getBehindEpisodes(b) ?? -1) - (getBehindEpisodes(a) ?? -1);
      if (behindDiff !== 0) return behindDiff;
      const aTime = getNextAiringForAnime(a) || Infinity;
      const bTime = getNextAiringForAnime(b) || Infinity;
      return aTime - bTime;
    });
  }

  if (elements.totalAnimeCount) {
    elements.totalAnimeCount.textContent = `${filteredList.length} of ${animeWatchlist.length} shows`;
  }
  updateBehindSummary(filteredList);

  if (filteredList.length === 0) {
    animeGrid.innerHTML = "";
    const isFilteredEmpty = animeWatchlist.length > 0;
    if (elements.watchlistEmptyTitle) {
      elements.watchlistEmptyTitle.textContent = isFilteredEmpty
        ? "No matches"
        : "Your watchlist is empty";
    }
    if (elements.watchlistEmptyText) {
      elements.watchlistEmptyText.textContent = isFilteredEmpty
        ? "Try a different filter."
        : "Search above to add shows.";
    }
    elements.watchlistEmptyState?.classList.remove("hidden");
    return;
  }

  elements.watchlistEmptyState?.classList.add("hidden");
  animeGrid.innerHTML = "";

  const isGuestMode = readStoredValue("mal_guest_mode") === "true";
  const hasEditableProgress = isGuestMode;
  const now = Date.now();

  filteredList.forEach((anime, index) => {
    const card = document.createElement("article");
    card.className = "group flex flex-col animate-fade-in";
    card.style.animationDelay = `${Math.min(index, 12) * 25}ms`;

    const watched = anime.episodes_watched_local;
    const total = anime.episodes_total;
    const percentage = total > 0 ? Math.min((watched / total) * 100, 100) : 0;
    const behindIndicator = getBehindIndicatorData(anime);
    const behindCount = getBehindEpisodes(anime) ?? 0;
    const poster = getSafeHttpUrl(anime.image_url);
    const hasCountdown = anime.airing && anime.broadcast?.day;
    const upcomingEpisode = hasCountdown ? getUpcomingEpisode(anime, now) : null;
    const isUpcoming = isUpcomingAnime(anime);
    const premiereLabel = isUpcoming ? getPremiereLabel(anime) : "";
    const hasPremiereCountdown = isUpcoming && getPremiereTimestamp(anime, now) !== null;

    const metaParts = [
      hasCountdown
        ? getShortSchedule(anime)
        : isUpcoming
          ? `Premieres ${premiereLabel}`
          : anime.status,
      anime.score ? `★ ${anime.score.toFixed(1)}` : "",
    ].filter(Boolean);

    const removeButtonHtml = isGuestMode
      ? `<button type="button" aria-label="Remove ${escapeHtml(anime.title)} from watchlist" data-action="remove-anime" data-id="${anime.mal_id}" class="absolute top-2 right-2 z-10 w-7 h-7 flex items-center justify-center rounded-md bg-black/60 text-white/80 hover:bg-black/80 hover:text-white transition sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100" title="Remove">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" class="w-3.5 h-3.5" aria-hidden="true"><path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z"/></svg>
         </button>`
      : "";

    const posterStrip = isUpcoming
      ? `<div class="absolute inset-x-0 bottom-0 bg-black/70 backdrop-blur-sm px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-white pointer-events-none">
            <span class="text-white/60">Premiere</span>
            <span ${hasPremiereCountdown ? `id="countdown-timer-${anime.mal_id}" ` : ""}class="tabular-nums">${hasPremiereCountdown ? "--" : escapeHtml(premiereLabel)}</span>
         </div>`
      : hasCountdown
      ? `<div class="absolute inset-x-0 bottom-0 bg-black/70 backdrop-blur-sm px-2.5 py-1.5 flex items-center justify-between gap-2 font-mono text-[11px] text-white pointer-events-none">
            <span class="text-white/60">${upcomingEpisode ? `EP ${upcomingEpisode}` : "Next"}</span>
            <span id="countdown-timer-${anime.mal_id}" class="tabular-nums">--</span>
         </div>`
      : "";

    const controlsHtml = hasEditableProgress
      ? `<div class="flex gap-1">
            <button type="button" aria-label="Decrease ${escapeHtml(anime.title)} progress" data-action="decrease-progress" data-id="${anime.mal_id}" data-total="${total}" ${watched <= 0 ? "disabled" : ""} class="w-6 h-6 rounded-md border border-line text-muted hover:text-fg hover:bg-surface2 text-sm leading-none transition-colors disabled:opacity-40 disabled:cursor-not-allowed" title="Decrease progress">−</button>
            <button type="button" ${total > 0 && watched >= total ? "disabled" : ""} aria-label="Increase ${escapeHtml(anime.title)} progress" data-action="increase-progress" data-id="${anime.mal_id}" data-total="${total}" class="w-6 h-6 rounded-md bg-accent text-white hover:bg-accent/90 text-sm leading-none transition-colors disabled:opacity-40 disabled:cursor-not-allowed" title="Increase progress">+</button>
         </div>`
      : "";

    card.innerHTML = `
            <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-surface2 ring-1 ring-line">
                <button type="button" data-action="open-details" data-id="${anime.mal_id}" aria-label="Open details for ${escapeHtml(anime.title)}" class="absolute inset-0 h-full w-full">
                    ${poster ? `<img src="${escapeHtml(poster)}" alt="" loading="lazy" class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]">` : `<span class="flex w-full h-full items-center justify-center font-display text-4xl text-subtle">${escapeHtml(anime.title.slice(0, 1))}</span>`}
                </button>
                ${removeButtonHtml}
                <div class="absolute top-2 left-2 flex gap-1 pointer-events-none">
                    ${behindCount > 0 ? `<span class="rounded-md bg-accent text-white text-[11px] font-bold px-1.5 py-0.5">+${behindCount}</span>` : ""}
                    ${anime.rewatching ? `<span class="rounded-md bg-black/65 text-white text-[11px] font-semibold px-1.5 py-0.5">Rewatch</span>` : ""}
                    ${isUpcoming ? `<span class="rounded-md bg-black/65 text-white text-[11px] font-semibold px-1.5 py-0.5">${anime.planned ? "Planned · " : ""}Upcoming</span>` : ""}
                </div>
                ${posterStrip}
            </div>
            <div class="pt-3 flex-1 flex flex-col">
                <h3 class="text-sm font-semibold leading-snug line-clamp-2 min-h-[2.5rem]">
                    <button type="button" data-action="open-details" data-id="${anime.mal_id}" class="text-left hover:text-accent transition-colors" title="${escapeHtml(anime.title)}">${escapeHtml(anime.title)}</button>
                </h3>
                <p class="text-xs text-muted mt-1 truncate">${escapeHtml(metaParts.join(" · "))}</p>
                <div class="mt-auto pt-2.5">
                    <div class="flex items-center gap-2.5">
                        <div class="flex-1 h-[3px] rounded-full bg-line overflow-hidden">
                            <div id="progress-bar-${anime.mal_id}" class="h-full rounded-full bg-accent transition-[width] duration-300" style="width: ${percentage}%"></div>
                        </div>
                        <span class="font-mono text-[11px] text-subtle tabular-nums flex items-center">${
                          hasEditableProgress
                            ? `<input id="progress-text-${anime.mal_id}" type="number" inputmode="numeric" min="0" ${total > 0 ? `max="${total}"` : ""} value="${watched}" data-action="set-progress" data-id="${anime.mal_id}" aria-label="Episodes watched of ${escapeHtml(anime.title)}" title="Type the number of episodes you've watched" class="progress-input w-[4.5ch] min-w-[2.5rem] mr-0.5 bg-transparent text-right text-fg rounded px-1 py-0.5 -my-0.5 border border-dashed border-line hover:border-subtle focus:border-solid focus:border-accent focus:outline-none focus:bg-surface cursor-text">`
                            : `<span id="progress-text-${anime.mal_id}" class="text-fg">${watched}</span>`
                        }/${total > 0 ? total : "?"}</span>
                    </div>
                    <div class="mt-1.5 flex items-center justify-between gap-2 min-h-[1.5rem]">
                        <span id="behind-text-${anime.mal_id}" class="${behindIndicator.className}">${behindIndicator.text}</span>
                        ${controlsHtml}
                    </div>
                </div>
            </div>
        `;
    animeGrid.appendChild(card);
  });
  updateAllTimers();
}

function startCountdownLoop() {
  if (activeTimerInterval) clearInterval(activeTimerInterval);
  activeTimerInterval = setInterval(updateAllTimers, 1000);
}

function updateSpotlightTimer(now: number) {
  const spotlight = document.getElementById("spotlight");
  const id = Number(spotlight?.dataset.id);
  if (!spotlight || !id) return;
  const anime = animeWatchlist.find((a) => a.mal_id === id);
  if (!anime) return;

  const live = isAiringNow(anime, now);
  const next = getNextAiringForAnime(anime, now);
  document.getElementById("spotlight-countdown")?.classList.toggle("hidden", live || !next);
  document.getElementById("spotlight-live")?.classList.toggle("hidden", !live);
  if (live || !next) return;

  const parts = getCountdownParts(Math.max(next - now, 0));
  const set = (elId: string, value: number) => {
    const el = document.getElementById(elId);
    if (el) el.textContent = String(value).padStart(2, "0");
  };
  set("spot-days", parts.days);
  set("spot-hours", parts.hours);
  set("spot-minutes", parts.minutes);
  set("spot-seconds", parts.seconds);
}

function updateAllTimers() {
  const now = Date.now();
  updateSpotlightTimer(now);
  animeWatchlist.forEach((anime) => {
    const upcoming = isUpcomingAnime(anime);
    if (!upcoming && (!anime.airing || !anime.broadcast || !anime.broadcast.day)) return;
    const timerEl = document.getElementById(`countdown-timer-${anime.mal_id}`);
    if (!timerEl) return;

    const nextAiringEpoch = upcoming
      ? getPremiereTimestamp(anime, now)
      : getNextAiringForAnime(anime, now);
    if (upcoming && !nextAiringEpoch) {
      timerEl.textContent = getPremiereLabel(anime);
      return;
    }
    if (!nextAiringEpoch) {
      timerEl.textContent = "TBA";
      return;
    }

    const diff = nextAiringEpoch - now;
    if (isAiringNow(anime, now) || diff <= 0) {
      timerEl.innerHTML = `<span class="text-[#ff6b92] font-semibold">On air</span>`;
      return;
    }

    const { days, hours, minutes, seconds } = getCountdownParts(diff);
    const pad = (n: number) => n.toString().padStart(2, "0");
    timerEl.textContent =
      days > 0
        ? `${days}d ${pad(hours)}h ${pad(minutes)}m`
        : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  });
}

function toggleTheme() {
  const dark = !document.documentElement.classList.contains("dark");
  applyTheme(dark);
  writeStoredValue("theme", dark ? "dark" : "light");
}

function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#0c0c0e" : "#f6f5f2");
}

export function incrementProgress(malId: number, totalEpisodes: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;
  setProgress(
    malId,
    getUpdatedProgress(Number(anime.episodes_watched_local) || 0, 1, totalEpisodes),
  );
}

export function decrementProgress(malId: number, totalEpisodes: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;
  setProgress(
    malId,
    getUpdatedProgress(Number(anime.episodes_watched_local) || 0, -1, totalEpisodes),
  );
}

/** Sets watched episodes directly (guest mode), clamped to 0..total. */
export function setProgress(malId: number, value: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;

  const totalEpisodes = Number(anime.episodes_total) || 0;
  const currentWatched = getUpdatedProgress(
    Number.isFinite(value) ? value : Number(anime.episodes_watched_local) || 0,
    0,
    totalEpisodes,
  );

  anime.episodes_watched_local = currentWatched;
  anime.episodes_watched_mal = currentWatched;
  const saved = saveLocalWatchlistProgress();
  watchlistRevision += 1;

  const textEl = document.getElementById(`progress-text-${malId}`);
  if (textEl instanceof HTMLInputElement) textEl.value = String(currentWatched);
  else if (textEl) textEl.textContent = String(currentWatched);

  const barEl = document.getElementById(`progress-bar-${malId}`);
  if (barEl) {
    const percentage =
      totalEpisodes > 0 ? Math.min((currentWatched / totalEpisodes) * 100, 100) : 0;
    barEl.style.width = `${percentage}%`;
  }

  const indicatorEl = document.getElementById(`behind-text-${malId}`);
  if (indicatorEl) {
    const indicator = getBehindIndicatorData(anime);
    indicatorEl.className = indicator.className;
    indicatorEl.textContent = indicator.text;
  }
  updateProgressButtonStates(anime);
  updateBehindSummary();
  updateGuestStats();
  showMiniToast(
    saved
      ? `Watched ${currentWatched} episode${currentWatched === 1 ? "" : "s"}`
      : "Progress changed but couldn't be saved in this browser.",
  );
}

export function addSearchedAnimeByIndex(index: number) {
  const show = currentSearchResults[index];
  if (!show || !Number.isInteger(show.mal_id) || show.mal_id === 0) return;

  const alreadyExists = animeWatchlist.some((a) => a.mal_id === show.mal_id);
  if (alreadyExists) {
    showMiniToast("Anime is already in your watchlist!");
    return;
  }

  const newAnime = {
    ...show,
    episodes_watched_mal: 0,
    episodes_watched_local: 0,
  };

  animeWatchlist.unshift(newAnime);
  watchlistRevision += 1;
  const saved = writeStoredValue(
    GUEST_WATCHLIST_KEY,
    JSON.stringify(animeWatchlist),
  );

  if (elements.guestSearchInput)
    (elements.guestSearchInput as HTMLInputElement).value = "";
  if (elements.searchResultsContainer) {
    elements.searchResultsContainer.innerHTML = "";
    elements.searchResultsContainer.classList.add("hidden");
  }

  renderUserHeader({
    username: "Guest Watcher",
    avatar: "",
    watchingCount: animeWatchlist.length,
  });

  renderWatchlist();
  showMiniToast(
    saved
      ? `Added "${newAnime.title}"!`
      : "Added for this session, but couldn't save to this browser.",
  );
}

export function removeAnime(malId: number) {
  animeWatchlist = animeWatchlist.filter((a) => a.mal_id !== malId);
  watchlistRevision += 1;
  const saved = writeStoredValue(
    GUEST_WATCHLIST_KEY,
    JSON.stringify(animeWatchlist),
  );

  renderUserHeader({
    username: "Guest Watcher",
    avatar: "",
    watchingCount: animeWatchlist.length,
  });

  renderWatchlist();
  showMiniToast(
    saved
      ? "Anime removed from watchlist."
      : "Anime removed for this session, but couldn't save to this browser.",
  );
}

function showMiniToast(message: string) {
  const toast = document.createElement("div");
  toast.className =
    "fixed bottom-6 left-1/2 -translate-x-1/2 z-50 bg-fg text-canvas text-sm font-medium py-2.5 px-4 rounded-lg shadow-lg transition-all duration-200 translate-y-10 opacity-0";
  toast.setAttribute("role", "status");
  toast.textContent = message;
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.classList.remove("translate-y-10", "opacity-0");
  }, 10);

  setTimeout(() => {
    toast.classList.add("translate-y-10", "opacity-0");
    setTimeout(() => toast.remove(), 300);
  }, 2500);
}

function getSafeHttpUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, window.location.origin);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

export function openAnimeDetails(malId: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;

  if (elements.detailsModal?.classList.contains("hidden")) {
    previouslyFocusedElement =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }
  if (elements.modalPoster) {
    const poster = elements.modalPoster as HTMLImageElement;
    const posterUrl = getSafeHttpUrl(anime.image_url);
    poster.classList.toggle("hidden", !posterUrl);
    if (posterUrl) poster.src = posterUrl;
    else poster.removeAttribute("src");
    poster.alt = posterUrl ? `${anime.title} poster` : "";
    document.getElementById("modalPosterFallback")?.classList.toggle("hidden", Boolean(posterUrl));
  }
  const bannerImg = document.getElementById("modalBannerImg") as HTMLImageElement | null;
  if (bannerImg) {
    const bannerUrl = getSafeHttpUrl(anime.banner_image) || getSafeHttpUrl(anime.image_url);
    bannerImg.classList.toggle("hidden", !bannerUrl);
    bannerImg.classList.toggle("blur-xl", !getSafeHttpUrl(anime.banner_image));
    bannerImg.classList.toggle("scale-110", !getSafeHttpUrl(anime.banner_image));
    if (bannerUrl) bannerImg.src = bannerUrl;
    else bannerImg.removeAttribute("src");
  }
  if (elements.modalTitle) {
    elements.modalTitle.textContent = anime.title;
  }
  if (elements.modalTitleEnglish) {
    elements.modalTitleEnglish.textContent =
      anime.title_english !== anime.title ? anime.title_english : "";
  }
  if (elements.modalScore) {
    elements.modalScore.textContent = anime.score
      ? anime.score.toFixed(1)
      : "N/A";
  }
  if (elements.modalBroadcast) {
    elements.modalBroadcast.textContent = isUpcomingAnime(anime)
      ? `Premieres ${getPremiereLabel(anime)}`
      : anime.broadcast?.string || "TBA";
  }
  if (elements.modalStudio) {
    elements.modalStudio.textContent = anime.studio;
  }
  if (elements.modalEpisodes) {
    elements.modalEpisodes.textContent = `${anime.episodes_total || "∞"} episodes`;
  }
  if (elements.modalSeason) {
    elements.modalSeason.textContent = anime.season;
  }
  if (elements.modalSynopsis) {
    elements.modalSynopsis.textContent =
      anime.synopsis || "No synopsis available.";
  }

  if (elements.modalStatusBadge) {
    elements.modalStatusBadge.textContent = isUpcomingAnime(anime)
      ? "Not yet aired"
      : anime.status;
    elements.modalStatusBadge.className = anime.airing
      ? "font-semibold text-positive"
      : "font-semibold text-muted";
  }

  if (elements.modalGenres) {
    elements.modalGenres.innerHTML = "";
    if (anime.genres && anime.genres.length > 0) {
      anime.genres.forEach((genre: any) => {
        const span = document.createElement("span");
        span.className =
          "text-xs bg-surface2 text-muted px-2.5 py-1 rounded-md";
        span.textContent = genre.name || genre;
        elements.modalGenres?.appendChild(span);
      });
    } else {
      elements.modalGenres.innerHTML = `<span class="text-xs text-subtle">No genres listed</span>`;
    }
  }
  if (elements.modalTrailerBtn) {
    const btn = elements.modalTrailerBtn as HTMLAnchorElement;
    const trailerUrl = getSafeHttpUrl(anime.trailer_url);
    if (trailerUrl) {
      btn.href = trailerUrl;
      btn.style.display = "inline-flex";
    } else {
      btn.style.display = "none";
    }
  }

  if (elements.modalMalLink) {
    const link = elements.modalMalLink as HTMLAnchorElement;
    const animeUrl = getSafeHttpUrl(anime.url);
    if (animeUrl) {
      link.href = animeUrl;
      link.textContent = animeUrl.includes("anilist.co")
        ? "AniList Page"
        : "MyAnimeList Page";
      link.style.display = "inline-flex";
    } else {
      link.style.display = "none";
    }
  }
  const watchLink = document.getElementById("modalWatchLink") as HTMLAnchorElement | null;
  if (watchLink) {
    watchLink.href = `https://www.miruro.tv/search?query=${encodeURIComponent(anime.title)}`;
    watchLink.setAttribute("aria-label", `Watch ${anime.title} on Miruro (opens in a new tab)`);
  }
  elements.detailsModal?.classList.remove("hidden");
  elements.closeModalBtn?.focus();
}
