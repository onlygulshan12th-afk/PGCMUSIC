/**
 * Secondary catalog client.
 *
 * Talks to a public, unauthenticated "InnerTube" style search/browse endpoint the
 * same way the reference open-source client (ytmusicapi) does: a signed-out
 * WEB_REMIX client context, no cookies, no OAuth. This only reads public catalog
 * data (search results) - the same kind of request a browser makes when the site
 * is opened while signed out.
 *
 * Everything returned from here is normalized into this app's own Song/Album/
 * Artist/Playlist shape (see ./types) before it ever reaches a component, and the
 * name of the upstream service is intentionally never surfaced in the UI.
 */

const API_DOMAIN = "https://music.youtube.com";
const BASE_API = `${API_DOMAIN}/youtubei/v1/`;
const API_KEY = "AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:88.0) Gecko/20100101 Firefox/88.0";

// Fixed, well-known "songs only" search filter param (equivalent to
// filter="songs" in the reference client's search params builder).
const SONGS_FILTER_PARAM = "EgWKAQIIAWoMEA4QChADEAQQCRAF";

function buildContext() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return {
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion: `1.${y}${m}${d}.01.00`,
        hl: "en",
      },
      user: {},
    },
  };
}

type VisitorCache = { id: string; at: number };
let visitorCache: VisitorCache | null = null;
const VISITOR_TTL_MS = 6 * 60 * 60 * 1000;

async function getVisitorId(): Promise<string> {
  if (visitorCache && Date.now() - visitorCache.at < VISITOR_TTL_MS) {
    return visitorCache.id;
  }
  try {
    const res = await fetch(API_DOMAIN, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
    });
    const html = await res.text();
    const match = html.match(/ytcfg\.set\s*\(\s*({.+?})\s*\)\s*;/);
    let id = "";
    if (match) {
      const cfg = JSON.parse(match[1]);
      id = cfg.VISITOR_DATA || "";
    }
    visitorCache = { id, at: Date.now() };
    return id;
  } catch {
    return "";
  }
}

async function altFetch(endpoint: string, body: Record<string, unknown>): Promise<any> {
  const visitorId = await getVisitorId();
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "*/*",
    "Content-Type": "application/json",
    Origin: API_DOMAIN,
  };
  if (visitorId) headers["X-Goog-Visitor-Id"] = visitorId;

  const res = await fetch(`${BASE_API}${endpoint}?alt=json&key=${API_KEY}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, ...buildContext() }),
    // Only used server-side; behaves like a signed-out browser session.
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`Catalog request failed: HTTP ${res.status}`);
  }
  return res.json();
}

// --- Minimal JSON navigation helpers (mirrors the reference client's `nav`) ---

function nav(root: any, path: (string | number)[], noThrow = true): any {
  let cur = root;
  for (const key of path) {
    if (cur == null) return noThrow ? null : undefined;
    cur = cur[key as any];
  }
  return cur === undefined ? null : cur;
}

function getFlexColumn(item: any, index: number): any | null {
  const col = item?.flexColumns?.[index]?.musicResponsiveListItemFlexColumnRenderer;
  if (!col || !col.text || !Array.isArray(col.text.runs)) return null;
  return col;
}

function parseDurationToSeconds(text: string | null | undefined): number {
  if (!text) return 0;
  const parts = text.trim().split(":");
  if (parts.some((p) => !/^\d+$/.test(p))) return 0;
  const multipliers = [1, 60, 3600];
  let seconds = 0;
  const rev = [...parts].reverse();
  for (let i = 0; i < rev.length; i++) {
    seconds += Number(rev[i]) * (multipliers[i] || 0);
  }
  return seconds;
}

interface ParsedRun {
  artists: { name: string; id: string | null }[];
  album: { name: string; id: string | null } | null;
  duration: string | null;
  durationSeconds: number;
}

function parseSongRuns(runs: any[]): ParsedRun {
  const result: ParsedRun = { artists: [], album: null, duration: null, durationSeconds: 0 };
  if (!Array.isArray(runs)) return result;

  // Drop a leading unlinked "type" run (e.g. "Song") followed by " • ".
  if (
    runs.length > 2 &&
    !runs[0]?.navigationEndpoint &&
    runs[1]?.text === " • " &&
    typeof runs[0]?.text === "string" &&
    !/^\d+:\d+/.test(runs[0].text)
  ) {
    runs = runs.slice(2);
  }

  for (let i = 0; i < runs.length; i += 2) {
    const run = runs[i];
    if (!run) continue;
    const text = run.text ?? "";
    const browseId = nav(run, ["navigationEndpoint", "browseEndpoint", "browseId"]);

    if (browseId) {
      if (String(browseId).startsWith("MPRE") || String(browseId).includes("release_detail")) {
        result.album = { name: text, id: browseId };
      } else {
        result.artists.push({ name: text, id: browseId });
      }
    } else if (/^(\d+:)*\d+:\d+$/.test(text)) {
      result.duration = text;
      result.durationSeconds = parseDurationToSeconds(text);
    } else if (/^\d{4}$/.test(text)) {
      // release year - ignored for song rows
    } else if (text) {
      result.artists.push({ name: text, id: null });
    }
  }

  return result;
}

export interface AltSong {
  externalId: string;
  title: string;
  artists: string;
  album: string;
  albumId: string;
  durationSeconds: number;
  thumbnail: string;
  explicit: boolean;
}

function bestThumbnail(item: any): string {
  const thumbs =
    nav(item, ["thumbnail", "musicThumbnailRenderer", "thumbnail", "thumbnails"]) ||
    nav(item, ["thumbnailRenderer", "musicThumbnailRenderer", "thumbnail", "thumbnails"]);
  if (!Array.isArray(thumbs) || thumbs.length === 0) return "";
  const largest = thumbs[thumbs.length - 1];
  return largest?.url || "";
}

function isExplicit(item: any): boolean {
  const label = nav(item, [
    "badges",
    0,
    "musicInlineBadgeRenderer",
    "accessibilityData",
    "accessibilityData",
    "label",
  ]);
  return typeof label === "string" && /explicit/i.test(label);
}

function parseSongItem(item: any): AltSong | null {
  const col0 = getFlexColumn(item, 0);
  const title = col0?.text?.runs?.[0]?.text;
  if (!title) return null;

  const videoId = nav(item, [
    "overlay",
    "musicItemThumbnailOverlayRenderer",
    "content",
    "musicPlayButtonRenderer",
    "playNavigationEndpoint",
    "watchEndpoint",
    "videoId",
  ]);
  if (!videoId) return null;

  const col1 = getFlexColumn(item, 1);
  const col2 = getFlexColumn(item, 2);
  let runs: any[] = col1?.text?.runs ? [...col1.text.runs] : [];
  if (col2?.text?.runs) {
    runs = [...runs, { text: "" }, ...col2.text.runs];
  }
  const info = parseSongRuns(runs);

  return {
    externalId: videoId,
    title,
    artists: info.artists.map((a) => a.name).join(", "),
    album: info.album?.name || "",
    albumId: info.album?.id || "",
    durationSeconds: info.durationSeconds,
    thumbnail: bestThumbnail(item),
    explicit: isExplicit(item),
  };
}

function walkShelvesForSongs(root: any): AltSong[] {
  const out: AltSong[] = [];
  let sections: any[] = [];

  const contents = root?.contents;
  if (contents?.tabbedSearchResultsRenderer) {
    const tabs = contents.tabbedSearchResultsRenderer.tabs;
    sections =
      nav(tabs, [0, "tabRenderer", "content", "sectionListRenderer", "contents"]) || [];
  } else if (contents?.sectionListRenderer) {
    sections = contents.sectionListRenderer.contents || [];
  }

  for (const section of sections) {
    const shelfItems =
      section?.musicShelfRenderer?.contents || section?.itemSectionRenderer?.contents;
    if (!Array.isArray(shelfItems)) continue;
    for (const wrapper of shelfItems) {
      const item = wrapper?.musicResponsiveListItemRenderer;
      if (!item) continue;
      const parsed = parseSongItem(item);
      if (parsed) out.push(parsed);
    }
  }

  return out;
}

/**
 * Search the secondary catalog for songs matching a query.
 * Returns a plain list of normalized song records - never throws, resolves to
 * [] on any upstream failure so callers can treat it as "no extra results".
 */
export async function altSearchSongs(query: string, limit = 20): Promise<AltSong[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const data = await altFetch("search", { query: trimmed, params: SONGS_FILTER_PARAM });
    const songs = walkShelvesForSongs(data);
    return songs.slice(0, limit);
  } catch (err) {
    console.error("Secondary catalog search error:", err);
    return [];
  }
}

/**
 * Normalizes a secondary-catalog song into this app's own Song shape.
 * `media_url`/`stream_qualities` get a non-fetchable sentinel so the player
 * layer knows to route playback through the alternate engine instead of the
 * regular `<audio>` element, and so the client never tries to re-resolve it
 * through `/api/song/:id` (which only knows the primary catalog).
 */
export function toAppSong(song: AltSong) {
  const sentinel = `alt:${song.externalId}`;
  return {
    id: `alt_${song.externalId}`,
    title: song.title || "Unknown track",
    subtitle: song.artists,
    type: "song" as const,
    image: song.thumbnail,
    album: song.album,
    album_id: song.albumId,
    duration: song.durationSeconds,
    year: "",
    language: "",
    label: "",
    singers: song.artists,
    primary_artists: song.artists,
    featured_artists: "",
    music_directors: "",
    // Lyrics for secondary-catalog songs are resolved lazily through the
    // song's own id (see altGetLyrics) rather than a separate lyrics_id.
    has_lyrics: true,
    media_url: sentinel,
    stream_qualities: [{ quality: "320kbps", bitrate: 320, url: sentinel }],
    explicit: song.explicit,
    altId: song.externalId,
  };
}

// ---------------------------------------------------------------------------
// Albums — powers the "Albums" section on the search page from the same
// catalog as songs, instead of the primary (JioSaavn) source.
// ---------------------------------------------------------------------------

export interface AltAlbum {
  browseId: string;
  title: string;
  artists: string;
  year: string;
  thumbnail: string;
}

function parseAlbumItem(item: any): AltAlbum | null {
  const title = nav(item, ["title", "runs", 0, "text"]);
  const browseId =
    nav(item, ["navigationEndpoint", "browseEndpoint", "browseId"]) ||
    nav(item, [
      "overlay",
      "musicItemThumbnailOverlayRenderer",
      "content",
      "musicPlayButtonRenderer",
      "playNavigationEndpoint",
      "watchPlaylistEndpoint",
      "playlistId",
    ]);
  if (!title || !browseId) return null;

  const subtitleRuns: any[] = nav(item, ["subtitle", "runs"]) || [];
  const parts = subtitleRuns
    .map((r: any) => (typeof r?.text === "string" ? r.text.trim() : ""))
    .filter((t: string) => t && t !== "•");
  const filtered = parts.filter((t: string) => !/^(album|single|ep)$/i.test(t));
  const year = filtered.find((t: string) => /^\d{4}$/.test(t)) || "";
  const artists = filtered.filter((t: string) => !/^\d{4}$/.test(t)).join(", ");

  return {
    browseId: String(browseId),
    title,
    artists,
    year,
    thumbnail: bestThumbnail(item),
  };
}

function walkShelvesForAlbums(root: any): AltAlbum[] {
  const out: AltAlbum[] = [];
  let sections: any[] = [];

  const contents = root?.contents;
  if (contents?.tabbedSearchResultsRenderer) {
    const tabs = contents.tabbedSearchResultsRenderer.tabs;
    sections =
      nav(tabs, [0, "tabRenderer", "content", "sectionListRenderer", "contents"]) || [];
  } else if (contents?.sectionListRenderer) {
    sections = contents.sectionListRenderer.contents || [];
  }

  for (const section of sections) {
    const shelf = section?.musicShelfRenderer || section?.musicCardShelfRenderer;
    const shelfTitle = String(
      nav(shelf, ["title", "runs", 0, "text"]) || nav(shelf, ["header", "musicCardShelfHeaderBasicRenderer", "title", "runs", 0, "text"]) || "",
    ).trim();
    if (!/^albums?$/i.test(shelfTitle)) continue;
    const items = shelf?.contents || [];
    for (const wrapper of items) {
      const item = wrapper?.musicTwoRowItemRenderer || wrapper?.musicResponsiveListItemRenderer;
      if (!item) continue;
      const parsed = parseAlbumItem(item);
      if (parsed) out.push(parsed);
    }
  }

  return out;
}

/**
 * Search the secondary catalog for albums matching a query. Best-effort:
 * an unfiltered search only surfaces an "Albums" shelf when the catalog has
 * strong album matches, so this can legitimately return [].
 */
export async function altSearchAlbums(query: string, limit = 12): Promise<AltAlbum[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const data = await altFetch("search", { query: trimmed });
    const albums = walkShelvesForAlbums(data);
    return albums.slice(0, limit);
  } catch (err) {
    console.error("Secondary catalog album search error:", err);
    return [];
  }
}

export function toAppAlbum(album: AltAlbum) {
  return {
    id: `alt_${album.browseId}`,
    title: album.title || "Unknown album",
    subtitle: album.artists,
    type: "album" as const,
    image: album.thumbnail,
    language: "",
    year: album.year,
    play_count: 0,
    explicit: false,
    primary_artists: album.artists,
    song_count: 0,
    perma_url: "",
    songs: [] as ReturnType<typeof toAppSong>[],
  };
}

/**
 * Fetches full album details (tracklist included) for an album that was
 * sourced from the secondary catalog.
 */
export async function altGetAlbum(browseId: string) {
  try {
    const data = await altFetch("browse", { browseId });
    const header =
      nav(data, [
        "contents",
        "twoColumnBrowseResultsRenderer",
        "tabs",
        0,
        "tabRenderer",
        "content",
        "sectionListRenderer",
        "contents",
        0,
        "musicResponsiveHeaderRenderer",
      ]) ||
      nav(data, [
        "contents",
        "twoColumnBrowseResultsRenderer",
        "tabs",
        0,
        "tabRenderer",
        "content",
        "sectionListRenderer",
        "contents",
        0,
        "musicDetailHeaderRenderer",
      ]);

    const title = nav(header, ["title", "runs", 0, "text"]) || "";
    const straplineRuns: any[] = nav(header, ["straplineTextOne", "runs"]) || [];
    const subtitleRuns: any[] = nav(header, ["subtitle", "runs"]) || [];
    const artists = (straplineRuns.length ? straplineRuns : subtitleRuns)
      .map((r: any) => r?.text)
      .filter((t: string) => t && t !== " • " && !/^album$/i.test(String(t).trim()))
      .join(", ");
    const yearMatch = subtitleRuns.map((r: any) => r?.text || "").find((t: string) => /^\d{4}$/.test(t.trim()));
    const thumbs =
      nav(header, ["thumbnail", "musicThumbnailRenderer", "thumbnail", "thumbnails"]) ||
      nav(header, ["thumbnail", "croppedSquareThumbnailRenderer", "thumbnail", "thumbnails"]) ||
      [];
    const image = Array.isArray(thumbs) && thumbs.length ? thumbs[thumbs.length - 1]?.url || "" : "";

    const trackSections =
      nav(data, [
        "contents",
        "twoColumnBrowseResultsRenderer",
        "secondaryContents",
        "sectionListRenderer",
        "contents",
      ]) || [];
    const shelfItems =
      trackSections.flatMap((s: any) => s?.musicShelfRenderer?.contents || s?.musicPlaylistShelfRenderer?.contents || []) || [];

    const songs = shelfItems
      .map((wrapper: any) => {
        const item = wrapper?.musicResponsiveListItemRenderer;
        if (!item) return null;
        const parsed = parseSongItem(item);
        if (!parsed) return null;
        if (!parsed.album) parsed.album = title;
        if (!parsed.thumbnail) parsed.thumbnail = image;
        return toAppSong(parsed);
      })
      .filter(Boolean);

    if (!title && songs.length === 0) return null;

    return {
      id: `alt_${browseId}`,
      title: title || "Unknown album",
      subtitle: artists,
      type: "album" as const,
      image,
      language: "",
      year: yearMatch || "",
      play_count: 0,
      explicit: false,
      primary_artists: artists,
      song_count: songs.length,
      perma_url: "",
      songs,
    };
  } catch (err) {
    console.error("Secondary catalog album fetch error:", err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Search-box suggestions — gives the search box's dropdown a YT-Music-first
// query completion list, separate from the topic-matched song/album results.
// ---------------------------------------------------------------------------

export async function altSuggestQueries(query: string, limit = 6): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  try {
    const data = await altFetch("music/get_search_suggestions", { input: trimmed });
    const sections = data?.contents || [];
    const out: string[] = [];
    for (const section of sections) {
      const items = section?.searchSuggestionsSectionRenderer?.contents || [];
      for (const wrapper of items) {
        const runs = nav(wrapper, ["searchSuggestionRenderer", "suggestion", "runs"]);
        if (!Array.isArray(runs)) continue;
        const text = runs.map((r: any) => r?.text || "").join("");
        if (text) out.push(text);
      }
    }
    return out.slice(0, limit);
  } catch (err) {
    console.error("Secondary catalog suggest error:", err);
    return [];
  }
}

// ---------------------------------------------------------------------------
// Lyrics — resolves lyrics for a secondary-catalog (YT Music sourced) song
// via the same two-step lookup the reference client uses: `next` to find the
// lyrics browse id for a video, then `browse` to fetch the lyrics text.
// ---------------------------------------------------------------------------

export async function altGetLyrics(
  videoId: string,
): Promise<{ lyrics: string; copyright?: string } | null> {
  if (!videoId) return null;
  try {
    const nextData = await altFetch("next", { videoId });
    const tabs = nav(nextData, [
      "contents",
      "singleColumnMusicWatchNextResultsRenderer",
      "tabbedRenderer",
      "watchNextTabbedResultsRenderer",
      "tabs",
    ]);
    if (!Array.isArray(tabs)) return null;

    let browseId: string | null = null;
    for (const tab of tabs) {
      const title = nav(tab, ["tabRenderer", "title"]);
      if (typeof title === "string" && /lyrics/i.test(title)) {
        browseId = nav(tab, ["tabRenderer", "endpoint", "browseEndpoint", "browseId"]);
        break;
      }
    }
    if (!browseId) return null;

    const lyricsData = await altFetch("browse", { browseId });
    const shelf =
      nav(lyricsData, ["contents", "sectionListRenderer", "contents", 0, "musicDescriptionShelfRenderer"]) ||
      nav(lyricsData, [
        "contents",
        "sectionListRenderer",
        "contents",
        0,
        "musicSelectableTextRenderer",
      ]);
    const descRuns = nav(shelf, ["description", "runs"]);
    const lyrics = Array.isArray(descRuns)
      ? descRuns.map((r: any) => r?.text || "").join("")
      : "";
    if (!lyrics.trim()) return null;

    const footerRuns = nav(shelf, ["footer", "runs"]);
    const copyright = Array.isArray(footerRuns)
      ? footerRuns.map((r: any) => r?.text || "").join("")
      : "";

    return { lyrics: lyrics.trim(), copyright: copyright || undefined };
  } catch (err) {
    console.error("Secondary catalog lyrics error:", err);
    return null;
  }
}
