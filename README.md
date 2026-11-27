# AniTrack - Live Anime Tracker

A live broadcast tracker and localized calendar for your anime watchlist. Sync a public AniList account, import a MyAnimeList XML export, or build a custom dashboard using Guest Mode.

**[Visit the Live Site Here!](https://kubavipy.github.io/AniTrack/)**

## Features
* **Localized Calendar:** Converts Japanese anime release times directly into your local timezone.
* **AniList Sync:** Loads a public account's currently watching anime directly from AniList GraphQL.
* **MAL XML Import:** Imports currently watching entries and enriches available metadata through AniList.
* **Live Countdowns:** Real-time timers for when your next episodes drop.
* **Guest Mode:** Search the AniList database and save a custom watchlist locally in your browser.

The app uses live AniList GraphQL data. If the service is unavailable, the dashboard reports the problem instead of presenting an old hard-coded schedule as current.

## Development

Requires Node.js 20.19 or newer.

```sh
npm ci
npm test
npm run build
```

## Using AniTrack when external APIs are blocked

AniTrack opens the dashboard without waiting for third-party services. AniList sync requires a public AniList account; private or unavailable lists cannot be read. You can import the Currently Watching entries from a MyAnimeList XML export, or use Guest Mode to search and add shows manually. Saved watchlists and progress remain in this browser when AniList is blocked or unavailable. Live sync, schedule refreshes, metadata enrichment, and online search require browser access to `graphql.anilist.co`; a static GitHub Pages site cannot override browser or network blocking.
