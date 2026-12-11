import { DAY_MAP_JST } from "./constants";

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ANILIST_URL = "https://graphql.anilist.co";
const ANILIST_SEARCH_QUERY = `
query ($search: String) {
    Page(perPage: 6) {
        media(search: $search, type: ANIME) {
            id
            idMal
            averageScore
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
            startDate {
                year
                month
                day
            }
            studios {
                nodes {
                    name
                }
            }
            siteUrl
            description(asHtml: false)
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

const ANILIST_MEDIA_FIELDS = `
    id
    idMal
    status
    episodes
    averageScore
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
    coverImage {
        extraLarge
        large
    }
    bannerImage
    genres
    season
    seasonYear
    startDate {
        year
        month
        day
    }
    studios {
        nodes {
            name
        }
    }
    siteUrl
    description(asHtml: false)
    trailer {
        id
        site
    }
    airingSchedule(notYetAired: true, perPage: 25) {
        nodes {
            airingAt
            episode
        }
    }
`;

const ANILIST_USER_LIST_QUERY = `
query ($name: String) {
    User(name: $name) {
        name
        avatar {
            large
        }
    }
    MediaListCollection(userName: $name, type: ANIME, status_in: [CURRENT, REPEATING, PLANNING]) {
        lists {
            entries {
                status
                progress
                score(format: POINT_10)
                media {
                    ${ANILIST_MEDIA_FIELDS}
                }
            }
        }
    }
}
`;

async function queryAniList(query: string, variables?: Record<string, unknown>) {
  const response = await fetchGraphqlWithRetry(
    ANILIST_URL,
    { query, variables },
    { retries: 3, retryDelayMs: 1000, timeoutMs: 8000 },
  );
  if (!response.ok) {
    throw new Error(`AniList request failed (${response.status}).`);
  }

  const json = await response.json();
  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(
      json.errors
        .map((error: { message?: string }) => error.message || "Unknown error")
        .join("; "),
    );
  }
  return json.data;
}

function stripHtml(value: unknown): string {
  return typeof value === "string"
    ? value.replace(/<[^>]*>/g, "").trim()
    : "";
}

function getAniListInternalId(media: any): number {
  return Number.isInteger(media?.idMal) && media.idMal > 0
    ? media.idMal
    : Number.isInteger(media?.id) && media.id > 0
      ? -media.id
      : 0;
}

function parseAiringSchedule(media: any): { airingAt: number; episode: number }[] {
  const nodes = Array.isArray(media?.airingSchedule?.nodes)
    ? media.airingSchedule.nodes
    : [];
  const schedule = nodes
    .filter(
      (node: any) =>
        Number.isFinite(node?.airingAt) && Number.isInteger(node?.episode),
    )
    .map((node: any) => ({ airingAt: node.airingAt, episode: node.episode }));
  const next = media?.nextAiringEpisode;
  if (
    Number.isFinite(next?.airingAt) &&
    Number.isInteger(next?.episode) &&
    !schedule.some((entry: any) => entry.episode === next.episode)
  ) {
    schedule.push({ airingAt: next.airingAt, episode: next.episode });
  }
  return schedule.sort((a: any, b: any) => a.airingAt - b.airingAt);
}

function parseStartDate(
  value: any,
): { year: number; month: number | null; day: number | null } | null {
  const year = Number(value?.year);
  if (!Number.isInteger(year) || year <= 0) return null;
  const month = Number(value?.month);
  const day = Number(value?.day);
  const validMonth = Number.isInteger(month) && month >= 1 && month <= 12;
  return {
    year,
    month: validMonth ? month : null,
    day: validMonth && Number.isInteger(day) && day >= 1 && day <= 31 ? day : null,
  };
}

function mapAniListMedia(
  media: any,
  progress = 0,
  listScore = 0,
  listStatus = "",
) {
  const id = getAniListInternalId(media);
  const airingEpisode = media?.nextAiringEpisode || null;
  const status = normalizeAnimeStatus(
    media?.status,
    Boolean(airingEpisode),
  );
  const title =
    media?.title?.english ||
    media?.title?.romaji ||
    media?.title?.native ||
    `Anime ${Math.abs(id)}`;
  const averageScore =
    Number(media?.averageScore) > 0 ? Number(media.averageScore) / 10 : 0;
  const broadcast = airingEpisode
    ? buildBroadcastFromAiringAt(airingEpisode.airingAt)
    : null;

  return {
    mal_id: id,
    anilist_id: media.id,
    title,
    title_english: media?.title?.english || media?.title?.romaji || title,
    image_url:
      media?.coverImage?.extraLarge ||
      media?.coverImage?.large ||
      "",
    banner_image: typeof media?.bannerImage === "string" ? media.bannerImage : "",
    airing: status === "Currently Airing",
    status,
    episodes_total: Number(media?.episodes) || 0,
    episodes_watched_mal: Number(progress) || 0,
    episodes_watched_local: Number(progress) || 0,
    rewatching: listStatus === "REPEATING",
    planned: listStatus === "PLANNING",
    upcoming: status === "TBA",
    start_date: parseStartDate(media?.startDate),
    airing_schedule: parseAiringSchedule(media),
    score:
      Number(listScore) > 0
        ? Number(listScore)
        : averageScore,
    broadcast,
    next_airing_episode: airingEpisode?.episode || null,
    next_airing_at: airingEpisode?.airingAt || null,
    synopsis: stripHtml(media?.description),
    studio: resolveStudioName(media),
    trailer_url:
      media?.trailer?.site === "youtube" && media?.trailer?.id
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(media.trailer.id)}`
        : "",
    genres: Array.isArray(media?.genres) ? media.genres : [],
    season: media?.season
      ? `${String(media.season).charAt(0)}${String(media.season).slice(1).toLowerCase()} ${media.seasonYear || ""}`.trim()
      : "TBA",
    url: media?.siteUrl || "",
  };
}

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
  const studios = Array.isArray(show.studios)
    ? show.studios
    : show.studios?.nodes;
  if (Array.isArray(studios) && studios.length > 0) {
    return studios.map((studio: any) => studio.name).filter(Boolean).join(", ");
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


export async function fetchAniListMediaByIds(
  anilistIds: number[],
  malIds: number[] = [],
): Promise<any[]> {
  const results: any[] = [];
  const batches: { field: "id_in" | "idMal_in"; ids: number[] }[] = [];
  const addBatches = (field: "id_in" | "idMal_in", ids: number[]) => {
    const unique = [...new Set(ids)].filter(
      (id) => Number.isInteger(id) && id > 0,
    );
    for (let i = 0; i < unique.length; i += 50) {
      batches.push({ field, ids: unique.slice(i, i + 50) });
    }
  };
  addBatches("id_in", anilistIds);
  addBatches("idMal_in", malIds);

  for (let i = 0; i < batches.length; i++) {
    const { field, ids } = batches[i];
    const data = await queryAniList(
      `query ($ids: [Int]) {
          Page(perPage: 50) {
              media(${field}: $ids, type: ANIME) {
                  ${ANILIST_MEDIA_FIELDS}
              }
          }
      }`,
      { ids },
    );
    for (const media of data?.Page?.media || []) {
      results.push(mapAniListMedia(media));
    }
    if (i + 1 < batches.length) await delay(700);
  }
  return results;
}

export async function fetchAniListUserList(username: string): Promise<{
  user: { name: string; avatar: string };
  anime: any[];
}> {
  const data = await queryAniList(ANILIST_USER_LIST_QUERY, {
    name: username.trim(),
  });
  if (!data?.User) {
    const error: any = new Error(`AniList user "${username}" wasn't found.`);
    error.code = "NOT_FOUND";
    throw error;
  }
  if (!data.MediaListCollection) {
    throw new Error(
      `AniList couldn't read "${username}"'s list. Make sure the anime list is public.`,
    );
  }

  const entries = (data.MediaListCollection.lists || []).flatMap(
    (list: any) => list?.entries || [],
  );
  return {
    user: {
      name: data.User.name || username,
      avatar: data.User.avatar?.large || "",
    },
    anime: entries
      .filter((entry: any) => entry?.media && getAniListInternalId(entry.media))
      // Plan-to-watch entries are only shown while the show hasn't premiered.
      .filter(
        (entry: any) =>
          entry.status !== "PLANNING" ||
          entry.media.status === "NOT_YET_RELEASED",
      )
      .map((entry: any) =>
        mapAniListMedia(entry.media, entry.progress, entry.score, entry.status),
      ),
  };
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

  const timeMatch =
    /^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i.exec(scheduleTime.trim());
  if (!timeMatch) return null;
  let targetHours = Number(timeMatch[1]);
  const targetMinutes = Number(timeMatch[2]);
  const meridiem = timeMatch[3]?.toUpperCase();
  if (meridiem) {
    if (targetHours < 1 || targetHours > 12) return null;
    targetHours = (targetHours % 12) + (meridiem === "PM" ? 12 : 0);
  }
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

export async function searchAnimeFromAniList(query: string): Promise<any[]> {
  const data = await queryAniList(ANILIST_SEARCH_QUERY, { search: query });
  return (data?.Page?.media || [])
    .map((media: any) => mapAniListMedia(media))
    .filter((media: any) => media.mal_id !== 0);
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
        !Number.isSafeInteger(item.mal_id) ||
        item.mal_id === 0 ||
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
        banner_image: stringOr(item.banner_image),
        rewatching: item.rewatching === true,
        planned: item.planned === true,
        start_date:
          item.start_date && Number.isInteger(item.start_date.year)
            ? item.start_date
            : null,
        airing_schedule: Array.isArray(item.airing_schedule)
          ? item.airing_schedule.filter(
              (entry: any) =>
                entry &&
                Number.isFinite(entry.airingAt) &&
                Number.isInteger(entry.episode),
            )
          : [],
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

export function getAiringSchedule(
  anime: any,
): { airingAt: number; episode: number }[] {
  const schedule = Array.isArray(anime?.airing_schedule)
    ? anime.airing_schedule.filter(
        (entry: any) =>
          Number.isFinite(entry?.airingAt) && Number.isInteger(entry?.episode),
      )
    : [];
  if (
    schedule.length === 0 &&
    Number(anime?.next_airing_at) > 0 &&
    Number(anime?.next_airing_episode) > 0
  ) {
    schedule.push({
      airingAt: Number(anime.next_airing_at),
      episode: Number(anime.next_airing_episode),
    });
  }
  return [...schedule].sort((a, b) => a.airingAt - b.airingAt);
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Next episode airing time (ms) using AniList's real schedule when known. */
export function getNextAiringForAnime(
  anime: any,
  now = Date.now(),
): number | null {
  const upcoming = getAiringSchedule(anime).find(
    (entry) => entry.airingAt * 1000 > now,
  );
  if (upcoming) return upcoming.airingAt * 1000;
  return getNextAiringTimestamp(anime?.broadcast);
}

/**
 * Number of episodes released so far, or null when it can't be known
 * (e.g. a releasing show with no airing schedule on AniList).
 */
export function getReleasedEpisodeCount(
  anime: any,
  now = Date.now(),
): number | null {
  const total = Number(anime?.episodes_total) || 0;
  const status = normalizeAnimeStatus(anime?.status);
  if (status === "Finished Airing") return total > 0 ? total : null;
  if (status === "TBA") return 0;
  if (!anime?.airing) return null;

  const schedule = getAiringSchedule(anime);
  if (schedule.length === 0) return null;

  const aired = schedule.filter((entry) => entry.airingAt * 1000 <= now);
  let released: number;
  if (aired.length === 0) {
    released = schedule[0].episode - 1;
  } else if (aired.length < schedule.length) {
    released = Math.max(...aired.map((entry) => entry.episode));
  } else {
    // Every known airing has passed (data from an old sync): estimate weekly.
    const last = schedule[schedule.length - 1];
    released =
      last.episode + Math.floor((now - last.airingAt * 1000) / WEEK_MS);
  }
  released = Math.max(released, 0);
  return total > 0 ? Math.min(released, total) : released;
}

/** True for shows that haven't premiered yet (AniList NOT_YET_RELEASED). */
export function isUpcomingAnime(anime: any): boolean {
  return normalizeAnimeStatus(anime?.status) === "TBA";
}

/**
 * When an upcoming show premieres (ms), from AniList's episode schedule or,
 * failing that, its full start date (midnight JST). Null when unknown/past.
 */
export function getPremiereTimestamp(anime: any, now = Date.now()): number | null {
  if (!isUpcomingAnime(anime)) return null;
  const first = getAiringSchedule(anime)[0];
  if (first && first.airingAt * 1000 > now) return first.airingAt * 1000;
  const start = anime?.start_date;
  if (start?.year && start.month && start.day) {
    const time = getUtcFromJst(start.year, start.month, start.day, 0, 0);
    if (Number.isFinite(time) && time > now) return time;
  }
  return null;
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/** Human-readable premiere: "Jan 8, 2027", "Jan 2027", "Winter 2027" or "TBA". */
export function getPremiereLabel(anime: any): string {
  const first = getAiringSchedule(anime)[0];
  if (first) {
    return new Date(first.airingAt * 1000).toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  const start = anime?.start_date;
  if (start?.year && start.month && start.day) {
    return `${MONTH_NAMES[start.month - 1]} ${start.day}, ${start.year}`;
  }
  if (start?.year && start.month) return `${MONTH_NAMES[start.month - 1]} ${start.year}`;
  if (anime?.season && anime.season !== "TBA") return anime.season;
  if (start?.year) return String(start.year);
  return "TBA";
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
