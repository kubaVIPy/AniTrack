# AniTrack - Live Anime Tracker

A live broadcast tracker and localized calendar for your anime watchlist. Sync a public MyAnimeList list or build a custom dashboard using Guest Mode.

**[Visit the Live Site Here!](https://kubavipy.github.io/AniTrack/)**

## Features
* **Localized Calendar:** Converts Japanese anime release times directly into your local timezone.
* **MAL Sync:** Imports every page of your "Currently Watching" list through Jikan.
* **Live Countdowns:** Real-time timers for when your next episodes drop.
* **Guest Mode:** Search the AniList database and save a custom watchlist locally in your browser.

The app uses live Jikan and AniList data. If a provider is unavailable, the dashboard reports the problem instead of presenting an old hard-coded schedule as current.

## Development

Requires Node.js 20.19 or newer.

```sh
npm ci
npm test
npm run build
```

## Using AniTrack when external APIs are blocked

AniTrack opens the dashboard without waiting for third-party services. If Jikan or AniList is blocked or unavailable, saved watchlists and progress remain usable, and Guest Mode lets you add shows manually. You can also import the Currently Watching entries from a MyAnimeList XML export when live MAL sync is blocked. Live sync, schedules, and online search still require access to the Jikan/AniList APIs; a static GitHub Pages site cannot override browser or network blocking.
