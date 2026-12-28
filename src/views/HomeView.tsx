import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  TrendingUp,
  Disc,
  Radio,
  Users,
  Play,
  ListPlus,
  Loader2,
  ChevronRight,
  Flame,
  Music,
} from 'lucide-react';
import { HomeData, Song, Album, Playlist, Artist } from '@/lib/music/types';
import { musicFetch } from '@/lib/music/client';
import { AlbumCard, PlaylistCard, ArtistCard } from '@/components/music/Cards';
import { SongRow } from '@/components/music/SongRow';
import { usePlayer } from '@/context/player-context';

interface HomeViewProps {
  onSelectAlbum: (albumId: string) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onSelectArtist: (artistId: string) => void;
  onAddToPlaylist: (song: Song) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  onSelectAlbum,
  onSelectPlaylist,
  onSelectArtist,
  onAddToPlaylist,
}) => {
  const { playSong, addToQueue } = usePlayer();
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);

    musicFetch<HomeData>(`/api/home`)
      .then((homeData) => {
        if (isMounted) {
          setData(homeData);
        }
      })
      .catch((err) => {
        if (isMounted) setError(err.message || 'Error loading content');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [retryKey]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-accent" />
        <p className="text-sm font-medium text-gray-400 animate-pulse">
          Curating the freshest tracks for you...
        </p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-4 text-center px-4">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-400 flex items-center justify-center border border-rose-500/20">
          <TrendingUp className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white">Could not load music</h3>
        <p className="text-xs text-gray-400 max-w-md">{error || 'Network error'}</p>
        <button
          onClick={() => setRetryKey((k) => k + 1)}
          className="px-4 py-2 rounded-full bg-accent text-accent-fg text-xs font-bold hover:bg-accent/90 transition-all shadow-lg shadow-accent/20"
        >
          Try Again
        </button>
      </div>
    );
  }

  // Existing catalog sections, with a new presentation.
  const heroItem = data.trending.find((item) => item.type === 'song' || item.type === 'album') || data.trending[0];
  const featuredSongs = data.trending.filter((item): item is Song => item.type === 'song');
  const featuredAlbums = data.trending.filter((item): item is Album => item.type === 'album').concat(data.albums);


  return (
    <div id="home-view">
      <div className="pgc-home-title">
        <h1>Discover</h1>
      </div>
      {heroItem && (
        <section id="hero-spotlight" className="home-hero">
          <div className="pgc-feature-copy">
            <p className="flex items-center gap-2 text-sm font-semibold text-accent mb-4">
              <Flame size={17} /> Trending now
              {heroItem.language && <span className="text-muted font-normal">· {heroItem.language}</span>}
            </p>
            <h2 className="line-clamp-2">{heroItem.title}</h2>
            <p className="text-muted mt-3 text-base line-clamp-2">
              {heroItem.subtitle || ('primary_artists' in heroItem && heroItem.primary_artists) || 'Featured music'}
            </p>
            <div className="pgc-feature-actions">
              {heroItem.type === 'song' ? (
                <>
                  <button className="pgc-primary" onClick={() => playSong(heroItem, featuredSongs)}><Play size={18} fill="currentColor" /> Play now</button>
                  <button className="pgc-secondary" onClick={() => addToQueue(heroItem)}><ListPlus size={18} /> Queue</button>
                </>
              ) : (
                <button className="pgc-primary" onClick={() => heroItem.type === 'album' ? onSelectAlbum(heroItem.id) : onSelectPlaylist(heroItem.id)}>
                  <Play size={18} fill="currentColor" /> {heroItem.type === 'album' ? 'View album' : 'View playlist'}
                </button>
              )}
            </div>
          </div>
          <div className="pgc-feature-art">
            {heroItem.image ? <img src={heroItem.image} alt={heroItem.title} referrerPolicy="no-referrer" fetchPriority="high" /> : <div className="h-full grid place-items-center text-muted"><Music size={64} /></div>}
          </div>
        </section>
      )}
      {featuredSongs.length > 0 && (
        <section id="trending-tracks-section" className="space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-3">
            <h2 className="pgc-section-title">Trending songs</h2>
            <button className="pgc-secondary shrink-0" onClick={() => playSong(featuredSongs[0], featuredSongs)}><Play size={15} fill="currentColor" /> Play all</button>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-1.5">
            {featuredSongs.slice(0, 10).map((song, idx) => (
              <SongRow key={`trending-song-${song.id}-${idx}`} song={song} index={idx} queueContext={featuredSongs} onAlbumClick={onSelectAlbum} onArtistClick={onSelectArtist} onAddToPlaylist={onAddToPlaylist} />
            ))}
          </div>
        </section>
      )}
      {!!data.charts?.length && (
        <section id="top-charts-section" className="space-y-4 min-w-0">
          <h2 className="pgc-section-title">Top charts & Top 50</h2>
          <div className="pgc-shelf">
            {data.charts.slice(0, 12).map(chart => <PlaylistCard key={chart.id} playlist={chart} onClick={() => onSelectPlaylist(chart.id)} />)}
          </div>
        </section>
      )}
      {!!featuredAlbums.length && (
        <section id="new-albums-section" className="space-y-4 min-w-0">
          <h2 className="pgc-section-title">New albums & singles</h2>
          <div className="pgc-shelf">
            {featuredAlbums.slice(0, 12).map((album, idx) => <AlbumCard key={`${album.id}-${idx}`} album={album} onClick={() => onSelectAlbum(album.id)} />)}
          </div>
        </section>
      )}
      {!!data.playlists?.length && (
        <section id="featured-playlists-section" className="space-y-4 min-w-0">
          <h2 className="pgc-section-title">Curated playlists</h2>
          <div className="pgc-shelf">
            {data.playlists.slice(0, 12).map(pl => <PlaylistCard key={pl.id} playlist={pl} onClick={() => onSelectPlaylist(pl.id)} />)}
          </div>
        </section>
      )}
      {!!data.artists?.length && (
        <section id="top-artists-section" className="space-y-4 min-w-0">
          <h2 className="pgc-section-title">Featured artists</h2>
          <div className="pgc-shelf">
            {data.artists.slice(0, 6).map(art => <ArtistCard key={art.id} artist={art} onClick={() => onSelectArtist(art.id || art.name)} />)}
          </div>
        </section>
      )}
    </div>
  );
};
