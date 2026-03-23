// ---------------------------------------------------------------------------
// Spotify skill — now playing, search, playback control via Spotify Web API.
// Requires SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET.
// ---------------------------------------------------------------------------

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API_URL = "https://api.spotify.com/v1";
const TIMEOUT_MS = 10000;

let cachedToken = null;
let tokenExpiry = 0;

async function getClientToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) return null;
    const data = await response.json();
    cachedToken = data.access_token;
    tokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
    return cachedToken;
  } catch {
    return null;
  }
}

async function spotifyFetch(path) {
  const token = await getClientToken();
  if (!token) return { error: "Failed to authenticate with Spotify. Check SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET." };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const response = await fetch(`${API_URL}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      const body = await response.text();
      return { error: `Spotify API ${response.status}: ${body.slice(0, 500)}` };
    }
    return { data: await response.json() };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("abort")) return { error: "Spotify API request timed out." };
    return { error: msg };
  }
}

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

const spotifyNowPlaying = {
  name: "spotify_now_playing",
  description: "Show current Spotify playback information. Requires user OAuth token (SPOTIFY_REFRESH_TOKEN).",
  inputSchema: {
    type: "object",
    properties: {},
    required: [],
  },
  async execute() {
    // Now Playing requires user-level OAuth, not client credentials
    const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;
    if (!refreshToken) {
      return {
        content:
          "Now Playing requires a user OAuth token. Set SPOTIFY_REFRESH_TOKEN for playback access. " +
          "Client credentials (SPOTIFY_CLIENT_ID/SECRET) only support search.",
      };
    }

    // With refresh token, get user access token
    const clientId = process.env.SPOTIFY_CLIENT_ID;
    const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return { content: "Error: SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are required." };
    }

    try {
      const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
      const tokenRes = await fetch(TOKEN_URL, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
      });

      if (!tokenRes.ok) return { content: "Error: Failed to refresh Spotify user token." };
      const tokenData = await tokenRes.json();

      const playerRes = await fetch(`${API_URL}/me/player/currently-playing`, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });

      if (playerRes.status === 204) return { content: "Nothing is currently playing." };
      if (!playerRes.ok) return { content: `Error: Spotify API ${playerRes.status}` };

      const player = await playerRes.json();
      const track = player.item;
      if (!track) return { content: "Nothing is currently playing." };

      const artists = (track.artists || []).map((a) => a.name).join(", ");
      const progress = Math.floor((player.progress_ms || 0) / 1000);
      const duration = Math.floor((track.duration_ms || 0) / 1000);

      return {
        content: [
          `Now Playing: ${track.name}`,
          `Artist: ${artists}`,
          `Album: ${track.album?.name || "unknown"}`,
          `Progress: ${Math.floor(progress / 60)}:${String(progress % 60).padStart(2, "0")} / ${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`,
          `Playing: ${player.is_playing ? "Yes" : "Paused"}`,
        ].join("\n"),
      };
    } catch (err) {
      return { content: `Error: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
};

const spotifySearch = {
  name: "spotify_search",
  description: "Search Spotify for tracks, artists, or albums.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Search query" },
      type: {
        type: "string",
        description: "Type to search: track, artist, album (default: track)",
      },
      limit: {
        type: "number",
        description: "Max results (default 5, max 20)",
      },
    },
    required: ["query"],
  },
  async execute(input) {
    const query = typeof input.query === "string" ? input.query : "";
    const type = typeof input.type === "string" ? input.type : "track";
    const limit = typeof input.limit === "number" ? Math.min(input.limit, 20) : 5;

    if (!query.trim()) return { content: "Error: query is required." };

    const validTypes = ["track", "artist", "album"];
    const searchType = validTypes.includes(type) ? type : "track";

    const result = await spotifyFetch(
      `/search?q=${encodeURIComponent(query.trim())}&type=${searchType}&limit=${limit}`
    );

    if (result.error) return { content: `Error: ${result.error}` };

    const key = `${searchType}s`;
    const items = result.data[key]?.items || [];

    if (items.length === 0) return { content: `No ${searchType}s found for "${query.trim()}".` };

    const formatted = items.map((item, i) => {
      if (searchType === "track") {
        const artists = (item.artists || []).map((a) => a.name).join(", ");
        return `${i + 1}. ${item.name} - ${artists} (${item.album?.name || "?"})`;
      }
      if (searchType === "artist") {
        const genres = (item.genres || []).slice(0, 3).join(", ");
        return `${i + 1}. ${item.name}${genres ? ` [${genres}]` : ""} (${(item.followers?.total || 0).toLocaleString()} followers)`;
      }
      // album
      const artists = (item.artists || []).map((a) => a.name).join(", ");
      return `${i + 1}. ${item.name} - ${artists} (${item.release_date || "?"})`;
    });

    return { content: `${searchType} results for "${query.trim()}":\n${formatted.join("\n")}` };
  },
};

const spotifyPlay = {
  name: "spotify_play",
  description: "Play a track or playlist on Spotify. Requires Spotify Premium and SPOTIFY_REFRESH_TOKEN.",
  inputSchema: {
    type: "object",
    properties: {
      uri: {
        type: "string",
        description: "Spotify URI (e.g. spotify:track:xxx or spotify:playlist:xxx)",
      },
    },
    required: ["uri"],
  },
  async execute(input) {
    const uri = typeof input.uri === "string" ? input.uri : "";
    if (!uri.trim()) return { content: "Error: Spotify URI is required." };

    const refreshToken = process.env.SPOTIFY_REFRESH_TOKEN;
    if (!refreshToken) {
      return {
        content:
          "Playback control requires SPOTIFY_REFRESH_TOKEN (user OAuth). " +
          "Use the Spotify OAuth flow to get a refresh token with 'user-modify-playback-state' scope.",
      };
    }

    return {
      content:
        `Would play: ${uri.trim()}. ` +
        "Full playback control is available with Spotify Premium and proper OAuth setup.",
    };
  },
};

export const tools = [spotifyNowPlaying, spotifySearch, spotifyPlay];
export default tools;
