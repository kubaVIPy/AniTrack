import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildBroadcastFromAiringAt,
  fetchWithRetry,
  fetchAniListUserList,
  fetchAniListMediaByIds,
  getReleasedEpisodeCount,
  getPremiereLabel,
  getPremiereTimestamp,
  isUpcomingAnime,
  getNextAiringTimestamp,
  getUpdatedProgress,
  isCompletedAnime,
  parseStoredWatchlist,
  searchAnimeFromAniList,
} from "./api";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("watchlist behavior", () => {
  it("clamps progress at the episode total and zero", () => {
    expect(getUpdatedProgress(12, 1, 12)).toBe(12);
    expect(getUpdatedProgress(0, -1, 12)).toBe(0);
    expect(getUpdatedProgress(12, 1, 0)).toBe(13);
  });

  it("classifies only finished series as completed", () => {
    expect(isCompletedAnime("Finished Airing")).toBe(true);
    expect(isCompletedAnime("TBA")).toBe(false);
    expect(isCompletedAnime("Cancelled")).toBe(false);
    expect(isCompletedAnime("Currently Airing")).toBe(false);
    expect(isCompletedAnime(undefined)).toBe(false);
  });

  it("drops malformed records from saved guest watchlists", () => {
    const parsed = parseStoredWatchlist(
      JSON.stringify([
        { mal_id: 1, title: "Valid show" },
        { mal_id: null, title: "Invalid show" },
      ]),
    );

    expect(parsed.anime).toHaveLength(1);
    expect(parsed.anime[0]).toMatchObject({
      mal_id: 1,
      title: "Valid show",
      score: 0,
      episodes_total: 0,
    });
    expect(parsed.invalid).toBe(true);
    expect(parseStoredWatchlist("{bad json").invalid).toBe(true);
  });

  it("accepts negative IDs for AniList-only and custom shows", () => {
    const parsed = parseStoredWatchlist(
      JSON.stringify([
        {
          mal_id: -101,
          title: "AniList-only show",
          title_english: "AniList-only show",
          image_url: "",
          status: "Unknown",
          airing: false,
          episodes_total: 0,
          episodes_watched_mal: 0,
          episodes_watched_local: 0,
          score: 0,
          broadcast: null,
          genres: [],
          synopsis: "",
          studio: "Unknown Studio",
          trailer_url: "",
          season: "",
          url: "",
        },
      ]),
    );

    expect(parsed.invalid).toBe(false);
    expect(parsed.anime[0].mal_id).toBe(-101);
  });

  it("counts episodes that aired during missed weeks", () => {
    const now = Date.UTC(2026, 5, 1);
    const airingAt = Math.floor((now - 2 * 7 * 24 * 60 * 60 * 1000) / 1000);

    expect(
      getReleasedEpisodeCount(
        {
          status: "Currently Airing",
          airing: true,
          episodes_total: 12,
          episodes_watched_local: 3,
          next_airing_episode: 5,
          next_airing_at: airingAt,
        },
        now,
      ),
    ).toBe(7);
  });

  it("uses AniList's real airing schedule so breaks don't count as released", () => {
    const now = Date.UTC(2026, 5, 1);
    const sec = (ms: number) => Math.floor(ms / 1000);
    const day = 24 * 60 * 60 * 1000;
    const anime = {
      status: "Currently Airing",
      airing: true,
      episodes_total: 12,
      episodes_watched_local: 6,
      airing_schedule: [
        { airingAt: sec(now - 2 * day), episode: 6 },
        // Three-week break before episode 7.
        { airingAt: sec(now + 19 * day), episode: 7 },
      ],
    };
    expect(getReleasedEpisodeCount(anime, now)).toBe(6);
  });

  it("reports an unknown release count instead of claiming up to date", () => {
    expect(
      getReleasedEpisodeCount({
        status: "Currently Airing",
        airing: true,
        episodes_total: 0,
        episodes_watched_local: 2,
      }),
    ).toBeNull();
    expect(
      getReleasedEpisodeCount({
        status: "Finished Airing",
        airing: false,
        episodes_total: 24,
      }),
    ).toBe(24);
  });
});

describe("API timeout handling", () => {
  it("aborts a stalled request so a blocked API cannot hang forever", async () => {
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, options?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => reject(options.signal?.reason),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      fetchWithRetry("https://api.example.test/", {
        retries: 1,
        timeoutMs: 5,
      }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });
});

describe("airing timestamps", () => {
  it("uses AniList's exact future airing timestamp", () => {
    const airingAt = Math.floor(Date.UTC(2026, 10, 25, 0, 0) / 1000);
    const broadcast = buildBroadcastFromAiringAt(airingAt);
    vi.setSystemTime(new Date((airingAt - 60) * 1000));

    expect(getNextAiringTimestamp(broadcast)).toBe(airingAt * 1000);
  });

  it("uses the source timezone schedule after the exact timestamp passes", () => {
    const airingAt = Math.floor(Date.UTC(2026, 10, 25, 0, 0) / 1000);
    const broadcast = buildBroadcastFromAiringAt(airingAt);
    const legacyBroadcast = {
      ...broadcast,
      sourceDay: undefined,
      sourceTime: undefined,
    };
    vi.setSystemTime(new Date((airingAt + 60) * 1000));

    expect(getNextAiringTimestamp(legacyBroadcast)).toBe(
      (airingAt + 7 * 24 * 60 * 60) * 1000,
    );
  });
});

describe("upcoming shows", () => {
  const now = Date.UTC(2026, 11, 11);

  it("counts down to the first scheduled episode, else the start date", () => {
    const premiere = now / 1000 + 3 * 86_400;
    const scheduled = {
      status: "TBA",
      airing_schedule: [{ airingAt: premiere, episode: 1 }],
    };
    expect(isUpcomingAnime(scheduled)).toBe(true);
    expect(getPremiereTimestamp(scheduled, now)).toBe(premiere * 1000);

    const dated = { status: "TBA", start_date: { year: 2027, month: 4, day: 5 } };
    expect(getPremiereTimestamp(dated, now)).toBe(
      Date.parse("2027-04-05T00:00:00+09:00"),
    );
    expect(getPremiereLabel(dated)).toBe("Apr 5, 2027");

    expect(getPremiereTimestamp({ status: "TBA", season: "Summer 2027" }, now)).toBeNull();
    expect(getPremiereLabel({ status: "TBA", season: "Summer 2027" })).toBe("Summer 2027");
    expect(isUpcomingAnime({ status: "Currently Airing" })).toBe(false);
  });
});

describe("AniList account and search", () => {
  it("loads a public AniList user's current list and normalizes its metadata", async () => {
    vi.stubGlobal("localStorage", {
      // Stale progress from older versions must never override AniList.
      getItem: () => JSON.stringify({ 42: 1 }),
      setItem: () => undefined,
      removeItem: () => undefined,
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            User: { name: "test-user", avatar: { large: "https://img.test/a.jpg" } },
            MediaListCollection: {
              lists: [
                {
                  entries: [
                    {
                      progress: 5,
                      score: 8,
                      media: {
                        id: 101,
                        idMal: 42,
                        status: "RELEASING",
                        episodes: 12,
                        averageScore: 85,
                        title: { romaji: "Test show", english: "Test Show" },
                        coverImage: { large: "https://img.test/poster.jpg" },
                        genres: ["Drama"],
                        studios: { nodes: [{ name: "Studio" }] },
                        siteUrl: "https://anilist.co/anime/101",
                        description: "Test description",
                        nextAiringEpisode: {
                          airingAt: 1_800_000_000,
                          episode: 6,
                        },
                      },
                    },
                  ],
                },
              ],
            },
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const account = await fetchAniListUserList("test-user");

    expect(account.user).toMatchObject({ name: "test-user" });
    expect(account.anime[0]).toMatchObject({
      mal_id: 42,
      title: "Test Show",
      episodes_watched_local: 5,
      score: 8,
      studio: "Studio",
      next_airing_episode: 6,
      status: "Currently Airing",
      rewatching: false,
      airing_schedule: [{ airingAt: 1_800_000_000, episode: 6 }],
    });
    expect(fetchMock.mock.calls[0][0]).toBe("https://graphql.anilist.co");
    const query = JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).query;
    expect(query).toContain("MediaListCollection");
    expect(query).toContain("status_in: [CURRENT, REPEATING, PLANNING]");
  });

  it("keeps planned shows only while they haven't premiered", async () => {
    const media = (id: number, status: string, extra = {}) => ({
      id,
      idMal: id,
      status,
      title: { romaji: `Show ${id}` },
      ...extra,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              User: { name: "u" },
              MediaListCollection: {
                lists: [
                  {
                    entries: [
                      { status: "PLANNING", media: media(1, "RELEASING") },
                      { status: "PLANNING", media: media(2, "FINISHED") },
                      {
                        status: "PLANNING",
                        media: media(3, "NOT_YET_RELEASED", {
                          startDate: { year: 2027, month: 1, day: null },
                          season: "WINTER",
                          seasonYear: 2027,
                        }),
                      },
                      { status: "CURRENT", media: media(4, "NOT_YET_RELEASED") },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200 },
        ),
      ),
    );

    const { anime } = await fetchAniListUserList("u");

    expect(anime.map((a) => a.mal_id)).toEqual([3, 4]);
    expect(anime[0]).toMatchObject({
      planned: true,
      upcoming: true,
      airing: false,
      start_date: { year: 2027, month: 1, day: null },
    });
    expect(anime[1]).toMatchObject({ planned: false, upcoming: true });
    expect(getPremiereLabel(anime[0])).toBe("Jan 2027");
    expect(getPremiereLabel(anime[1])).toBe("TBA");
    expect(getReleasedEpisodeCount(anime[0])).toBe(0);
  });

  it("refreshes guest shows by their own AniList IDs", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            Page: {
              media: [
                {
                  id: 200,
                  idMal: null,
                  status: "RELEASING",
                  title: { romaji: "Unlinked airing" },
                  coverImage: { large: "https://img.test/cover.jpg" },
                  airingSchedule: {
                    nodes: [{ airingAt: 1_800_000_000, episode: 3 }],
                  },
                },
              ],
            },
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchAniListMediaByIds([200])).resolves.toMatchObject([
      {
        mal_id: -200,
        anilist_id: 200,
        title: "Unlinked airing",
        airing_schedule: [{ airingAt: 1_800_000_000, episode: 3 }],
      },
    ]);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.query).toContain("id_in: $ids");
    expect(body.variables).toEqual({ ids: [200] });
  });

  it("keeps AniList results even when they have no linked MAL ID", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              Page: {
                media: [
                  {
                    id: 100,
                    idMal: null,
                    title: { romaji: "Unlinked" },
                    coverImage: { large: "" },
                  },
                  {
                    idMal: 42,
                    title: { romaji: "Linked" },
                    coverImage: { large: "" },
                  },
                ],
              },
            },
          }),
          { status: 200 },
        ),
      ),
    );

    const results = await searchAnimeFromAniList("linked");

    expect(results.map((result) => result.mal_id)).toEqual([-100, 42]);
  });
});
