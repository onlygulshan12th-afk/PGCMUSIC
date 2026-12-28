import React, { useState } from "react";
import { PlayerProvider, usePlayer } from "@/context/player-context";
import { Navbar } from "@/components/music/Navbar";
import { BottomNav } from "@/components/music/BottomNav";
import { PlayerBar } from "@/components/music/PlayerBar";
import { PopupPlayer } from "@/components/music/PopupPlayer";
import { LyricsModal } from "@/components/music/LyricsModal";
import { QueueDrawer } from "@/components/music/QueueDrawer";
import { AddToPlaylistModal } from "@/components/music/AddToPlaylistModal";

import { HomeView } from "@/views/HomeView";
import { SearchView } from "@/views/SearchView";
import { ChartsView } from "@/views/ChartsView";
import { LibraryView } from "@/views/LibraryView";
import { AlbumView } from "@/views/AlbumView";
import { PlaylistView } from "@/views/PlaylistView";
import { ArtistView } from "@/views/ArtistView";
import { ActiveTab, Song } from "@/lib/music/types";

const MainLayout: React.FC = () => {
  const { currentSong } = usePlayer();
  const [activeTab, setActiveTab] = useState<ActiveTab>("home");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [playlistModalSong, setPlaylistModalSong] = useState<Song | null>(null);

  const handleSearchSubmit = (query: string) => {
    setSearchQuery(query);
    setActiveTab("search");
  };

  const handleSelectAlbum = (albumId: string) => {
    setSelectedAlbumId(albumId);
    setActiveTab("album");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectPlaylist = (playlistId: string) => {
    setSelectedPlaylistId(playlistId);
    setActiveTab("playlist");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSelectArtist = (artistIdOrName: string) => {
    setSelectedArtistId(artistIdOrName);
    setActiveTab("artist");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBackToBrowse = () => {
    setActiveTab("home");
  };

  const goTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    if (tab !== "search") setSearchQuery("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const bottomPadding = currentSong ? "calc(168px + env(safe-area-inset-bottom))" : "calc(94px + env(safe-area-inset-bottom))";

  return (
    <div className="premium-shell min-h-dvh bg-transparent text-fg flex flex-col font-sans selection:bg-accent selection:text-accent-fg">
      <Navbar
        activeTab={activeTab}
        setActiveTab={goTab}
        onSearchSubmit={handleSearchSubmit}
        onSelectAlbum={handleSelectAlbum}
        onSelectPlaylist={handleSelectPlaylist}
        onSelectArtist={handleSelectArtist}
      />

      <main className="pgc-main flex-1" style={{ paddingBottom: bottomPadding }}>
        {activeTab === "home" && (
          <HomeView
            onSelectAlbum={handleSelectAlbum}
            onSelectPlaylist={handleSelectPlaylist}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}

        {activeTab === "search" && (
          <SearchView
            initialQuery={searchQuery}
            onSelectAlbum={handleSelectAlbum}
            onSelectPlaylist={handleSelectPlaylist}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}

        {activeTab === "charts" && (
          <ChartsView
            onSelectPlaylist={handleSelectPlaylist}
          />
        )}

        {activeTab === "library" && (
          <LibraryView
            onSelectAlbum={handleSelectAlbum}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}

        {activeTab === "album" && selectedAlbumId && (
          <AlbumView
            albumId={selectedAlbumId}
            onBack={handleBackToBrowse}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}

        {activeTab === "playlist" && selectedPlaylistId && (
          <PlaylistView
            playlistId={selectedPlaylistId}
            onBack={handleBackToBrowse}
            onSelectAlbum={handleSelectAlbum}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}

        {activeTab === "artist" && selectedArtistId && (
          <ArtistView
            artistIdOrName={selectedArtistId}
            onBack={handleBackToBrowse}
            onSelectAlbum={handleSelectAlbum}
            onSelectPlaylist={handleSelectPlaylist}
            onSelectArtist={handleSelectArtist}
            onAddToPlaylist={(song) => setPlaylistModalSong(song)}
          />
        )}
      </main>

      <PlayerBar onOpenAlbum={handleSelectAlbum} onOpenArtist={handleSelectArtist} />
      <BottomNav activeTab={activeTab} onChange={goTab} />

      <PopupPlayer onNavigateToAlbum={handleSelectAlbum} onNavigateToArtist={handleSelectArtist} />
      <LyricsModal />
      <QueueDrawer />
      <AddToPlaylistModal song={playlistModalSong} onClose={() => setPlaylistModalSong(null)} />
    </div>
  );
};

export function App() {
  return (
    <PlayerProvider>
      <MainLayout />
    </PlayerProvider>
  );
}

export default App;
