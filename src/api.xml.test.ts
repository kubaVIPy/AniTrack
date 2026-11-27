// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { parseMalXml } from "./api";

describe("MyAnimeList XML import", () => {
  it("imports only currently watching entries and their progress", () => {
    const parsed = parseMalXml(`<?xml version="1.0"?>
      <myanimelist>
        <myinfo><user_name>sample-user</user_name></myinfo>
        <anime>
          <series_animedb_id>123</series_animedb_id>
          <series_title>Example &amp; Show</series_title>
          <series_episodes>24</series_episodes>
          <my_watched_episodes>7</my_watched_episodes>
          <my_score>8</my_score>
          <my_status>1</my_status>
        </anime>
        <anime>
          <series_animedb_id>456</series_animedb_id>
          <series_title>Completed show</series_title>
          <series_episodes>12</series_episodes>
          <my_watched_episodes>12</my_watched_episodes>
          <my_score>9</my_score>
          <my_status>2</my_status>
        </anime>
      </myanimelist>`);

    expect(parsed.username).toBe("sample-user");
    expect(parsed.anime).toHaveLength(1);
    expect(parsed.anime[0]).toMatchObject({
      anime: {
        mal_id: 123,
        title: "Example & Show",
        episodes: 24,
      },
      episodes_watched: 7,
      score: 8,
    });
  });

  it("rejects malformed or empty exports with actionable errors", () => {
    expect(() => parseMalXml("<not-closed>")).toThrow(
      "isn't valid MyAnimeList XML",
    );
    expect(() =>
      parseMalXml(
        "<myanimelist><anime><my_status>2</my_status></anime></myanimelist>",
      ),
    ).toThrow("No valid Currently Watching entries");
  });
});
