---
name: spotify
version: 1.0.0
description: Spotify integration — now playing, search tracks, control playback
author: okandemirel
homepage: https://github.com/okandemirel/strada-skill-spotify
requires:
  env: ["SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET"]
capabilities: ["spotify.playback", "spotify.search"]
---
# Spotify Skill

Integrates with the Spotify Web API for playback info and search.

## Setup

1. Create a Spotify app at https://developer.spotify.com/dashboard
2. Set `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET`
3. For playback control, also set `SPOTIFY_REFRESH_TOKEN` (OAuth2 flow required)

## Tools

- **spotify_now_playing** — Show current playback information
- **spotify_search** — Search for tracks, artists, or albums
- **spotify_play** — Play a track or playlist (requires premium + OAuth)
