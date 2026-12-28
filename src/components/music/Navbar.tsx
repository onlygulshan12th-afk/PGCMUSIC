import React, { useState, useEffect, useRef } from "react";
import {
  Search,
  AudioLines,
  Compass,
  TrendingUp,
  Library,
  X,
  Play,
  Music,
  Disc,
  Users,
  Sliders,
  ChevronDown,
} from "lucide-react";
import { ActiveTab, QualitySetting, Song } from "@/lib/music/types";
import { usePlayer } from "@/context/player-context";

interface NavbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onSearchSubmit: (query: string) => void;
  onSelectAlbum: (albumId: string) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onSelectArtist: (artistId: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onSearchSubmit,
  onSelectAlbum,
  onSelectPlaylist,
  onSelectArtist,
}) => {
  const { quality, setQuality, playSong, likedSongs } = usePlayer();
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<{
    topquery: unknown[];
    songs: Song[];
    albums: { id: string; title: string; image?: string; primary_artists?: string; subtitle?: string }[];
    playlists: unknown[];
    artists: { id: string; name: string; image?: string }[];
  }>({
    topquery: [],
    songs: [],
    albums: [],
    playlists: [],
    artists: [],
  });
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchFocused = useRef(false);
  const qualityRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setSuggestions({ topquery: [], songs: [], albums: [], playlists: [], artists: [] });
      setShowSuggestions(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suggest?q=${encodeURIComponent(searchQuery.trim())}`, { signal: controller.signal });
        if (res.ok) {
          const data = await res.json();
          if (!controller.signal.aborted) {
            setSuggestions(data);
            if (searchFocused.current) setShowSuggestions(true);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) console.error("Suggest error:", err);
      }
    }, 220);

    return () => { clearTimeout(timer); controller.abort(); };
  }, [searchQuery]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (qualityRef.current && !qualityRef.current.contains(e.target as Node)) setShowQualityMenu(false);
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        searchFocused.current = false;
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") { searchFocused.current = false; setShowSuggestions(false); }
    if (e.key === "Enter" && searchQuery.trim()) {
      searchFocused.current = false;
      setShowSuggestions(false);
      onSearchSubmit(searchQuery.trim());
      e.currentTarget.blur();
    }
  };

  const navBtn = (id: ActiveTab, label: string, Icon: typeof Compass) => (
    <button
      id={`nav-${id}`}
      onClick={() => setActiveTab(id)}
      aria-current={activeTab === id ? "page" : undefined}
      className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors min-h-10 ${
        activeTab === id ? "bg-fg/10 text-accent" : "text-muted hover:text-fg"
      }`}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
      {id === "library" && likedSongs.length > 0 && (
        <span className="ml-0.5 px-1.5 text-[10px] rounded-full bg-bg text-accent tabular">
          {likedSongs.length}
        </span>
      )}
    </button>
  );

  return (
    <header id="main-navbar" className="sticky w-full">
      <div className="pgc-nav-inner">
        <div className="flex items-center gap-4 lg:gap-5 shrink-0">
          <button
            id="brand-logo"
            className="flex items-center gap-2.5 select-none"
            onClick={() => setActiveTab("home")}
          >
            <span className="pgc-brand-mark">
              <AudioLines size={24} strokeWidth={2.4} />
            </span>
            <span className="flex flex-col items-start leading-none">
              <span className="pgc-brand-word">PGC</span>
              <span className="pgc-brand-sub">MUSIC</span>
            </span>
          </button>

          <nav className="pgc-desktop-nav hidden lg:flex items-center">
            {navBtn("home", "Home", Compass)}
            {navBtn("search", "Search", Search)}
            {navBtn("charts", "Charts", TrendingUp)}
            {navBtn("library", "Library", Library)}
          </nav>
        </div>

        <div ref={searchContainerRef} className={`pgc-nav-search ${activeTab === "search" ? "pgc-nav-search-on-page" : ""}`}>
          <div id="main-search-shell" className="relative flex items-center rounded-full p-[1px]">
            <span id="main-search-icon-wrap" className="absolute left-2.5 z-10 w-7 h-7 rounded-full flex items-center justify-center pointer-events-none">
              <Search id="main-search-icon" className="w-4 h-4" />
            </span>
            <input
              id="main-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => { searchFocused.current = true; setSearchQuery(e.target.value); setShowSuggestions(false); }}
              onKeyDown={handleSearchKeyDown}
              onFocus={() => {
                searchFocused.current = true;
                if (searchQuery.trim()) setShowSuggestions(true);
              }}
              placeholder="Songs, artists, albums"
              aria-label="Search music"
              className="w-full rounded-full pl-11 pr-10 py-3 sm:py-2.5 text-xs sm:text-sm font-medium text-fg placeholder:text-muted/90 focus:outline-none"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery("");
                  setShowSuggestions(false);
                }}
                aria-label="Clear search"
                className="absolute right-1 text-muted hover:text-fg min-h-11 min-w-11 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {showSuggestions && (
            <div className="pgc-suggestions space-y-3 custom-scrollbar">
              <button
                className="w-full p-2.5 rounded-xl hover:bg-fg/5 flex items-center justify-between text-xs text-muted"
                onClick={() => {
                  searchFocused.current = false;
                  setShowSuggestions(false);
                  onSearchSubmit(searchQuery.trim());
                }}
              >
                <span className="flex items-center gap-2">
                  <Search className="w-3.5 h-3.5 text-accent" />
                  Search for <strong className="text-fg">“{searchQuery}”</strong>
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded border border-border">Enter</span>
              </button>

              {suggestions.songs.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted px-2 py-1 flex items-center gap-1.5">
                    <Music className="w-3 h-3 text-accent" /> Songs
                  </div>
                  {suggestions.songs.slice(0, 5).map((s) => (
                    <button
                      key={`sug-song-${s.id}`}
                      className="group w-full flex items-center justify-between p-2 rounded-xl hover:bg-fg/5"
                      onClick={() => {
                        playSong(s, suggestions.songs);
                        searchFocused.current = false;
                        setShowSuggestions(false);
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={s.image || ""}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-lg object-cover shrink-0 bg-bg"
                        />
                        <div className="truncate text-left">
                          <p className="text-xs font-semibold text-fg truncate">{s.title}</p>
                          <p className="text-[10px] text-muted truncate">
                            {s.singers || s.primary_artists || s.subtitle}
                          </p>
                        </div>
                      </div>
                      <span className="w-6 h-6 rounded-full bg-accent text-accent-fg flex items-center justify-center opacity-0 group-hover:opacity-100">
                        <Play className="w-3 h-3 fill-current ml-0.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {suggestions.albums.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted px-2 py-1 flex items-center gap-1.5">
                    <Disc className="w-3 h-3 text-accent" /> Albums
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {suggestions.albums.slice(0, 4).map((al) => (
                      <button
                        key={`sug-album-${al.id}`}
                        className="flex items-center gap-2 p-1.5 rounded-xl hover:bg-fg/5 text-left"
                        onClick={() => {
                          onSelectAlbum(al.id);
                          searchFocused.current = false;
                        setShowSuggestions(false);
                        }}
                      >
                        <img
                          src={al.image || ""}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-lg object-cover shrink-0 bg-bg"
                        />
                        <div className="truncate">
                          <p className="text-xs font-medium text-fg truncate">{al.title}</p>
                          <p className="text-[10px] text-muted truncate">
                            {al.primary_artists || al.subtitle || "Album"}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {suggestions.artists.length > 0 && (
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-muted px-2 py-1 flex items-center gap-1.5">
                    <Users className="w-3 h-3 text-accent" /> Artists
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
                    {suggestions.artists.slice(0, 5).map((art) => (
                      <button
                        key={`sug-art-${art.id}`}
                        className="flex items-center gap-2 p-1.5 pr-3 rounded-full bg-bg hover:bg-fg/5 shrink-0 border border-border"
                        onClick={() => {
                          onSelectArtist(art.id);
                          searchFocused.current = false;
                        setShowSuggestions(false);
                        }}
                      >
                        <img
                          src={art.image || ""}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-6 h-6 rounded-full object-cover shrink-0"
                        />
                        <span className="text-xs font-medium text-fg">{art.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div ref={qualityRef} className="pgc-nav-settings flex items-center gap-1.5 shrink-0">
          <div className="relative">
            <button
              id="quality-selector-btn"
              aria-label="Audio quality"
              aria-expanded={showQualityMenu}
              onClick={() => setShowQualityMenu(!showQualityMenu)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-surface border border-border text-xs font-semibold text-muted hover:text-fg min-h-10"
            >
              <Sliders className="w-3.5 h-3.5 text-accent" />
              <span className="font-mono text-accent text-xs">{quality.replace("kbps", "k")}</span>
              <ChevronDown className="w-3 h-3" />
            </button>

            {showQualityMenu && (
              <div className="absolute right-0 top-12 z-50 w-48 p-2 bg-surface border border-border rounded-2xl shadow-2xl space-y-1">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted">
                  Audio quality
                </div>
                {(["320kbps", "160kbps", "96kbps"] as QualitySetting[]).map((q) => (
                  <button
                    key={q}
                    onClick={() => {
                      setQuality(q);
                      setShowQualityMenu(false);
                    }}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-medium text-left flex items-center justify-between min-h-10 ${
                      quality === q ? "bg-accent/15 text-accent" : "text-muted hover:bg-fg/5"
                    }`}
                  >
                    <span>
                      {q === "320kbps" ? "320 kbps HD" : q === "160kbps" ? "160 kbps" : "96 kbps"}
                    </span>
                    {quality === q && <span className="w-1.5 h-1.5 rounded-full bg-accent" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
