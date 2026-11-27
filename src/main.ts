import {
  fetchAniListUserList,
  fetchAniListScheduleMap,
  normalizeAnimeStatus,
  resolveStudioName,
  fetchLiveWeeklySchedule,
  searchAnimeFromAniList,
  getLocalProgress,
  setLocalProgress,
  getNextAiringTimestamp,
  getLocalAiringDay,
  getLocalAiringTime,
  getReleasedEpisodeCount,
  escapeHtml,
  readStoredValue,
  writeStoredValue,
  removeStoredValue,
  parseStoredWatchlist,
  parseMalXml,
  isCompletedAnime,
  getUpdatedProgress,
} from "./api";
import { DAYS_OF_WEEK } from "./constants";

const GUEST_WATCHLIST_KEY = "guest_watchlist_data";
const ANILIST_SYNC_RETRY_COOLDOWN_MS = 15 * 60 * 1000;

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
    dashboardImportBtn: document.getElementById("dashboardImportBtn"),
    malImportForm: document.getElementById("malImportForm"),
    malImportFile: document.getElementById("malImportFile"),
    malImportNotice: document.getElementById("malImportNotice"),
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
  const timezoneStr = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (elements.currentTimeZone) {
    elements.currentTimeZone.textContent = `🌐 ${timezoneStr}`;
  }

  const savedUsername = readStoredValue("anilist_username");
  const importedUsername = readStoredValue("mal_import_username");
  const guestMode = readStoredValue("mal_guest_mode") === "true";

  if (savedUsername) {
    loadAniListProfileAndWatchlist(savedUsername);
  } else if (importedUsername) {
    loadImportedMalWatchlist(importedUsername);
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
      removeStoredValue("mal_import_username");
      removeStoredValue("mal_guest_mode");
      removeStoredValue("login_notice");
      loadAniListProfileAndWatchlist(inputVal);
    }
  });

  elements.malImportForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    const fileInput = elements.malImportFile as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (file) void importMalXml(file);
  });

  elements.demoBtn?.addEventListener("click", () => {
    writeStoredValue("mal_guest_mode", "true");
    removeStoredValue("anilist_username");
    removeStoredValue("mal_import_username");
    loadGuestDashboard(true);
  });

  elements.logoutBtn?.addEventListener("click", () => {
    dashboardLoadId += 1;
    removeStoredValue("anilist_username");
    removeStoredValue("mal_import_username");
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
    } else if (readStoredValue("mal_guest_mode") === "true") {
      loadGuestDashboard(true);
    } else {
      setDashboardNotice("Imported MAL data is stored locally; re-import an XML file to replace it.");
    }
  });

  elements.dashboardGuestBtn?.addEventListener("click", () => {
    writeStoredValue("mal_guest_mode", "true");
    removeStoredValue("anilist_username");
    removeStoredValue("mal_import_username");
    loadGuestDashboard(true);
  });

  elements.dashboardImportBtn?.addEventListener("click", () => {
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".xml,application/xml,text/xml";
    fileInput.addEventListener("change", () => {
      const file = fileInput.files?.[0];
      if (file) void importMalXml(file);
    });
    fileInput.click();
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
    case "add-search-result":
      addSearchedAnimeByIndex(Number(button.dataset.index));
      break;
  }
}

function setDashboardNotice(
  message: string,
  retry = false,
  allowGuestMode = false,
  allowImport = false,
) {
  const notice = elements.dashboardNotice;
  const text = elements.dashboardNoticeText;
  if (!notice || !text) return;

  text.textContent = message;
  notice.classList.toggle("hidden", !message);
  elements.dashboardRetryBtn?.classList.toggle("hidden", !retry);
  elements.dashboardGuestBtn?.classList.toggle("hidden", !allowGuestMode);
  elements.dashboardImportBtn?.classList.toggle("hidden", !allowImport);
}

function setMalImportNotice(message: string) {
  if (elements.malImportNotice) {
    elements.malImportNotice.textContent = message;
  }
}

async function importMalXml(file: File) {
  try {
    const imported = parseMalXml(await file.text());
    const username =
      imported.username ||
      (elements.usernameInput as HTMLInputElement | null)?.value.trim() ||
      "Imported MAL list";
    dashboardLoadId += 1;
    let scheduleMap: Record<number, any> = {};
    let enrichmentWarning = "";
    try {
      scheduleMap = await fetchAniListScheduleMap(
        imported.anime.map((item) => item.anime.mal_id),
      );
    } catch (error) {
      console.error("MAL XML enrichment through AniList failed:", error);
      enrichmentWarning =
        " AniList enrichment is unavailable right now; imported titles and progress are still available.";
    }
    animeWatchlist = createMalWatchlist(imported.anime, scheduleMap);
    writeStoredValue("mal_import_username", username);
    removeStoredValue("anilist_username");
    removeStoredValue("mal_guest_mode");
    renderUserHeader({
      username,
      avatar: "",
      watchingCount: animeWatchlist.length,
    });
    elements.loginView?.classList.add("hidden");
    elements.guestSearchArea?.classList.add("hidden");
    elements.dashboardView?.classList.remove("hidden");
    const cacheSaved = writeStoredValue(
      getMalImportCacheKey(username),
      JSON.stringify(animeWatchlist),
    );
    setMalImportNotice("");
    setDashboardNotice(
      cacheSaved
        ? `Imported your MAL list and enriched available metadata through AniList.${enrichmentWarning}`
        : `Imported your MAL list for this session, but browser storage is unavailable so it won't persist after reload.${enrichmentWarning}`,
      false,
    );
    renderWatchlist();
    startCountdownLoop();
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "The MAL export couldn't be read.";
    setMalImportNotice(message);
  }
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
      container.innerHTML = `<div class="col-span-2 text-center text-slate-500 text-xs py-4">No matching results found</div>`;
    } else {
      results.forEach((show, index) => {
        const row = document.createElement("div");
        row.className =
          "flex items-center justify-between p-3 bg-slate-900 border border-darkBorder rounded-xl gap-3";

        const showTitle = show.title_english || show.title;
        const poster = getSafeHttpUrl(show.image_url);

        row.innerHTML = `
                    <div class="flex items-center gap-3 min-w-0">
                        ${poster ? `<img src="${escapeHtml(poster)}" class="w-8 h-11 object-cover rounded pointer-events-none" alt="">` : `<span class="w-8 h-11 rounded bg-slate-800 flex-shrink-0"></span>`}
                        <div class="min-w-0">
                            <div class="text-xs font-bold text-white truncate leading-snug">${escapeHtml(showTitle)}</div>
                            <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(show.status)} · ${show.episodes_total || "Unknown"} ep</div>
                        </div>
                    </div>
                    <button type="button" data-action="add-search-result" data-index="${index}" aria-label="Add ${escapeHtml(showTitle)} to watchlist" class="bg-brand-500 hover:bg-brand-600 px-3.5 py-1.5 rounded-lg text-[10px] font-black transition-all flex-shrink-0 text-white">Add</button>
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

  const failureTimestamp = Number(
    readStoredValue(getAniListSyncFailureKey(username)),
  );
  const failureIsRecent =
    Number.isFinite(failureTimestamp) &&
    failureTimestamp > 0 &&
    Date.now() - failureTimestamp < ANILIST_SYNC_RETRY_COOLDOWN_MS;
  if (failureIsRecent && !forceSync) {
    setDashboardNotice(
      "AniList sync recently failed. Showing your saved list; retry or import a MAL XML export.",
      true,
      false,
      true,
    );
    return;
  }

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

    removeStoredValue(getAniListSyncFailureKey(username));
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
        : `AniList sync failed: ${error instanceof Error ? error.message : "The public list could not be loaded."} Your saved list remains available; retry later or import a MAL XML export.`;
    writeStoredValue(getAniListSyncFailureKey(username), String(Date.now()));
    writeStoredValue("login_notice", message);
    setDashboardNotice(message, true, true, true);
  }
}

function getAniListWatchlistCacheKey(username: string): string {
  return `anilist_watchlist_cache:${username.trim().toLowerCase()}`;
}

function getAniListSyncFailureKey(username: string): string {
  return `anilist_sync_failure:${username.trim().toLowerCase()}`;
}

function getMalImportCacheKey(username: string): string {
  return `mal_import_watchlist_cache:${username.trim().toLowerCase()}`;
}

function loadImportedMalWatchlist(username: string) {
  const parsed = parseStoredWatchlist(
    readStoredValue(getMalImportCacheKey(username)),
  );
  animeWatchlist = parsed.anime;
  renderUserHeader({
    username: `${username} (MAL import)`,
    avatar: "",
    watchingCount: animeWatchlist.length,
  });
  elements.loginView?.classList.add("hidden");
  elements.guestSearchArea?.classList.add("hidden");
  elements.dashboardView?.classList.remove("hidden");
  setDashboardNotice(
    parsed.invalid
      ? "Some invalid imported shows were removed. Re-import the MAL XML file to refresh your list."
      : "Showing your imported MAL list. Re-import the XML file to update it.",
  );
  renderWatchlist();
  startCountdownLoop();
}

function createMalWatchlist(
  malList: any[],
  scheduleMap: Record<number, any> = {},
): any[] {
  return malList
    .filter((item) => item?.anime && Number.isInteger(item.anime.mal_id))
    .map((item) => {
      const baseAnime = item.anime;
      const scheduledShow = scheduleMap[baseAnime.mal_id];
      const status = normalizeAnimeStatus(
        scheduledShow?.status || baseAnime.status,
        Boolean(scheduledShow?.broadcast || baseAnime.broadcast),
      );
      return {
        mal_id: baseAnime.mal_id,
        title: baseAnime.title || `Anime ${baseAnime.mal_id}`,
        title_english: baseAnime.title_english || baseAnime.title,
        anilist_id: scheduledShow?.anilist_id || null,
        image_url:
          scheduledShow?.image_url ||
          baseAnime.images?.webp?.large_image_url ||
          baseAnime.images?.webp?.image_url ||
          "",
        airing: status === "Currently Airing",
        status,
        episodes_total:
          baseAnime.episodes || scheduledShow?.episodes_total || 0,
        episodes_watched_mal: item.episodes_watched || 0,
        episodes_watched_local: getLocalProgress(
          baseAnime.mal_id,
          item.episodes_watched || 0,
        ),
        score: scheduledShow?.score || baseAnime.score || item.score || 0,
        broadcast: scheduledShow?.broadcast || baseAnime.broadcast || null,
        synopsis: scheduledShow?.synopsis || baseAnime.synopsis || "",
        studio: scheduledShow
          ? resolveStudioName(scheduledShow)
          : "Unknown Studio",
        trailer_url: scheduledShow?.trailer_url || "",
        genres: scheduledShow?.genres || [],
        season: scheduledShow?.season || (baseAnime.season
          ? `${baseAnime.season.charAt(0).toUpperCase() + baseAnime.season.slice(1)} ${baseAnime.year || ""}`
          : "TBA"),
        url: scheduledShow?.url || baseAnime.url || "",
        next_airing_episode: scheduledShow?.next_airing_episode || null,
        next_airing_at: scheduledShow?.next_airing_at || null,
      };
    });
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
        ? "Refreshing live AniList schedules in the background."
        : "Guest Mode is ready. Loading an optional live schedule in the background.",
    );
  }

  try {
    const rawSchedule = await fetchLiveWeeklySchedule();
    if (
      loadId !== dashboardLoadId ||
      watchlistRevision !== startingRevision
    ) {
      return;
    }
    if (animeWatchlist.length === 0) {
      animeWatchlist = rawSchedule.slice(0, 4);
    } else {
      const liveById = new Map(
        rawSchedule.map((anime) => [anime.mal_id, anime]),
      );
      animeWatchlist = animeWatchlist.map((savedAnime) => {
        const liveAnime = liveById.get(savedAnime.mal_id);
        if (!liveAnime) return savedAnime;
        return {
          ...savedAnime,
          ...liveAnime,
          episodes_watched_mal: savedAnime.episodes_watched_mal,
          episodes_watched_local: savedAnime.episodes_watched_local,
        };
      });
    }
    writeStoredValue(GUEST_WATCHLIST_KEY, JSON.stringify(animeWatchlist));
    renderUserHeader({
      username: "Guest Watcher",
      avatar: "",
      watchingCount: animeWatchlist.length,
    });
    renderWatchlist();
    setDashboardNotice(
      animeWatchlist.length === 0
        ? "No live shows were returned. Add shows manually or search online."
        : "",
    );
  } catch (error) {
    if (loadId !== dashboardLoadId) return;
    const message =
      error instanceof Error ? error.message : "Unknown schedule error.";
    setDashboardNotice(
      `Live schedule unavailable: ${message} You can still add shows manually or try online search.`,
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

function renderUserHeader({ username, avatar, watchingCount }: any) {
  if (elements.userProfile) {
    const avatarUrl = getSafeHttpUrl(avatar);
    elements.userProfile.innerHTML = `
            ${
              avatarUrl
                ? `<img class="h-9 w-9 rounded-full ring-2 ring-brand-500 bg-slate-900 object-cover" src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(username)} avatar">`
                : `<div class="h-9 w-9 rounded-full ring-2 ring-brand-500 bg-slate-900 flex items-center justify-center text-xs font-black text-brand-400" aria-hidden="true">${escapeHtml(username.slice(0, 1).toUpperCase())}</div>`
            }
            <div class="hidden sm:block">
                <div class="text-sm font-extrabold text-white leading-none">${escapeHtml(username)}</div>
                <div class="text-[10px] text-slate-400 mt-0.5">${watchingCount} Currently Tracking</div>
            </div>
        `;
  }
}

function getReleasedEpisodes(anime: any): number {
  return getReleasedEpisodeCount(anime);
}

function getBehindEpisodes(anime: any): number {
  const watchedEpisodes = Number(anime.episodes_watched_local) || 0;
  const releasedEpisodes = getReleasedEpisodes(anime);
  return Math.max(releasedEpisodes - watchedEpisodes, 0);
}

function getBehindIndicatorData(anime: any) {
  const behindEpisodes = getBehindEpisodes(anime);
  if (behindEpisodes <= 0) {
    return {
      text: "✅ Up to date",
      className: "text-[10px] font-extrabold text-emerald-400",
    };
  }
  return {
    text: `⚠️ ${behindEpisodes} ep behind`,
    className: "text-[10px] font-extrabold text-rose-400",
  };
}

function updateBehindSummary(list = animeWatchlist) {
  if (!elements.totalBehindCount) return;
  const totalBehind = list.reduce(
    (sum, anime) => sum + getBehindEpisodes(anime),
    0,
  );
  elements.totalBehindCount.textContent = `Behind by ${totalBehind} episode${totalBehind === 1 ? "" : "s"}`;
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
  if (watchedEl) watchedEl.textContent = String(totalWatched);

  const completedCount = animeWatchlist.filter((a) => {
    return a.episodes_total > 0 && a.episodes_watched_local >= a.episodes_total;
  }).length;
  if (completedEl) completedEl.textContent = String(completedCount);
}

function saveLocalWatchlistProgress(): boolean {
  let saved = true;
  if (readStoredValue("mal_guest_mode") === "true") {
    saved =
      writeStoredValue(GUEST_WATCHLIST_KEY, JSON.stringify(animeWatchlist)) &&
      saved;
  }
  const importedUsername = readStoredValue("mal_import_username");
  if (importedUsername) {
    saved =
      writeStoredValue(
        getMalImportCacheKey(importedUsername),
        JSON.stringify(animeWatchlist),
      ) && saved;
  }
  return saved;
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

    const airingTodayAnime = animeWatchlist.filter((anime) => {
      if (!anime.airing || !anime.broadcast || !anime.broadcast.day)
        return false;
      const calculatedLocalDay = getLocalAiringDay(anime.broadcast);
      return calculatedLocalDay === dayNum;
    });

    const dayCard = document.createElement("div");
    const bgStyles = isToday
      ? "border-brand-500/40 bg-gradient-to-b from-brand-500/10 to-darkCard"
      : "border-darkBorder bg-darkCard/10";

    let animeRowsHtml = "";
    if (airingTodayAnime.length === 0) {
      animeRowsHtml = `<div class="text-[10px] text-slate-500 italic py-2">Nothing airing</div>`;
    } else {
      airingTodayAnime.forEach((anime) => {
        const localTimeStr = getLocalAiringTime(anime.broadcast);
        animeRowsHtml += `
                    <button type="button" aria-label="Open details for ${escapeHtml(anime.title)}" data-action="open-details" data-id="${anime.mal_id}" class="w-full text-left p-2 rounded-xl bg-darkBg/60 border border-darkBorder hover:border-brand-500 hover:bg-brand-500/5 transition-all flex items-center gap-2 mt-2 group">
                                    ${getSafeHttpUrl(anime.image_url) ? `<img src="${escapeHtml(getSafeHttpUrl(anime.image_url))}" class="w-7 h-9 rounded object-cover flex-shrink-0" alt="">` : `<span class="w-7 h-9 rounded bg-slate-800 flex-shrink-0"></span>`}
                        <div class="min-w-0">
                            <div class="text-[11px] font-bold text-slate-200 truncate leading-snug group-hover:text-brand-400 transition-colors">
                                ${escapeHtml(anime.title)}
                            </div>
                            <div class="text-[9px] text-cyan-400 mt-0.5">⏰ ${escapeHtml(localTimeStr)}</div>
                        </div>
                    </button>
                `;
      });
    }

    dayCard.className = `p-4 rounded-2xl border ${bgStyles} flex flex-col justify-between transition-all`;
    dayCard.innerHTML = `
            <div>
                <div class="flex items-center justify-between">
                    <span class="text-xs font-extrabold uppercase tracking-wider ${isToday ? "text-brand-400" : "text-slate-400"}">${dayName.substring(0, 3)}</span>
                    ${isToday ? `<span class="text-[9px] bg-brand-500 text-white px-2 py-0.5 rounded-full font-black uppercase">Today</span>` : ""}
                </div>
                <div class="mt-2">${animeRowsHtml}</div>
            </div>
        `;
    calendarGrid.appendChild(dayCard);
  });
}

function renderWatchlist() {
  renderCalendar();
  updateGuestStats();

  const animeGrid = elements.animeGrid;
  if (!animeGrid) return;

  let filteredList = [...animeWatchlist];

  if (activeFilters.airingStatus === "airing") {
    filteredList = filteredList.filter((a) => a.airing);
  } else if (activeFilters.airingStatus === "finished") {
    filteredList = filteredList.filter((a) => isCompletedAnime(a.status));
  }

  if (activeFilters.sort === "countdown") {
    filteredList.sort((a, b) => {
      if (!a.airing && b.airing) return 1;
      if (a.airing && !b.airing) return -1;
      if (!a.airing && !b.airing) return 0;
      const aTime = getNextAiringTimestamp(a.broadcast) || Infinity;
      const bTime = getNextAiringTimestamp(b.broadcast) || Infinity;
      return aTime - bTime;
    });
  } else if (activeFilters.sort === "score") {
    filteredList.sort((a, b) => b.score - a.score);
  } else if (activeFilters.sort === "title") {
    filteredList.sort((a, b) => a.title.localeCompare(b.title));
  } else if (activeFilters.sort === "progress") {
    filteredList.sort((a, b) => {
      const behindDiff = getBehindEpisodes(b) - getBehindEpisodes(a);
      if (behindDiff !== 0) return behindDiff;
      const aTime = getNextAiringTimestamp(a.broadcast) || Infinity;
      const bTime = getNextAiringTimestamp(b.broadcast) || Infinity;
      return aTime - bTime;
    });
  }

  if (elements.totalAnimeCount) {
    elements.totalAnimeCount.textContent = `${filteredList.length} of ${animeWatchlist.length} anime matched`;
  }
  updateBehindSummary(filteredList);

  if (filteredList.length === 0) {
    animeGrid.innerHTML = "";
    const isFilteredEmpty = animeWatchlist.length > 0;
    if (elements.watchlistEmptyTitle) {
      elements.watchlistEmptyTitle.textContent = isFilteredEmpty
        ? "No matches found"
        : "Your watchlist is empty";
    }
    if (elements.watchlistEmptyText) {
      elements.watchlistEmptyText.textContent = isFilteredEmpty
        ? "Try resetting your filters or search the database to add shows."
        : "Search the database to add shows to your watchlist.";
    }
    elements.watchlistEmptyState?.classList.remove("hidden");
    return;
  }

  elements.watchlistEmptyState?.classList.add("hidden");
  animeGrid.innerHTML = "";

  const isGuestMode = readStoredValue("mal_guest_mode") === "true";
  const hasEditableProgress =
    isGuestMode || Boolean(readStoredValue("mal_import_username"));

  filteredList.forEach((anime) => {
    const card = document.createElement("div");
    card.className =
      "flex flex-col rounded-2xl border border-darkBorder bg-darkCard/50 backdrop-blur-md overflow-hidden hover:border-brand-500/30 hover:shadow-lg transition-all duration-300 relative group";

    const watched = anime.episodes_watched_local;
    const total = anime.episodes_total;
    const percentage = total > 0 ? Math.min((watched / total) * 100, 100) : 0;
    const behindIndicator = getBehindIndicatorData(anime);

    const hasBroadcast =
      anime.broadcast &&
      anime.broadcast.string &&
      !anime.broadcast.string.toLowerCase().includes("tba");
    const broadcastHtml = hasBroadcast
      ? `<div class="text-[11px] text-cyan-400 font-bold mt-1.5 flex items-center gap-1">📅 <span>${escapeHtml(anime.broadcast.string)}</span></div>`
      : "";

    const totalText = total > 0 ? `${total} ep` : "? ep";

    let middleBoxHtml = "";
    if (anime.airing && anime.broadcast?.day) {
      middleBoxHtml = `
                <div class="mt-3 p-3 bg-darkBg/60 border border-darkBorder rounded-xl min-h-[3.75rem] flex flex-col justify-center">
                    <span class="text-[9px] text-slate-500 uppercase tracking-wider font-extrabold">Next Episode</span>
                    <div id="countdown-timer-${anime.mal_id}" class="text-xs font-black text-white tracking-wide mt-0.5">Calculating...</div>
                </div>
            `;
    } else {
      const genresHtml =
        anime.genres && anime.genres.length > 0
          ? `<div class="flex flex-wrap gap-1 mt-1">${anime.genres
              .slice(0, 2)
              .map(
                (g: any) =>
                  `<span class="text-[9px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-md font-semibold">${escapeHtml(g.name || g)}</span>`,
              )
              .join("")}</div>`
          : "";
      const studioText =
        anime.studio && anime.studio !== "Unknown Studio"
          ? escapeHtml(anime.studio)
          : "TBA";

      middleBoxHtml = `
                <div class="mt-3 p-3 bg-darkBg/30 border border-darkBorder/60 rounded-xl min-h-[3.75rem] flex flex-col justify-center">
                    <span class="text-[9px] text-slate-500 uppercase tracking-wider font-extrabold">Studio</span>
                    <div class="text-xs font-extrabold text-slate-300 truncate">🎬 ${studioText}</div>
                    ${genresHtml}
                </div>
            `;
    }

    const removeButtonHtml = isGuestMode
      ? `      <button type="button" aria-label="Remove ${escapeHtml(anime.title)} from watchlist" data-action="remove-anime" data-id="${anime.mal_id}" class="absolute top-3 right-3 p-2 bg-slate-950/80 hover:bg-rose-600 hover:text-white text-rose-400 rounded-md transition-all z-10" title="Remove from Watchlist">
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" class="w-3.5 h-3.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                </svg>
               </button>`
      : "";

    let progressControlsHtml = "";
    if (hasEditableProgress) {
      progressControlsHtml = `
                <div class="flex items-center justify-between gap-2 bg-slate-900/40 p-2 rounded-xl border border-darkBorder/40">
                    <div class="text-xs font-bold text-slate-400 px-1">
                        Watched: <span id="progress-text-${anime.mal_id}" class="text-white font-extrabold">${watched}</span> / ${totalText}
                    </div>
                    <div class="flex gap-1.5">
                        <button type="button" aria-label="Decrease ${escapeHtml(anime.title)} progress" data-action="decrease-progress" data-id="${anime.mal_id}" data-total="${total}" ${watched <= 0 ? "disabled" : ""} class="w-8 h-8 bg-slate-800 hover:bg-slate-700 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-slate-300 rounded-lg font-black text-xs transition-all flex items-center justify-center shadow-md" title="Decrease Progress">
                            <span>-1</span>
                        </button>
                        <button type="button" ${total > 0 && watched >= total ? "disabled" : ""} aria-label="Increase ${escapeHtml(anime.title)} progress" data-action="increase-progress" data-id="${anime.mal_id}" data-total="${total}" class="w-8 h-8 bg-brand-500 hover:bg-brand-600 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-black text-xs transition-all flex items-center justify-center shadow-md shadow-brand-500/10" title="Increase Progress">
                            <span>+1</span>
                        </button>
                    </div>
                </div>
            `;
    } else {
      progressControlsHtml = `
                <div class="flex items-center justify-between text-xs font-bold text-slate-400 px-1">
                    <span>Watched: <span id="progress-text-${anime.mal_id}" class="text-white font-extrabold">${watched}</span> / ${totalText}</span>
                </div>
            `;
    }

    card.innerHTML = `
            <div class="h-40 relative overflow-hidden bg-slate-950">
                <button type="button" data-action="open-details" data-id="${anime.mal_id}" aria-label="Open details for ${escapeHtml(anime.title)}" class="absolute inset-0 h-full w-full border-0 bg-transparent p-0">
                    ${getSafeHttpUrl(anime.image_url) ? `<img src="${escapeHtml(getSafeHttpUrl(anime.image_url))}" alt="" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300">` : `<span class="block w-full h-full bg-slate-900"></span>`}
                </button>
                <div class="absolute inset-0 bg-gradient-to-t from-darkCard via-transparent to-transparent pointer-events-none"></div>
                ${removeButtonHtml}
                <div class="absolute top-3 left-3 flex flex-wrap gap-1.5 pointer-events-none">
                    <span class="text-[9px] font-black px-2.5 py-1 rounded-md tracking-wider uppercase ${anime.airing ? "bg-emerald-500 text-white" : "bg-slate-700 text-slate-300"}">
                        ${escapeHtml(anime.airing ? "AIRING" : anime.status)}
                    </span>
                    ${
                      anime.score
                        ? `
                        <span class="text-[9px] font-black px-2.5 py-1 rounded-md tracking-wider bg-yellow-500 text-slate-950">
                            ⭐ ${anime.score.toFixed(1)}
                        </span>
                    `
                        : ""
                    }
                </div>
            </div>
            <div class="p-4 flex-1 flex flex-col justify-between">
                <div>
                    <h3 class="font-extrabold text-sm text-slate-100 line-clamp-1">
                        <button type="button" data-action="open-details" data-id="${anime.mal_id}" class="text-left hover:text-brand-400" title="${escapeHtml(anime.title)}">${escapeHtml(anime.title)}</button>
                    </h3>
                    ${broadcastHtml}
                    ${middleBoxHtml}
                </div>
                <div class="mt-3 border-t border-darkBorder/40 pt-3 space-y-2">
                    ${progressControlsHtml}
                    <div class="w-full bg-slate-900 rounded-full h-1 border border-darkBorder overflow-hidden">
                        <div id="progress-bar-${anime.mal_id}" class="bg-gradient-to-r from-brand-500 to-cyan-500 h-1 rounded-full" style="width: ${percentage}%"></div>
                    </div>
                    <div id="behind-text-${anime.mal_id}" class="${behindIndicator.className}">${behindIndicator.text}</div>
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

function updateAllTimers() {
  animeWatchlist.forEach((anime) => {
    if (!anime.airing || !anime.broadcast || !anime.broadcast.day) return;
    const timerEl = document.getElementById(`countdown-timer-${anime.mal_id}`);
    if (!timerEl) return;

    const nextAiringEpoch = getNextAiringTimestamp(anime.broadcast);
    if (!nextAiringEpoch) {
      timerEl.textContent = "Schedule Pending...";
      return;
    }

    const now = Date.now();
    const lastAiringAt = Number(anime.next_airing_at) * 1000;
    if (
      lastAiringAt > 0 &&
      now >= lastAiringAt &&
      now - lastAiringAt < 90 * 60 * 1000
    ) {
      timerEl.innerHTML = `<span class="text-emerald-400">Airing Now</span>`;
      return;
    }

    const diff = nextAiringEpoch - now;
    if (diff <= 0) {
      timerEl.innerHTML = `<span class="text-emerald-400">Airing Now</span>`;
    } else {
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / 1000 / 60) % 60);
      const seconds = Math.floor((diff / 1000) % 60);

      let formatted = "";
      if (days > 0) formatted += `${days}d `;
      formatted += `${hours.toString().padStart(2, "0")}h ${minutes.toString().padStart(2, "0")}m ${seconds.toString().padStart(2, "0")}s`;
      timerEl.textContent = formatted;
    }
  });
}

export function incrementProgress(malId: number, totalEpisodes: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;

  const currentWatched = getUpdatedProgress(
    getLocalProgress(malId, anime.episodes_watched_mal),
    1,
    totalEpisodes,
  );

  anime.episodes_watched_local = currentWatched;
  let saved = setLocalProgress(malId, currentWatched);

  saved = saveLocalWatchlistProgress() && saved;
  watchlistRevision += 1;

  const textEl = document.getElementById(`progress-text-${malId}`);
  const barEl = document.getElementById(`progress-bar-${malId}`);

  if (textEl) textEl.textContent = String(currentWatched);
  if (barEl) {
    const percentage =
      totalEpisodes > 0
        ? Math.min((currentWatched / totalEpisodes) * 100, 100)
        : 0;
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
      ? `Watched ep ${currentWatched}`
      : "Progress changed but couldn't be saved in this browser.",
  );
}

export function decrementProgress(malId: number, totalEpisodes: number) {
  const anime = animeWatchlist.find((a) => a.mal_id === malId);
  if (!anime) return;

  const currentWatched = getUpdatedProgress(
    getLocalProgress(malId, anime.episodes_watched_mal),
    -1,
    totalEpisodes,
  );

  anime.episodes_watched_local = currentWatched;
  let saved = setLocalProgress(malId, currentWatched);

  saved = saveLocalWatchlistProgress() && saved;
  watchlistRevision += 1;

  const textEl = document.getElementById(`progress-text-${malId}`);
  const barEl = document.getElementById(`progress-bar-${malId}`);

  if (textEl) textEl.textContent = String(currentWatched);
  if (barEl) {
    const percentage =
      totalEpisodes > 0
        ? Math.min((currentWatched / totalEpisodes) * 100, 100)
        : 0;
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
      ? `Watched ep ${currentWatched}`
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
    episodes_watched_local: getLocalProgress(show.mal_id, 0),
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
    "fixed bottom-5 right-5 bg-gradient-to-r from-brand-600 to-indigo-600 text-white font-semibold text-xs py-3 px-5 rounded-xl shadow-2xl z-50 border border-brand-500/30 transition-all duration-300 transform translate-y-10 opacity-0";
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
  if (elements.modalTitle) {
    elements.modalTitle.textContent = anime.title;
  }
  if (elements.modalTitleEnglish) {
    elements.modalTitleEnglish.textContent =
      anime.title_english !== anime.title ? anime.title_english : "";
  }
  if (elements.modalScore) {
    elements.modalScore.textContent = anime.score
      ? anime.score.toFixed(2)
      : "N/A";
  }
  if (elements.modalBroadcast) {
    elements.modalBroadcast.textContent = anime.broadcast?.string || "TBA";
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
    elements.modalStatusBadge.textContent = anime.status;
    if (anime.airing) {
      elements.modalStatusBadge.className =
        "inline-block text-[9px] font-black px-2.5 py-1 rounded-full mb-3 bg-emerald-500 text-white";
    } else {
      elements.modalStatusBadge.className =
        "inline-block text-[9px] font-black px-2.5 py-1 rounded-full mb-3 bg-slate-700 text-slate-300";
    }
  }

  if (elements.modalGenres) {
    elements.modalGenres.innerHTML = "";
    if (anime.genres && anime.genres.length > 0) {
      anime.genres.forEach((genre: any) => {
        const span = document.createElement("span");
        span.className =
          "text-[10px] bg-slate-800 text-slate-300 px-2 py-1 rounded-lg font-semibold border border-darkBorder";
        span.textContent = genre.name || genre;
        elements.modalGenres?.appendChild(span);
      });
    } else {
      elements.modalGenres.innerHTML = `<span class="text-xs text-slate-500">No genres listed</span>`;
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
  elements.detailsModal?.classList.remove("hidden");
  elements.closeModalBtn?.focus();
}
