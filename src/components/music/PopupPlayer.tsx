import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  ChevronDown, Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1,
  Heart, Volume2, VolumeX, ListMusic, Mic2, Sparkles, Disc3, Sliders, Check,
  Music2, Share2, Plus, Download, Loader2, X,
} from 'lucide-react';
import { usePlayer } from '@/context/player-context';
import { QualitySetting, Song } from '@/lib/music/types';
import { downloadSongFile } from '@/lib/music/download';

interface PopupPlayerProps {
  onNavigateToArtist?: (artistId: string) => void;
  onNavigateToAlbum?: (albumId: string) => void;
}
type PlayerTab = 'player' | 'lyrics' | 'queue' | 'automix';
const tabs = [
  { id: 'player', title: 'Playing', icon: Disc3 },
  { id: 'queue', title: 'Queue', icon: ListMusic },
  { id: 'lyrics', title: 'Lyrics', icon: Mic2 },
  { id: 'automix', title: 'Mix', icon: Sparkles },
] as const;
const formatTime = (secs: number) => !Number.isFinite(secs) || secs < 0
  ? '0:00' : `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;

const TrackList = React.memo(function TrackList({ songs, currentIndex, onSelect }: {
  songs: Song[]; currentIndex: number; onSelect: (song: Song, index: number) => void;
}) {
  return (
    <div className="pgc-track-list">
      {songs.map((song, index) => (
        <button key={`${song.id}-${index}`} type="button" className="pgc-track-item" aria-current={index === currentIndex ? 'true' : undefined}
          onClick={() => onSelect(song, index)}>
          <span className="text-xs text-muted tabular w-6 shrink-0 text-center">{index + 1}</span>
          {song.image ? <img src={song.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" /> : <span className="pgc-track-fallback"><Music2 size={19} /></span>}
          <span className="flex-1 min-w-0">
            <span className="block font-semibold text-sm truncate">{song.title}</span>
            <span className="block text-xs text-muted truncate">{song.primary_artists || song.singers || song.album}</span>
          </span>
          <span className="text-xs text-muted tabular shrink-0">{formatTime(song.duration)}</span>
          <Play size={16} className="shrink-0" />
        </button>
      ))}
    </div>
  );
});

export const PopupPlayer: React.FC<PopupPlayerProps> = () => {
  const {
    currentSong, isPlaying, currentTime, duration, buffered, volume, isMuted,
    queue, queueIndex, repeatMode, isShuffled, quality, isLoadingSong, showPopupPlayer,
    isAutoGenreEnabled, currentGenre, autoGenreMix, togglePlay, nextTrack, prevTrack,
    seek, setVolume, toggleMute, setRepeatMode, toggleShuffle, setQuality, toggleLike,
    isLiked, setShowPopupPlayer, setIsAutoGenreEnabled, playSong,
    createUserPlaylist, addSongToUserPlaylist, userPlaylists,
  } = usePlayer();
  const [activeTab, setActiveTab] = useState<PlayerTab>('player');
  const [lyricsData, setLyricsData] = useState<{lyrics: string; copyright?: string} | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [showPlaylistMenu, setShowPlaylistMenu] = useState(false);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [copySuccess, setCopySuccess] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const playRef = useRef(playSong);
  playRef.current = playSong;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const mixRef = useRef(autoGenreMix);
  mixRef.current = autoGenreMix;
  const selectQueueSong = useCallback((song: Song) => {
    void playRef.current(song, queueRef.current, false);
  }, []);
  const selectMixSong = useCallback((song: Song) => {
    void playRef.current(song, [song, ...(mixRef.current?.songs || []).filter(s => s.id !== song.id)], false);
  }, []);
  const mixIndex = useMemo(() => autoGenreMix?.songs.findIndex(song => song.id === currentSong?.id) ?? -1, [autoGenreMix, currentSong?.id]);
  const visible = showPopupPlayer && !!currentSong;

  // A single scroll viewport for all tabs, while the dock remains mounted.
  useEffect(() => {
    if (!visible) return;
    const oldOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowPopupPlayer(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = oldOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus({ preventScroll: true });
      setShowQualityMenu(false);
      setShowPlaylistMenu(false);
      setActiveTab('player');
    };
  }, [visible, setShowPopupPlayer]);

  const switchTab = (tab: PlayerTab) => {
    if (tab === activeTab) return;
    setShowPlaylistMenu(false);
    setShowQualityMenu(false);
    setActiveTab(tab);
    if (contentRef.current) contentRef.current.scrollTop = 0;
  };

  const lyricsId = currentSong?.lyrics_id || currentSong?.id;
  useEffect(() => {
    if (!visible || activeTab !== 'lyrics' || !lyricsId) return;
    const controller = new AbortController();
    setIsLoadingLyrics(true);
    setLyricsData(null);
    fetch(`/api/lyrics/${lyricsId}`, { signal: controller.signal })
      .then(res => { if (!res.ok) throw new Error('Lyrics not available'); return res.json(); })
      .then(data => { if (!controller.signal.aborted) setLyricsData(data); })
      .catch(() => { if (!controller.signal.aborted) setLyricsData(null); })
      .finally(() => { if (!controller.signal.aborted) setIsLoadingLyrics(false); });
    return () => controller.abort();
  }, [lyricsId, activeTab, visible]);

  if (!visible || !currentSong) return null;
  const liked = isLiked(currentSong.id);
  const artist = currentSong.primary_artists || currentSong.singers || 'Unknown artist';
  const maxTime = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const position = maxTime ? Math.max(0, Math.min(maxTime, currentTime || 0)) : 0;
  const progress = maxTime ? position / maxTime * 100 : 0;
  const buffer = maxTime ? Math.max(progress, Math.min(100, (buffered || 0) / maxTime * 100)) : 0;
  const cycleRepeat = () => setRepeatMode(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off');

  const handleShare = async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(`Listening to "${currentSong.title}" by ${artist} on PGC MUSIC! ${window.location.origin}`);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2500);
    } catch (err) { console.warn('Share failed:', err); }
  };
  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try { await downloadSongFile(currentSong); }
    catch (err) { console.error('Download failed:', err); }
    finally { setDownloading(false); }
  };
  const handleCreateAndAdd = () => {
    if (!newPlaylistTitle.trim()) return;
    const pl = createUserPlaylist(newPlaylistTitle.trim());
    addSongToUserPlaylist(pl.id, currentSong);
    setNewPlaylistTitle('');
    setShowPlaylistMenu(false);
  };

  return (
    <div id="popup-player-overlay" onClick={e => { if (e.target === e.currentTarget) setShowPopupPlayer(false); }}>
      <div id="popup-player-modal" role="dialog" aria-modal="true" aria-label="Now playing">
        <div className="pgc-player-header">
          <button ref={closeRef} id="popup-player-minimize-btn" className="pgc-icon" aria-label="Minimize player" onClick={() => setShowPopupPlayer(false)}><ChevronDown size={26} /></button>
          <span className="pgc-playing-label min-w-0 flex-1 font-semibold text-sm">Playing</span>
          <button id="popup-automix-toggle-header" className="pgc-icon" title="Auto genre mix" aria-label="Auto genre mix" aria-pressed={isAutoGenreEnabled} onClick={() => setIsAutoGenreEnabled(!isAutoGenreEnabled)}><Sparkles size={20} /></button>
          {!currentSong.altId && <button id="popup-player-download-btn" className="pgc-icon" aria-label="Download MP3" title="Download MP3" disabled={downloading} onClick={handleDownload}>{downloading ? <Loader2 size={20} className="animate-spin" /> : <Download size={20}/>}</button>}
          <button id="popup-player-share-btn" className="pgc-icon" aria-label={copySuccess ? 'Link copied' : 'Share'} title="Share" onClick={handleShare}>{copySuccess ? <Check size={20}/> : <Share2 size={20}/>}</button>
          <div className="relative">
            <button id="popup-player-quality-btn" className="pgc-secondary !min-h-11 !px-3" aria-label="Audio quality" aria-expanded={showQualityMenu} onClick={() => setShowQualityMenu(!showQualityMenu)}><Sliders size={15}/><span>{quality.replace('kbps','k')}</span></button>
            {showQualityMenu && <div className="absolute right-0 top-full mt-2 z-30 p-2 w-44 rounded-2xl bg-surface border border-border shadow-xl">
              <p className="text-xs text-muted px-2 py-2">Audio quality</p>
              {(['320kbps','160kbps','96kbps'] as QualitySetting[]).map(q => (
                <button key={q} className="flex items-center justify-between min-h-11 w-full px-3 rounded-lg hover:bg-white/10" onClick={() => {setQuality(q);setShowQualityMenu(false);}}><span>{q.replace('kbps',' kbps')}</span>{q === quality && <Check size={16} className="text-accent"/>}</button>
              ))}
            </div>}
          </div>
        </div>
        <div className="pgc-player-tabbar" role="tablist" aria-label="Player views">
          {tabs.map(({ id, title, icon: Icon }) => <button key={id} id={`tab-btn-${id}`} role="tab" aria-selected={activeTab === id} onClick={() => switchTab(id)}><Icon size={17}/><span>{title}</span></button>)}
        </div>
        <div ref={contentRef} className="pgc-player-body" role="tabpanel">
          {activeTab === 'player' && (
            <div className="pgc-player-art-layout">
              <div className="pgc-player-art">
                {currentSong.image ? <img alt={currentSong.title} src={currentSong.image} referrerPolicy="no-referrer"/> : <div className="grid place-items-center h-full text-muted"><Music2 size={64}/></div>}
                {isLoadingSong && <div className="absolute inset-0 grid place-items-center bg-black/40"><Loader2 className="animate-spin" size={36}/></div>}
              </div>
              <div className="pgc-player-actionbar">
                <button className="pgc-secondary" aria-pressed={liked} onClick={() => toggleLike(currentSong)}><Heart size={17} fill={liked ? 'currentColor' : 'none'}/>{liked ? 'Liked' : 'Like'}</button>
                <button className="pgc-secondary" onClick={() => setShowPlaylistMenu(!showPlaylistMenu)} aria-expanded={showPlaylistMenu}><Plus size={17}/>Save</button>
                <button className="pgc-secondary" onClick={() => switchTab('automix')}><Sparkles size={17}/>Mix</button>
              </div>
              {showPlaylistMenu && <div className="w-full max-w-md bg-surface rounded-2xl border border-border p-3">
                <div className="flex items-center justify-between"><h3 className="font-semibold">Add to playlist</h3><button className="pgc-icon" aria-label="Close playlists" onClick={() => setShowPlaylistMenu(false)}><X size={18}/></button></div>
                <div className="max-h-32 overflow-y-auto">{userPlaylists.map(pl => <button key={pl.id} className="w-full text-left min-h-11 px-3 rounded-lg truncate hover:bg-white/10" onClick={() => {addSongToUserPlaylist(pl.id,currentSong);setShowPlaylistMenu(false);}}>{pl.title}</button>)}</div>
                <form className="flex gap-2 mt-2" onSubmit={e => {e.preventDefault();handleCreateAndAdd();}}><input aria-label="New playlist name" placeholder="New playlist" className="min-w-0 flex-1 rounded-lg bg-bg border border-border px-3 text-base" value={newPlaylistTitle} onChange={e => setNewPlaylistTitle(e.target.value)}/><button className="pgc-primary" type="submit">Create</button></form>
              </div>}
            </div>
          )}
          {activeTab === 'queue' && <>
            <div className="flex items-center justify-between gap-3 max-w-[650px] mx-auto mb-3"><h3 className="text-lg font-semibold">Play queue</h3><span className="text-xs text-muted tabular">{queue.length} tracks · {queueIndex + 1} playing</span></div>
            {queue.length ? <TrackList songs={queue} currentIndex={queueIndex} onSelect={selectQueueSong}/> : <p className="text-center text-muted py-10">Your queue is empty.</p>}
          </>}
          {activeTab === 'automix' && <>
            <div className="flex items-center justify-between gap-3 max-w-[650px] mx-auto p-3 mb-3 bg-surface rounded-xl border border-border">
              <div className="min-w-0"><h3 className="font-semibold truncate">{currentGenre?.name || 'Auto Genre Mix'}</h3><p className="text-sm text-muted line-clamp-2">Similar tracks for {currentSong.title}</p></div>
              <button id="automix-toggle-inner" className="pgc-secondary shrink-0" aria-pressed={isAutoGenreEnabled} onClick={() => setIsAutoGenreEnabled(!isAutoGenreEnabled)}>{isAutoGenreEnabled ? 'On' : 'Off'}</button>
            </div>
            {autoGenreMix?.songs.length ? <TrackList songs={autoGenreMix.songs} currentIndex={mixIndex} onSelect={selectMixSong}/> : <p className="text-center text-muted py-10">{isAutoGenreEnabled ? 'Finding matching genre tracks…' : 'Auto mix is off.'}</p>}
          </>}
          {activeTab === 'lyrics' && (
            isLoadingLyrics ? <div className="text-center py-12 text-muted"><Loader2 size={28} className="animate-spin mx-auto mb-3"/>Loading lyrics…</div> :
            lyricsData?.lyrics ? <div className="max-w-lg mx-auto py-4 space-y-4">{lyricsData.lyrics.split('\n').map((line,idx) => <p key={idx} className="text-xl font-semibold leading-relaxed">{line || '\u00a0'}</p>)}{lyricsData.copyright && <p className="text-xs text-muted">{lyricsData.copyright}</p>}</div>
            : <p className="text-center text-muted py-12">No lyrics available.</p>
          )}
        </div>
        <div className="pgc-player-dock">
          <div className="pgc-dock-inner">
            <div className="pgc-player-song">
              {currentSong.image && <img src={currentSong.image} alt="" referrerPolicy="no-referrer"/>}
              <div className="min-w-0 flex-1">
                <h2 id="popup-song-title" className="truncate">{currentSong.title}</h2>
                <p className="truncate">{artist}{currentSong.album ? ` · ${currentSong.album}` : ''}</p>
              </div>
              <button id="popup-player-like-btn" className="pgc-icon" aria-label={liked ? 'Unlike track' : 'Like track'} aria-pressed={liked} onClick={() => toggleLike(currentSong)}><Heart size={22} fill={liked ? 'currentColor' : 'none'}/></button>
            </div>
            <input id="popup-scrub-bar" type="range" min={0} max={maxTime || 1} step={0.1} value={position} disabled={!maxTime} onChange={e => seek(Number(e.target.value))} aria-label="Playback position" className="pgc-progress" style={{'--progress': `${progress}%`, '--buffered': `${buffer}%`} as React.CSSProperties}/>
            <div className="flex justify-between text-xs text-muted tabular-nums"><span>{formatTime(position)}</span><span>{formatTime(maxTime)}</span></div>
            <div id="immersive-controls" className="pgc-transport">
              <button id="popup-shuffle-btn" className="pgc-icon" aria-label="Shuffle" aria-pressed={isShuffled} onClick={toggleShuffle}><Shuffle size={21}/></button>
              <button id="popup-prev-track-btn" className="pgc-icon" aria-label="Previous track" onClick={prevTrack}><SkipBack size={30} fill="currentColor"/></button>
              <button id="popup-play-pause-btn" className="pgc-play" aria-label={isPlaying ? 'Pause' : 'Play'} disabled={isLoadingSong} onClick={togglePlay}>{isLoadingSong ? <Loader2 size={32} className="animate-spin"/> : isPlaying ? <Pause size={32} fill="currentColor"/> : <Play size={32} fill="currentColor"/>}</button>
              <button id="popup-next-track-btn" className="pgc-icon" aria-label="Next track" onClick={nextTrack}><SkipForward size={30} fill="currentColor"/></button>
              <button id="popup-repeat-btn" className="pgc-icon" aria-label={`Repeat: ${repeatMode}`} aria-pressed={repeatMode !== 'off'} onClick={cycleRepeat}>{repeatMode === 'one' ? <Repeat1 size={21}/> : <Repeat size={21}/>}</button>
            </div>
            <div className="pgc-player-volume">
              <button id="popup-volume-btn" className="pgc-icon" aria-label={isMuted ? 'Unmute' : 'Mute'} onClick={toggleMute}>{isMuted || !volume ? <VolumeX size={19}/> : <Volume2 size={19}/>}</button>
              <input id="popup-volume-slider" type="range" min="0" max="1" step=".01" value={isMuted ? 0 : volume} aria-label="Volume" onChange={e => setVolume(Number(e.target.value))}/>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
