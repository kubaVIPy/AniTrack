import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildBroadcastFromAiringAt,
  fetchWithRetry,
  fetchUserWatchingListFromJikan,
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
});

describe("API timeout handling", () => {
  it("aborts a stalled request so a blocked API cannot hang forever", async () => {
    const fetchMock = vi.fn(
      (_url: RequestInfo | URL, options?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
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
    ).rejects.toMatchObject({ name: "AbortError" });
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

describe("MyAnimeList pagination and AniList search", () => {
  it("loads every page of the MAL watchlist", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ anime: { mal_id: 1 } }],
            pagination: { has_next_page: true },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [{ anime: { mal_id: 2 } }],
            pagination: { has_next_page: false },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const list = await fetchUserWatchingListFromJikan("test-user");

    expect(list).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("page=2");
  });

  it("omits AniList results without a MAL ID", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: {
              Page: {
                media: [
                  {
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

    expect(results.map((result) => result.mal_id)).toEqual([42]);
  });
});
