import { DAY_MAP_JST } from "./constants";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ANILIST_MEDIA_QUERY = `
query ($idMal: Int) {
    Media(idMal: $idMal, type: ANIME) {
        id
        idMal
        status
        episodes
        nextAiringEpisode {
            airingAt
            episode
            timeUntilAiring
        }
        title {
            romaji
            english
            native
        }
        siteUrl
    }
}
`;

// FIXED: Added nextAiringEpisode query parameters to calculate dynamic local countdowns
const ANILIST_SEARCH_QUERY = `
query ($search: String) {
    Page(perPage: 6) {
        media(search: $search, type: ANIME) {
            id
            idMal
            title {
                romaji
                english
                native
            }
            status
            episodes
            coverImage {
                large
            }
            genres
            season
            seasonYear
            studios {
                nodes {
                    name
                }
            }
            siteUrl
            description
            trailer {
                id
                site
            }
            nextAiringEpisode {
                airingAt
                episode
            }
        }
    }
}
`;

export async function fetchWithRetry(
  url: string,
  options: {
    retries?: number;
    retryDelayMs?: number;
    retryStatuses?: number[];
    timeoutMs?: number;
  } = {},
): Promise<Response> {
  const {
    retries = 3,
    retryDelayMs = 1200,
    retryStatuses = [429, 503, 504],
    timeoutMs = 8000,
  } = options;
  let lastResponse: Response | null = null;

  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () =>
        controller.abort(
          new DOMException(
            `Request timed out after ${timeoutMs} ms.`,
            "TimeoutError",
          ),
        ),
      timeoutMs,
    );
    let response: Response;
    try {
      response = await fetch(url, { signal: controller.signal });
    } catch (error) {
      clearTimeout(timeout);
      if (attempt >= retries || controller.signal.aborted) {
        throw error;
      }
      await delay(retryDelayMs * attempt);
      continue;
    }
    clearTimeout(timeout);
    if (response.ok || !retryStatuses.includes(response.status)) return response;
    lastResponse = response;
    if (attempt < retries) await delay(retryDelayMs * attempt);
  }
  if (!lastResponse) throw new Error("Fetch failed completely");
  return lastResponse;
}

export async function fetchGraphqlWithRetry(
  url: string,
  body: any,
  options: {
    retries?: number;
    retryDelayMs?: number;
    retryStatuses?: number[];
    timeoutMs?: number;
  } = {},
): Promise<Response> {
  const {
    retries = 3,
    retryDelayMs = 1200,
    retryStatuses = [429, 503, 504],
    timeoutMs = 8000,
  } = options;

  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(
      () =>
        controller.abort(
          new DOMException(
            `Request timed out after ${timeoutMs} ms.`,
            "TimeoutError",
          ),
        ),
      timeoutMs,
    );
    let response: Response;
    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timeout);
      if (attempt >= retries || controller.signal.aborted) {
        throw error;
      }
      await delay(retryDelayMs * attempt);
      continue;
    }
    clearTimeout(timeout);
    if (response.ok || !retryStatuses.includes(response.status)) return response;
    if (attempt < retries) await delay(retryDelayMs * attempt);
  }
  throw new Error("GraphQL fetch failed");
}

export function escapeHtml(str: string | null | undefined): string {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function resolveStudioName(show: any): string {
  if (show.studios?.length) {
    return show.studios.map((s: any) => s.name).join(", ");
  }
  if (typeof show.studio === "string" && show.studio) {
    return show.studio;
  }
  return "Unknown Studio";
}

export function normalizeAnimeStatus(
  status: string | undefined,
  fallbackAiring = false,
): string {
  if (
    status === "RELEASING" ||
    status === "Airing" ||
    status === "Currently Airing"
  )
    return "Currently Airing";
  if (
    status === "FINISHED" ||
    status === "Finished" ||
    status === "Finished Airing"
  )
    return "Finished Airing";
  if (status === "NOT_YET_RELEASED" || status === "Not yet aired") return "TBA";
  if (status === "CANCELLED" || status === "Cancelled") return "Cancelled";
  if (typeof status === "string" && status) return status;
  return fallbackAiring ? "Currently Airing" : "Unknown";
}

export function isCompletedAnime(status: string | undefined): boolean {
  return Boolean(status) && normalizeAnimeStatus(status) === "Finished Airing";
}

export function getUpdatedProgress(
  currentProgress: number,
  change: number,
  totalEpisodes: number,
): number {
  const current = Number.isFinite(currentProgress)
    ? Math.max(Math.floor(currentProgress), 0)
    : 0;
  const increment = Number.isFinite(change) ? Math.trunc(change) : 0;
  const updated = Math.max(current + increment, 0);
  const total =
    Number.isFinite(totalEpisodes) && totalEpisodes > 0
      ? Math.floor(totalEpisodes)
      : Number.POSITIVE_INFINITY;
  return Math.min(updated, total);
}

export function buildBroadcastFromAiringAt(airingAt: number) {
  const airingDate = new Date(airingAt * 1000);
  const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localDay = airingDate.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: localTimeZone,
  });
  const localTime = airingDate.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: localTimeZone,
  });
  const jstDay = airingDate.toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: "Asia/Tokyo",
  });
  const jstTime = airingDate.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    hourCycle: "h23",
    timeZone: "Asia/Tokyo",
  });

  return {
    airingAt,
    day: localDay,
    time: localTime,
    timezone: localTimeZone,
    sourceDay: jstDay,
    sourceTime: jstTime,
    sourceTimezone: "Asia/Tokyo",
    string: `${localDay}s at ${localTime}`,
    sourceString: `${jstDay}s at ${jstTime} (JST)`,
  };
}

export async function fetchAniListMediaByMalId(malId: number) {
  const response = await fetchGraphqlWithRetry(
    "https://graphql.anilist.co",
    {
      query: ANILIST_MEDIA_QUERY,
      variables: { idMal: malId },
    },
    { retries: 3, retryDelayMs: 1000 },
  );

  if (!response.ok) {
    throw new Error(
      `AniList lookup failed (${response.status}) for MAL id ${malId}.`,
    );
  }

  const json = await response.json();
  return json.data?.Media || null;
}

export async function fetchAniListScheduleMap(malIds: number[]) {
  const scheduleMap: Record<number, any> = {};
  const uniqueIds = [...new Set(malIds)].filter((id) => id > 0);

  if (uniqueIds.length === 0) return scheduleMap;

  const mediaList: any[] = [];
  const chunkSize = 40; // Safely batch 40 anime into a SINGLE request

  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);

    try {
      const response = await fetchGraphqlWithRetry(
        "https://graphql.anilist.co",
        {
          query: `
            query ($idMalIn: [Int]) {
                Page(perPage: 50) {
                    media(idMal_in: $idMalIn, type: ANIME) {
                        id
                        idMal
                        status
                        episodes
                        nextAiringEpisode {
                            airingAt
                            episode
                            timeUntilAiring
                        }
                        title {
                            romaji
                            english
                            native
                        }
                        siteUrl
                    }
                }
            }
          `,
          variables: { idMalIn: chunk },
        },
        { retries: 3, retryDelayMs: 2000 },
      );

      if (response.ok) {
        const json = await response.json();
        const fetchedMedia = json.data?.Page?.media || [];
        mediaList.push(...fetchedMedia);
      }
    } catch (error) {
      console.warn("AniList batch lookup failed.", error);
    }

    // 1-second delay between chunks just to be ultra-safe
    if (i + chunkSize < uniqueIds.length) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  mediaList.forEach((media) => {
    if (!media) return;
    const airingEpisode = media.nextAiringEpisode || null;
    scheduleMap[media.idMal] = {
      mal_id: media.idMal,
      status: normalizeAnimeStatus(media.status, Boolean(airingEpisode)),
      airing: media.status === "RELEASING" || Boolean(airingEpisode),
      broadcast: airingEpisode
        ? buildBroadcastFromAiringAt(airingEpisode.airingAt)
        : null,
      next_airing_episode: airingEpisode?.episode || null,
      next_airing_at: airingEpisode?.airingAt || null,
      score: 0,
      episodes: media.episodes || 0,
      url: media.siteUrl || `https://anilist.co/anime/${media.id}`,
      title:
        media.title?.english ||
        media.title?.romaji ||
        media.title?.native ||
        "",
    };
  });

  return scheduleMap;
}

export function getUtcFromJst(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): number {
  const pad = (n: number) => String(n).padStart(2, "0");
  return new Date(
    `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+09:00`,
  ).getTime();
}

export function getJstComponents(date: Date = new Date()) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
    hourCycle: "h23",
  });
  const parts = dtf.formatToParts(date);
  const value = (type: string) => {
    const part = parts.find((p) => p.type === type);
    return part ? parseInt(part.value, 10) : 0;
  };

  const weekdayStr = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    weekday: "long",
  })
    .format(date)
    .toLowerCase();

  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
    dayOfWeek: DAY_MAP_JST[weekdayStr],
  };
}

export function getJstOccurrenceUtc(
  broadcast: any,
  options: { next?: boolean; ignoreAiringAt?: boolean } = {},
): number | null {
  const { next = false, ignoreAiringAt = false } = options;

  if (!ignoreAiringAt && broadcast?.airingAt) {
    return broadcast.airingAt * 1000;
  }

  if (!broadcast) return null;

  const legacySource = /^([a-z]+)s?\s+at\s+(\d{1,2}:\d{2})(?:\s+\(JST\))?$/i.exec(
    broadcast.sourceString || "",
  );
  const scheduleDay =
    broadcast.sourceDay || legacySource?.[1] || broadcast.day;
  const scheduleTime =
    broadcast.sourceTime || legacySource?.[2] || broadcast.time;
  if (
    typeof scheduleDay !== "string" ||
    typeof scheduleTime !== "string" ||
    !scheduleDay ||
    !scheduleTime
  ) {
    return null;
  }

  const targetDay = DAY_MAP_JST[scheduleDay.toLowerCase()];
  if (targetDay === undefined) return null;

  const [targetHours, targetMinutes] = scheduleTime.split(":").map(Number);
  if (
    !Number.isInteger(targetHours) ||
    !Number.isInteger(targetMinutes) ||
    targetHours < 0 ||
    targetHours > 23 ||
    targetMinutes < 0 ||
    targetMinutes > 59
  ) {
    return null;
  }
  const jst = getJstComponents();

  let daysAhead = targetDay - jst.dayOfWeek;
  if (daysAhead < 0) daysAhead += 7;

  if (next) {
    if (daysAhead === 0) {
      const currentMinutes = jst.hour * 60 + jst.minute;
      const targetTotalMinutes = targetHours * 60 + targetMinutes;
      if (currentMinutes >= targetTotalMinutes) {
        daysAhead = 7;
      }
    }
  }

  const anchorUtc = getUtcFromJst(jst.year, jst.month, jst.day, 0, 0);
  const targetAnchor = new Date(anchorUtc + daysAhead * 86400000);
  const targetJst = getJstComponents(targetAnchor);

  return getUtcFromJst(
    targetJst.year,
    targetJst.month,
    targetJst.day,
    targetHours,
    targetMinutes,
  );
}

export function parseMalXml(xml: string): {
  username: string;
  anime: any[];
} {
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) {
    throw new Error("The selected file isn't valid MyAnimeList XML.");
  }

  const readText = (parent: Document | Element, tagName: string) =>
    parent.getElementsByTagName(tagName)[0]?.textContent?.trim() || "";
  const username = readText(document, "user_name");
  const anime = Array.from(document.getElementsByTagName("anime"))
    .filter((entry) => readText(entry, "my_status") === "1")
    .flatMap((entry) => {
      const malId = Number(readText(entry, "series_animedb_id"));
      const title = readText(entry, "series_title");
      if (!Number.isInteger(malId) || malId <= 0 || !title) return [];

      const episodeCount = Number(readText(entry, "series_episodes"));
      const episodesWatched = Number(readText(entry, "my_watched_episodes"));
      const score = Number(readText(entry, "my_score"));

      return [
        {
          anime: {
            mal_id: malId,
            title,
            title_english: title,
            images: { webp: { image_url: "" } },
            status: "Unknown",
            episodes:
              Number.isInteger(episodeCount) && episodeCount > 0
                ? episodeCount
                : 0,
            score: Number.isFinite(score) && score >= 0 ? score : 0,
            url: `https://myanimelist.net/anime/${malId}`,
          },
          episodes_watched:
            Number.isInteger(episodesWatched) && episodesWatched >= 0
              ? episodesWatched
              : 0,
          score: Number.isFinite(score) && score >= 0 ? score : 0,
        },
      ];
    });

  if (anime.length === 0) {
    throw new Error(
      "No valid Currently Watching entries were found in this MAL export.",
    );
  }

  return { username, anime };
}

export async function fetchUserWatchingListFromJikan(
  username: string,
): Promise<any[]> {
  const encodedUsername = encodeURIComponent(username);
  const allItems: any[] = [];

  for (let page = 1; ; page += 1) {
    let animeListRes: Response;
    try {
      animeListRes = await fetchWithRetry(
        `https://api.jikan.moe/v4/users/${encodedUsername}/animelist?status=watching&limit=100&page=${page}`,
        { retries: 1, retryDelayMs: 500, timeoutMs: 6000 },
      );
    } catch (cause) {
      const error: any = new Error(
        "MyAnimeList is temporarily unavailable.",
        { cause },
      );
      error.code = "TEMPORARY_UNAVAILABLE";
      throw error;
    }
    if (!animeListRes.ok) {
      const error: any = new Error(
        `MyAnimeList list request failed (${animeListRes.status}).`,
      );
      error.code =
        animeListRes.status === 404
          ? "NOT_FOUND"
          : animeListRes.status >= 500 || animeListRes.status === 429
            ? "TEMPORARY_UNAVAILABLE"
            : "REQUEST_FAILED";
      throw error;
    }

    const animeListJson = await animeListRes.json();
    if (!Array.isArray(animeListJson?.data)) {
      throw new Error("MyAnimeList returned an invalid watchlist response.");
    }
    allItems.push(...animeListJson.data);

    if (
      !animeListJson.pagination?.has_next_page ||
      animeListJson.data.length === 0
    ) {
      break;
    }
  }

  return allItems;
}

export async function fetchUserWatchingList(username: string): Promise<any[]> {
  return fetchUserWatchingListFromJikan(username);
}

export async function fetchLiveWeeklySchedule(): Promise<any[]> {
  const scheduleRes = await fetchWithRetry(
    "https://api.jikan.moe/v4/schedules?limit=100",
    { retries: 2, retryDelayMs: 500, timeoutMs: 6000 },
  );
  if (!scheduleRes.ok) {
    throw new Error(`Live schedule request failed (${scheduleRes.status}).`);
  }
  const scheduleJson = await scheduleRes.json();
  if (!Array.isArray(scheduleJson?.data)) {
    throw new Error("Jikan returned an invalid schedule response.");
  }
  return mapJikanShowsToWatchlist(scheduleJson.data);
}

export function mapJikanShowsToWatchlist(rawShows: any[]): any[] {
  return rawShows.map((show) => {
    const cachedProgress = getLocalProgress(show.mal_id, 0);
    return {
      mal_id: show.mal_id,
      title: show.title,
      title_english: show.title_english || show.title,
      image_url:
        show.images?.webp?.large_image_url ||
        show.images?.webp?.image_url ||
        "https://placehold.co/300x450?text=Poster",
      airing: normalizeAnimeStatus(show.status) === "Currently Airing",
      status: normalizeAnimeStatus(show.status),
      episodes_total: show.episodes || 0,
      episodes_watched_mal: 0,
      episodes_watched_local: cachedProgress,
      score: show.score || 0,
      broadcast: show.broadcast,
      next_airing_episode: null,
      next_airing_at: null,
      synopsis: show.synopsis || "No description available.",
      studio: resolveStudioName(show),
      trailer_url: show.trailer?.url || "",
      genres: show.genres || [],
      season: show.season
        ? `${show.season.charAt(0).toUpperCase() + show.season.slice(1)} ${show.year || ""}`
        : "Airing",
      url: show.url,
    };
  });
}

// FIXED: Maps nextAiringEpisode from the Graphql payload to construct exact broadcast countdowns
export async function searchAnimeFromAniList(query: string): Promise<any[]> {
  const response = await fetchGraphqlWithRetry(
    "https://graphql.anilist.co",
    {
      query: ANILIST_SEARCH_QUERY,
      variables: { search: query },
    },
    { retries: 2, retryDelayMs: 500, timeoutMs: 6000 },
  );

  if (!response.ok) {
    throw new Error(`AniList Search failed with status ${response.status}`);
  }

  const json = await response.json();
  const results = json.data?.Page?.media || [];

  return results.filter((item: any) => Number.isInteger(item.idMal) && item.idMal > 0).map((item: any) => {
    // Dynamic countdown data extraction
    const airingEpisode = item.nextAiringEpisode || null;
    const broadcast = airingEpisode
      ? buildBroadcastFromAiringAt(airingEpisode.airingAt)
      : null;

    return {
      mal_id: item.idMal,
      title: item.title.english || item.title.romaji || item.title.native,
      title_english: item.title.english || item.title.romaji,
      images: {
        webp: {
          large_image_url: item.coverImage.large,
          image_url: item.coverImage.large,
        },
      },
      status: item.status,
      episodes: item.episodes,
      score: 0,
      broadcast: broadcast,
      next_airing_episode: airingEpisode?.episode || null,
      next_airing_at: airingEpisode?.airingAt || null,
      synopsis: item.description,
      studios: item.studios?.nodes,
      trailer: {
        url:
          item.trailer?.site === "youtube"
            ? `https://www.youtube.com/watch?v=${item.trailer.id}`
            : "",
      },
      genres: item.genres?.map((g: string) => ({ name: g })) || [],
      season: item.season,
      year: item.seasonYear,
      url: item.siteUrl,
    };
  });
}

export function getLocalProgress(malId: number, fallbackVal: number): number {
  const cacheKey = "local_progress_cache";
  try {
    const cache = JSON.parse(readStoredValue(cacheKey) || "{}");
    if (
      cache &&
      typeof cache === "object" &&
      !Array.isArray(cache) &&
      Number.isFinite(cache[malId]) &&
      cache[malId] >= 0
    ) {
      return cache[malId];
    }
  } catch (e) {
    console.error("Local storage progress retrieval failed:", e);
  }
  return fallbackVal;
}

export function setLocalProgress(malId: number, progressVal: number): boolean {
  const cacheKey = "local_progress_cache";
  try {
    let cache: Record<string, number>;
    try {
      const parsed = JSON.parse(readStoredValue(cacheKey) || "{}");
      cache =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? parsed
          : {};
    } catch {
      console.warn("Invalid local progress cache was replaced.");
      cache = {};
    }
    cache[malId] = progressVal;
    return writeStoredValue(cacheKey, JSON.stringify(cache));
  } catch (e) {
    console.error("Local storage progress save failed:", e);
    return false;
  }
}

export function readStoredValue(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.error(`Unable to read local storage key "${key}":`, error);
    return null;
  }
}

export function writeStoredValue(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (error) {
    console.error(`Unable to save local storage key "${key}":`, error);
    return false;
  }
}

export function removeStoredValue(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.error(`Unable to remove local storage key "${key}":`, error);
  }
}

export function parseStoredWatchlist(raw: string | null): {
  anime: any[];
  invalid: boolean;
} {
  if (raw === null) return { anime: [], invalid: false };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { anime: [], invalid: true };

    let invalid = false;
    const anime = parsed.flatMap((item) => {
      if (
        !item ||
        typeof item !== "object" ||
        !Number.isInteger(item.mal_id) ||
        item.mal_id <= 0 ||
        typeof item.title !== "string" ||
        !item.title.trim()
      ) {
        invalid = true;
        return [];
      }

      const numberOrZero = (value: unknown) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0
          ? value
          : 0;
      const stringOr = (value: unknown, fallback = "") =>
        typeof value === "string" ? value : fallback;
      const safeItem = {
        ...item,
        title_english: stringOr(item.title_english, item.title),
        image_url: stringOr(item.image_url),
        status: stringOr(item.status, "Unknown"),
        airing:
          typeof item.airing === "boolean"
            ? item.airing
            : normalizeAnimeStatus(item.status) === "Currently Airing",
        episodes_total: numberOrZero(item.episodes_total),
        episodes_watched_mal: numberOrZero(item.episodes_watched_mal),
        episodes_watched_local: numberOrZero(item.episodes_watched_local),
        score: numberOrZero(item.score),
        broadcast:
          item.broadcast &&
          typeof item.broadcast === "object" &&
          !Array.isArray(item.broadcast)
            ? item.broadcast
            : null,
        genres: Array.isArray(item.genres) ? item.genres : [],
        synopsis: stringOr(item.synopsis),
        studio: stringOr(item.studio, "Unknown Studio"),
        trailer_url: stringOr(item.trailer_url),
        season: stringOr(item.season),
        url: stringOr(item.url),
      };
      if (
        safeItem.title_english !== item.title_english ||
        safeItem.image_url !== item.image_url ||
        safeItem.status !== item.status ||
        safeItem.airing !== item.airing ||
        safeItem.episodes_total !== item.episodes_total ||
        safeItem.episodes_watched_mal !== item.episodes_watched_mal ||
        safeItem.episodes_watched_local !== item.episodes_watched_local ||
        safeItem.score !== item.score ||
        safeItem.broadcast !== item.broadcast ||
        safeItem.genres !== item.genres ||
        safeItem.synopsis !== item.synopsis ||
        safeItem.studio !== item.studio ||
        safeItem.trailer_url !== item.trailer_url ||
        safeItem.season !== item.season ||
        safeItem.url !== item.url
      ) {
        invalid = true;
      }
      return [safeItem];
    });
    return { anime, invalid };
  } catch (error) {
    console.error("Saved guest watchlist could not be parsed:", error);
    return { anime: [], invalid: true };
  }
}

export function getNextAiringTimestamp(broadcast: any): number | null {
  if (broadcast?.airingAt && broadcast.airingAt * 1000 > Date.now()) {
    return broadcast.airingAt * 1000;
  }
  return getJstOccurrenceUtc(broadcast, { next: true, ignoreAiringAt: true });
}

export function getLocalAiringDay(broadcast: any): number | null {
  if (broadcast?.airingAt) {
    return new Date(broadcast.airingAt * 1000).getDay();
  }
  const targetUtcEpoch = getJstOccurrenceUtc(broadcast);
  if (targetUtcEpoch == null) return null;
  return new Date(targetUtcEpoch).getDay();
}

export function getLocalAiringTime(broadcast: any): string {
  if (broadcast?.airingAt) {
    return new Date(broadcast.airingAt * 1000).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  if (!broadcast || !broadcast.day || !broadcast.time) return "TBA";
  const targetUtcEpoch = getJstOccurrenceUtc(broadcast);
  if (targetUtcEpoch == null) return broadcast.time;
  return new Date(targetUtcEpoch).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
