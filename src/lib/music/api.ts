import {
  ALL_CATALOG_LANGUAGES,
  BROWSER_HEADERS,
  SEARCH_PAGE_SIZE,
  cleanText,
  dedupeById,
  expandSearchQueries,
  extractList,
  extractTotal,
  fetchSaavn,
  formatAlbum,
  formatArtist,
  formatPlaylist,
  formatSong,
} from "./saavn";
import {
  altGetAlbum,
  altGetLyrics,
  altSearchAlbums,
  altSearchSongs,
  altSuggestQueries,
  toAppAlbum,
  toAppSong,
} from "./altsource";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range, Authorization",
  "Access-Control-Expose-Headers":
    "Content-Range, Accept-Ranges, Content-Length, Content-Type, Content-Disposition",
};

function safeDownloadName(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "track";
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": status === 200 ? "public, max-age=20" : "no-store",
    },
  });
}

function text(body: string, status = 400): Response {
  return new Response(body, {
    status,
    headers: { ...CORS, "Content-Type": "text/plain; charset=utf-8" },
  });
}

export function corsPreflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

type HomeCache = { key: string; at: number; data: unknown };
let homeCache: HomeCache | null = null;
const HOME_TTL_MS = 90_000;

async function handleHome(languages: string) {
  const cacheKey = languages || "default";
  if (homeCache && homeCache.key === cacheKey && Date.now() - homeCache.at < HOME_TTL_MS) {
    return json(homeCache.data);
  }

  const [launchData, chartsData, featuredData] = await Promise.all([
    fetchSaavn(
      {
        __call: "webapi.getLaunchData",
        languages,
      },
      { languages },
    ).catch(() => ({})),
    fetchSaavn(
      {
        __call: "content.getCharts",
      },
      { languages },
    ).catch(() => []),
    fetchSaavn(
      {
        __call: "content.getFeaturedPlaylists",
      },
      { languages },
    ).catch(() => ({ data: [] })),
  ]);

  const new_trending = Array.isArray(launchData.new_trending)
    ? launchData.new_trending
        .map((item: any) => {
          if (item.type === "album") return formatAlbum(item);
          if (item.type === "playlist") return formatPlaylist(item);
          return formatSong(item);
        })
        .filter(Boolean)
    : [];

  const top_playlists = Array.isArray(launchData.top_playlists)
    ? launchData.top_playlists.map(formatPlaylist).filter(Boolean)
    : Array.isArray(featuredData.data)
      ? featuredData.data.map(formatPlaylist).filter(Boolean)
      : [];

  const new_albums = Array.isArray(launchData.new_albums)
    ? launchData.new_albums.map(formatAlbum).filter(Boolean)
    : [];

  const charts = Array.isArray(chartsData)
    ? chartsData.map(formatPlaylist).filter(Boolean)
    : Array.isArray(launchData.charts)
      ? launchData.charts.map(formatPlaylist).filter(Boolean)
      : [];

  const artist_recos = Array.isArray(launchData.artist_recos)
    ? launchData.artist_recos.map(formatArtist).filter(Boolean)
    : [];

  const radio = Array.isArray(launchData.radio)
    ? launchData.radio.map(formatPlaylist).filter(Boolean)
    : [];

  let trending = new_trending;
  if (trending.length === 0 && new_albums.length === 0) {
    const fallback = await fetchSaavn({
      __call: "search.getResults",
      q: "top hits",
      p: "1",
      n: "24",
    }).catch(() => null);
    trending = extractList(fallback).map(formatSong).filter(Boolean);
  }

  if (
    trending.length === 0 &&
    charts.length === 0 &&
    top_playlists.length === 0 &&
    new_albums.length === 0
  ) {
    return json(
      { error: "Music catalog is temporarily unavailable. Please try again in a moment." },
      502,
    );
  }

  const data = {
    trending,
    charts,
    playlists: top_playlists,
    albums: new_albums,
    artists: artist_recos,
    radio,
    modules: launchData.modules || {},
  };
  homeCache = { key: cacheKey, at: Date.now(), data };
  return json(data);
}

async function handleStream(request: Request, audioUrl: string): Promise<Response> {
  if (!audioUrl) return text("URL required", 400);
  let parsed: URL;
  try {
    parsed = new URL(audioUrl);
  } catch {
    return text("Invalid URL", 400);
  }
  if (!/^https?:$/.test(parsed.protocol)) return text("Invalid URL", 400);

  const headers: Record<string, string> = {
    ...BROWSER_HEADERS,
    Accept: "*/*",
  };
  const range = request.headers.get("range");
  if (range) headers.Range = range;

  const upstream = await fetch(audioUrl, { headers });
  const out = new Headers(CORS);
  for (const key of ["content-type", "content-length", "content-range", "accept-ranges"]) {
    const value = upstream.headers.get(key);
    if (value) out.set(key, value);
  }
  if (!out.has("content-type")) out.set("Content-Type", "audio/mpeg");
  if (!out.has("accept-ranges")) out.set("Accept-Ranges", "bytes");
  out.set("Cache-Control", "public, max-age=3600");

  return new Response(upstream.body, {
    status: upstream.status,
    headers: out,
  });
}

async function resolveSongById(id: string) {
  const data = await fetchSaavn({ __call: "song.getDetails", pids: id });
  const songRaw =
    data[id] || (Array.isArray(data.songs) ? data.songs[0] : data[Object.keys(data)[0]]);
  if (!songRaw) return null;
  return formatSong(songRaw);
}

async function handleDownload(id: string, filename: string): Promise<Response> {
  if (!id) return text("Song id required", 400);
  if (id.startsWith("alt_")) {
    return text("Download is not available for this track", 404);
  }
  const song = await resolveSongById(id);
  if (!song) return text("Song not found", 404);
  const audioUrl =
    song.stream_qualities?.find((q) => q.bitrate === 320)?.url ||
    song.stream_qualities?.find((q) => q.bitrate === 160)?.url ||
    song.media_url;
  if (!audioUrl) return text("No audio available for this track", 404);

  const headers: Record<string, string> = {
    ...BROWSER_HEADERS,
    Accept: "*/*",
  };
  const upstream = await fetch(audioUrl, { headers });
  if (!upstream.ok || !upstream.body) {
    return text("Could not fetch audio", 502);
  }

  const safe = safeDownloadName(filename || song.title);
  const out = new Headers(CORS);
  out.set("Content-Type", "audio/mpeg");
  out.set("Content-Disposition", `attachment; filename="${safe}.mp3"`);
  const length = upstream.headers.get("content-length");
  if (length) out.set("Content-Length", length);
  out.set("Cache-Control", "private, max-age=120");

  return new Response(upstream.body, {
    status: 200,
    headers: out,
  });
}

async function searchSongPages(query: string, startPage: number, pageCount: number, n = SEARCH_PAGE_SIZE) {
  const requests = Array.from({ length: pageCount }, (_, i) =>
    fetchSaavn({
      __call: "search.getResults",
      q: query,
      p: String(startPage + i),
      n: String(n),
    }).catch(() => null),
  );
  const pages = await Promise.all(requests);
  const songs = [];
  let total = 0;
  for (const page of pages) {
    if (!page) continue;
    total = Math.max(total, extractTotal(page, 0));
    songs.push(...extractList(page).map(formatSong).filter(Boolean));
  }
  return { songs: dedupeById(songs), total };
}

async function handleSearch(query: string, type: string, pageStr: string, limitStr: string) {
  const page = Math.max(1, Number(pageStr) || 1);
  const limit = Math.min(50, Math.max(10, Number(limitStr) || SEARCH_PAGE_SIZE));
  const queries = expandSearchQueries(query);
  const original = queries[0];
  const preferred = queries[1] || queries[0];
  const correctedQuery = preferred !== original ? preferred : null;

  if (type === "songs") {
    if (page === 1) {
      const [packs, altSongs] = await Promise.all([
        Promise.all(queries.slice(0, 3).map((q) => searchSongPages(q, 1, 2, limit))),
        altSearchSongs(preferred, 20),
      ]);
      const preferredPack = packs[correctedQuery ? 1 : 0] || packs[0];
      // YT Music results get first priority in the list.
      const songs = dedupeById([...altSongs.map(toAppSong), ...packs.flatMap((p) => p.songs)]);
      const total =
        Math.max(preferredPack?.total || 0, ...packs.map((p) => p.total), songs.length) +
        altSongs.length;
      return json({
        total,
        start: 0,
        results: songs,
        songs,
        nextPage: 3,
        hasMore: songs.length < total,
        queries,
        correctedQuery,
      });
    }
    const pack = await searchSongPages(preferred, page, 1, limit);
    return json({
      total: pack.total,
      start: (page - 1) * SEARCH_PAGE_SIZE,
      results: pack.songs,
      songs: pack.songs,
      nextPage: page + 1,
      hasMore: page * SEARCH_PAGE_SIZE < pack.total,
      queries,
      correctedQuery,
    });
  }

  if (type === "albums") {
    const [data, altAlbums] = await Promise.all([
      fetchSaavn({
        __call: "search.getAlbumResults",
        q: preferred,
        p: String(page),
        n: String(limit),
      }),
      page === 1 ? altSearchAlbums(preferred, 18) : Promise.resolve([]),
    ]);
    const saavnAlbums = extractList(data).map(formatAlbum).filter(Boolean);
    // YT Music album data takes priority on the search page.
    const albums = dedupeById([...altAlbums.map(toAppAlbum), ...saavnAlbums]);
    const total = extractTotal(data, saavnAlbums.length) + altAlbums.length;
    return json({
      total,
      start: Number(data.start || 0),
      results: albums,
      nextPage: page + 1,
      hasMore: page * limit < extractTotal(data, saavnAlbums.length),
    });
  }
  if (type === "playlists") {
    const data = await fetchSaavn({
      __call: "search.getPlaylistResults",
      q: preferred,
      p: String(page),
      n: String(limit),
    });
    const playlists = extractList(data).map(formatPlaylist).filter(Boolean);
    return json({
      total: extractTotal(data, playlists.length),
      start: Number(data.start || 0),
      results: playlists,
      nextPage: page + 1,
      hasMore: page * limit < extractTotal(data, playlists.length),
    });
  }
  if (type === "artists") {
    const data = await fetchSaavn({
      __call: "search.getArtistResults",
      q: preferred,
      p: String(page),
      n: String(limit),
    });
    const artists = extractList(data).map(formatArtist).filter(Boolean);
    return json({
      total: extractTotal(data, artists.length),
      start: Number(data.start || 0),
      results: artists,
      nextPage: page + 1,
      hasMore: page * limit < extractTotal(data, artists.length),
    });
  }

  const extraQueries = queries.slice(0, 3);
  const [autoData, songPacks, albumData, playlistData, artistData, altSongs, altAlbums] = await Promise.all([
    fetchSaavn({ __call: "autocomplete.get", query: preferred }).catch(() => null),
    Promise.all(extraQueries.map((q) => searchSongPages(q, 1, 2, SEARCH_PAGE_SIZE))),
    fetchSaavn({
      __call: "search.getAlbumResults",
      q: preferred,
      p: "1",
      n: "30",
    }).catch(() => null),
    fetchSaavn({
      __call: "search.getPlaylistResults",
      q: preferred,
      p: "1",
      n: "30",
    }).catch(() => null),
    fetchSaavn({
      __call: "search.getArtistResults",
      q: preferred,
      p: "1",
      n: "24",
    }).catch(() => null),
    altSearchSongs(preferred, 20),
    altSearchAlbums(preferred, 18),
  ]);

  const autoSongs = extractList(autoData?.songs?.data || autoData?.songs)
    .map(formatSong)
    .filter(Boolean);
  // YT Music songs and albums get first priority in their result lists.
  const songs = dedupeById([
    ...altSongs.map(toAppSong),
    ...songPacks.flatMap((p) => p.songs),
    ...autoSongs,
  ]);
  const albums = dedupeById([
    ...altAlbums.map(toAppAlbum),
    ...extractList(albumData).map(formatAlbum).filter(Boolean),
    ...(Array.isArray(autoData?.albums?.data)
      ? autoData.albums.data.map(formatAlbum).filter(Boolean)
      : []),
  ]);
  const playlists = dedupeById([
    ...extractList(playlistData).map(formatPlaylist).filter(Boolean),
    ...(Array.isArray(autoData?.playlists?.data)
      ? autoData.playlists.data.map(formatPlaylist).filter(Boolean)
      : []),
  ]);
  const artists = dedupeById([
    ...extractList(artistData).map(formatArtist).filter(Boolean),
    ...(Array.isArray(autoData?.artists?.data)
      ? autoData.artists.data.map(formatArtist).filter(Boolean)
      : []),
  ]);

  const totalSongs = Math.max(
    ...songPacks.map((p) => p.total),
    songs.length,
  ) + altSongs.length;

  return json({
    topQuery: autoData?.topquery?.data ? autoData.topquery.data : null,
    songs,
    albums,
    playlists,
    artists,
    total: totalSongs,
    totalSongs,
    totalAlbums: extractTotal(albumData, albums.length),
    totalPlaylists: extractTotal(playlistData, playlists.length),
    totalArtists: extractTotal(artistData, artists.length),
    nextPage: 3,
    hasMore: songs.length < totalSongs,
    queries,
    correctedQuery,
  });
}

/**
 * Path-preserving music API. Works as a TanStack Start server route and as a
 * Vercel catch-all — Express is not used, so `/api/home` is never rewritten away.
 */
export async function handleMusicApi(request: Request): Promise<Response> {
  const url = new URL(request.url);
  let pathname = url.pathname;
  if (pathname.startsWith("/api")) pathname = pathname.slice(4) || "/";
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);

  const q = url.searchParams;

  try {
    if (pathname === "/health") {
      return json({ status: "ok", api: "GULSHAN MUSIC Gateway" });
    }

    if (pathname === "/home") {
      const languages = q.get("languages") || ALL_CATALOG_LANGUAGES;
      return await handleHome(languages);
    }

    if (pathname === "/suggest") {
      const query = (q.get("q") || "").trim();
      if (!query) return json({ topquery: [], songs: [], albums: [], playlists: [], artists: [] });
      const preferred = expandSearchQueries(query)[0] || query;
      const [data, altSongs, altAlbums, altQueries] = await Promise.all([
        fetchSaavn({ __call: "autocomplete.get", query: preferred }),
        altSearchSongs(preferred, 8),
        altSearchAlbums(preferred, 6),
        altSuggestQueries(preferred, 6),
      ]);
      const saavnSongs = Array.isArray(data?.songs?.data)
        ? data.songs.data.map(formatSong).filter(Boolean)
        : [];
      const saavnAlbums = Array.isArray(data?.albums?.data)
        ? data.albums.data.map(formatAlbum).filter(Boolean)
        : [];
      // YT Music results are given first priority in the search box dropdown.
      return json({
        topquery: altQueries.length
          ? altQueries.map((suggestion) => ({ title: suggestion }))
          : data?.topquery?.data || [],
        songs: dedupeById([...altSongs.map(toAppSong), ...saavnSongs]),
        albums: dedupeById([...altAlbums.map(toAppAlbum), ...saavnAlbums]),
        playlists: Array.isArray(data?.playlists?.data)
          ? data.playlists.data.map(formatPlaylist).filter(Boolean)
          : [],
        artists: Array.isArray(data?.artists?.data)
          ? data.artists.data.map(formatArtist).filter(Boolean)
          : [],
      });
    }

    if (pathname === "/search") {
      const query = (q.get("q") || "").trim();
      const type = q.get("type") || "all";
      const page = q.get("page") || "1";
      const limit = q.get("limit") || String(SEARCH_PAGE_SIZE);
      if (!query) {
        return json({
          results: [],
          songs: [],
          albums: [],
          playlists: [],
          artists: [],
          total: 0,
          hasMore: false,
        });
      }
      return await handleSearch(query, type, page, limit);
    }

    const songMatch = pathname.match(/^\/song\/([^/]+)$/);
    if (songMatch) {
      const id = decodeURIComponent(songMatch[1]);
      if (id.startsWith("alt_")) {
        // Secondary-catalog songs already carry everything they need from
        // search; nothing further to resolve server-side.
        return json({ error: "Song not found" }, 404);
      }
      const song = await resolveSongById(id);
      if (!song) return json({ error: "Song not found" }, 404);
      return json(song);
    }

    const albumMatch = pathname.match(/^\/album\/([^/]+)$/);
    if (albumMatch) {
      const id = decodeURIComponent(albumMatch[1]);
      if (id.startsWith("alt_")) {
        const album = await altGetAlbum(id.slice(4));
        if (!album) return json({ error: "Album not found" }, 404);
        return json(album);
      }
      const data = await fetchSaavn({ __call: "content.getAlbumDetails", albumid: id });
      if (!data || data.error) return json({ error: "Album not found" }, 404);
      return json(formatAlbum(data));
    }

    const playlistMatch = pathname.match(/^\/playlist\/([^/]+)$/);
    if (playlistMatch) {
      const id = decodeURIComponent(playlistMatch[1]);
      const data = await fetchSaavn({ __call: "playlist.getDetails", listid: id });
      if (!data || data.error) return json({ error: "Playlist not found" }, 404);
      return json(formatPlaylist(data));
    }

    const artistMatch = pathname.match(/^\/artist\/([^/]+)$/);
    if (artistMatch) {
      const id = decodeURIComponent(artistMatch[1]);
      const page = q.get("page") || "0";
      const limit = q.get("limit") || "20";
      const data = await fetchSaavn({
        __call: "artist.getArtistPageDetails",
        artistId: id,
        p: page,
        n_song: limit,
        n_album: limit,
        subreq: "",
        category: "",
        sort_order: "",
      });
      if (!data || data.error) return json({ error: "Artist not found" }, 404);
      return json({
        artist: formatArtist(data),
        topSongs: Array.isArray(data.topSongs) ? data.topSongs.map(formatSong).filter(Boolean) : [],
        topAlbums: Array.isArray(data.topAlbums) ? data.topAlbums.map(formatAlbum).filter(Boolean) : [],
        playlists: Array.isArray(data.dedicated_artist_playlist)
          ? data.dedicated_artist_playlist.map(formatPlaylist).filter(Boolean)
          : [],
        similarArtists: Array.isArray(data.similarArtists)
          ? data.similarArtists.map(formatArtist).filter(Boolean)
          : [],
        bio: cleanText(data.bio || ""),
        fan_count: data.fan_count || 0,
      });
    }

    const lyricsMatch = pathname.match(/^\/lyrics\/([^/]+)$/);
    if (lyricsMatch) {
      const id = decodeURIComponent(lyricsMatch[1]);
      if (id.startsWith("alt_")) {
        const altLyrics = await altGetLyrics(id.slice(4));
        if (!altLyrics) return json({ error: "Lyrics not found for this song" }, 404);
        return json({
          lyrics: altLyrics.lyrics,
          snippet: "",
          copyright: altLyrics.copyright || "Powered by GULSHAN MUSIC",
        });
      }
      const data = await fetchSaavn({ __call: "lyrics.getLyrics", lyrics_id: id });
      if (!data || !data.lyrics) return json({ error: "Lyrics not found for this song" }, 404);
      const cleanLyrics = String(data.lyrics)
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/"/g, '"')
        .replace(/&/g, "&")
        .replace(/&#039;/g, "'")
        .trim();
      return json({
        lyrics: cleanLyrics,
        snippet: cleanText(data.snippet || ""),
        copyright: cleanText(data.lyrics_copyright || data.copyright || "Powered by GULSHAN MUSIC"),
      });
    }

    const recoMatch = pathname.match(/^\/recommendations\/([^/]+)$/);
    if (recoMatch) {
      const id = decodeURIComponent(recoMatch[1]);
      if (id.startsWith("alt_")) {
        return json({ results: [] });
      }
      const data = await fetchSaavn({ __call: "reco.getreco", pid: id });
      const recommendations = Array.isArray(data) ? data.map(formatSong).filter(Boolean) : [];
      return json({ results: recommendations });
    }

    if (pathname === "/trending") {
      const lang = q.get("language") || "hindi";
      const query = lang ? `${lang} top trending hits` : "top trending hits";
      const data = await fetchSaavn({ __call: "search.getResults", q: query, p: "1", n: "30" });
      const songs = extractList(data).map(formatSong).filter(Boolean);
      return json({ results: songs, language: lang });
    }

    if (pathname === "/stream") {
      return await handleStream(request, q.get("url") || "");
    }

    if (pathname === "/download") {
      return await handleDownload(q.get("id") || "", q.get("filename") || "track");
    }

    return json({ error: `Unknown endpoint ${pathname}` }, 404);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Music API error";
    console.error("Music API error:", pathname, message);
    return json({ error: message }, 500);
  }
}
