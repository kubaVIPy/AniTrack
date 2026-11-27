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

## Troubleshooting (Blank Screen / Not Loading?)
Because this app fetches live data from Jikan and AniList, **strict adblockers or privacy browsers may block those requests.**

If your anime isn't loading or your calendar says *"Nothing airing"*:
1. **Pause your Adblocker** (uBlock Origin, AdBlock Plus, etc.) for this site.
2. If using **Brave**, **Helium**, or **Firefox Strict Mode**, turn off your Privacy Shields/Tracking Protection for this page.
3. Refresh the page! 

*(We don't track your data, but privacy extensions often block third-party API requests by default!)*
