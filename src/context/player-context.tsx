import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { Song, QualitySetting, RepeatMode, UserPlaylist } from '@/lib/music/types';
import { detectSongGenre, fetchGenreAutoPlaylist, GenreInfo } from '@/lib/music/genre-detector';

interface AutoGenreMix {
  genreKey: string;
  name: string;
  tag: string;
  color: string;
  songs: Song[];
}

interface PlayerContextType {
  currentSong: Song | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  volume: number;
  isMuted: boolean;
  queue: Song[];
  queueIndex: number;
  repeatMode: RepeatMode;
  isShuffled: boolean;
  quality: QualitySetting;
  infinityPlay: boolean;
  likedSongs: Song[];
  userPlaylists: UserPlaylist[];
  history: Song[];
  showLyrics: boolean;
  showQueue: boolean;
  isLoadingSong: boolean;
  showPopupPlayer: boolean;
  isAutoGenreEnabled: boolean;
  currentGenre: GenreInfo | null;
  autoGenreMix: AutoGenreMix | null;
  
  // Actions
  playSong: (song: Song, newQueue?: Song[], openPopup?: boolean) => Promise<void>;
  togglePlay: () => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (time: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setRepeatMode: (mode: RepeatMode) => void;
  toggleShuffle: () => void;
  setQuality: (quality: QualitySetting) => void;
  setInfinityPlay: (val: boolean) => void;
  toggleLike: (song: Song) => void;
  isLiked: (songId: string) => boolean;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  setShowLyrics: (val: boolean) => void;
  setShowQueue: (val: boolean) => void;
  setShowPopupPlayer: (val: boolean) => void;
  setIsAutoGenreEnabled: (val: boolean) => void;
  createUserPlaylist: (title: string, description?: string) => UserPlaylist;
  deleteUserPlaylist: (id: string) => void;
  addSongToUserPlaylist: (playlistId: string, song: Song) => void;
  removeSongFromUserPlaylist: (playlistId: string, songId: string) => void;
}

const PlayerContext = createContext<PlayerContextType | null>(null);

const STORAGE_KEYS = {
  LIKED: 'gulshanmusic_liked_songs_v1',
  HISTORY: 'gulshanmusic_history_songs_v1',
  PLAYLISTS: 'gulshanmusic_user_playlists_v1',
  QUALITY: 'gulshanmusic_quality_v1',
  VOLUME: 'gulshanmusic_volume_v1',
  INFINITY: 'gulshanmusic_infinity_v1',
  AUTO_GENRE: 'gulshanmusic_auto_genre_v1',
};

// Backwards compatibility loader
function getStoredItem(key: string, ...fallbackKeys: string[]) {
  if (typeof window === 'undefined') return null;
  try {
    const item = localStorage.getItem(key);
    if (item !== null) return item;
    for (const fallback of fallbackKeys) {
      const val = localStorage.getItem(fallback);
      if (val !== null) return val;
    }
  } catch {
    return null;
  }
  return null;
}

function toPlayableSrc(url: string): string {
  if (!url) return '';
  if (url.startsWith('/api/stream')) return url;
  return `/api/stream?url=${encodeURIComponent(url)}`;
}

// --- Secondary-catalog playback engine -------------------------------------
// Songs sourced from the secondary catalog carry an `altId` instead of a
// regular direct-stream URL. Those are played back through the official,
// sanctioned embeddable player for that catalog (loaded lazily, hidden
// off-screen) instead of the plain <audio> element used everywhere else.
const ALT_EMBED_CONTAINER_ID = 'alt-embed-player-host';
const ALT_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';

let altApiLoadPromise: Promise<void> | null = null;

function loadAltPlayerApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if ((window as any).YT && (window as any).YT.Player) return Promise.resolve();
  if (altApiLoadPromise) return altApiLoadPromise;

  altApiLoadPromise = new Promise((resolve) => {
    const prevReady = (window as any).onYouTubeIframeAPIReady;
    (window as any).onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve();
    };
    const existing = document.querySelector(`script[src="${ALT_IFRAME_API_SRC}"]`);
    if (!existing) {
      const script = document.createElement('script');
      script.src = ALT_IFRAME_API_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
  });
  return altApiLoadPromise;
}

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentSong, setCurrentSong] = useState<Song | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(0);
  const [buffered, setBuffered] = useState<number>(0);
  const [volume, setVolumeState] = useState<number>(() => {
    const saved = getStoredItem(STORAGE_KEYS.VOLUME, 'aurastream_volume_v1', 'jiosaavn_volume_v1');
    return saved ? Number(saved) : 0.85;
  });
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [queue, setQueue] = useState<Song[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [originalQueue, setOriginalQueue] = useState<Song[]>([]);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isShuffled, setIsShuffled] = useState<boolean>(false);
  const [quality, setQualityState] = useState<QualitySetting>(() => {
    return (getStoredItem(STORAGE_KEYS.QUALITY, 'aurastream_quality_v1', 'jiosaavn_quality_v1') as QualitySetting) || '320kbps';
  });
  const [infinityPlay, setInfinityPlayState] = useState<boolean>(() => {
    const saved = getStoredItem(STORAGE_KEYS.INFINITY, 'aurastream_infinity_v1', 'jiosaavn_infinity_v1');
    return saved !== null ? saved === 'true' : true;
  });
  const [isAutoGenreEnabled, setIsAutoGenreEnabledState] = useState<boolean>(() => {
    const saved = getStoredItem(STORAGE_KEYS.AUTO_GENRE, 'aurastream_auto_genre_v1');
    return saved !== null ? saved === 'true' : true;
  });

  const [likedSongs, setLikedSongs] = useState<Song[]>(() => {
    try {
      const saved = getStoredItem(STORAGE_KEYS.LIKED, 'aurastream_liked_songs_v1', 'jiosaavn_liked_songs_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [history, setHistory] = useState<Song[]>(() => {
    try {
      const saved = getStoredItem(STORAGE_KEYS.HISTORY, 'aurastream_history_songs_v1', 'jiosaavn_history_songs_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [userPlaylists, setUserPlaylists] = useState<UserPlaylist[]>(() => {
    try {
      const saved = getStoredItem(STORAGE_KEYS.PLAYLISTS, 'aurastream_user_playlists_v1', 'jiosaavn_user_playlists_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [showLyrics, setShowLyrics] = useState<boolean>(false);
  const [showQueue, setShowQueue] = useState<boolean>(false);
  const [showPopupPlayer, setShowPopupPlayer] = useState<boolean>(false);
  const [isLoadingSong, setIsLoadingSong] = useState<boolean>(false);
  
  // Smart Genre Auto Playlist state
  const [currentGenre, setCurrentGenre] = useState<GenreInfo | null>(null);
  const [autoGenreMix, setAutoGenreMix] = useState<AutoGenreMix | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentSongRef = useRef<Song | null>(null);
  const queueRef = useRef<Song[]>([]);
  const queueIndexRef = useRef<number>(-1);
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const isAutoGenreEnabledRef = useRef<boolean>(isAutoGenreEnabled);
  const autoGenreMixRef = useRef<AutoGenreMix | null>(null);

  // Secondary-catalog embedded player (see loadAltPlayerApi above)
  const altPlayerRef = useRef<any>(null);
  const altPlayerReadyRef = useRef<boolean>(false);
  const altProgressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handleSongEndedRef = useRef<() => void>(() => {});

  // Keep refs in sync
  currentSongRef.current = currentSong;
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  isAutoGenreEnabledRef.current = isAutoGenreEnabled;
  autoGenreMixRef.current = autoGenreMix;

  // Initialize audio element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;

    const onTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
      if (audio.buffered.length > 0) {
        setBuffered(audio.buffered.end(audio.buffered.length - 1));
      }
    };

    const onLoadedMetadata = () => {
      setDuration(audio.duration || 0);
      setIsLoadingSong(false);
    };

    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onWaiting = () => setIsLoadingSong(true);
    const onPlaying = () => {
      setIsLoadingSong(false);
      setIsPlaying(!audio.paused);
    };

    // Reconcile native media state after an OS/browser background transition.
    // Never restart a track automatically when returning to the page.
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !currentSongRef.current || currentSongRef.current.altId) return;
      setIsPlaying(!audio.paused && !audio.ended);
      if (Number.isFinite(audio.currentTime)) setCurrentTime(audio.currentTime);
      if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA || audio.paused) setIsLoadingSong(false);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onEnded = () => {
      handleSongEndedRef.current();
    };

    const onError = (e: Event) => {
      console.warn('Audio playback error encountered:', e);
      setIsLoadingSong(false);
      setIsPlaying(false);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.pause();
    };
  }, []);

  // Initialize secondary-catalog embedded player (hidden, audio-only usage)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    let host = document.getElementById(ALT_EMBED_CONTAINER_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = ALT_EMBED_CONTAINER_ID;
      host.style.position = 'fixed';
      host.style.width = '1px';
      host.style.height = '1px';
      host.style.opacity = '0';
      host.style.pointerEvents = 'none';
      host.style.bottom = '0';
      host.style.left = '0';
      document.body.appendChild(host);
    }
    const mountId = `${ALT_EMBED_CONTAINER_ID}-inner`;
    if (!document.getElementById(mountId)) {
      const inner = document.createElement('div');
      inner.id = mountId;
      host.appendChild(inner);
    }

    loadAltPlayerApi().then(() => {
      if (cancelled) return;
      const YT = (window as any).YT;
      if (!YT || altPlayerRef.current) return;
      altPlayerRef.current = new YT.Player(mountId, {
        height: '0',
        width: '0',
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1 },
        events: {
          onReady: () => {
            altPlayerReadyRef.current = true;
          },
          onStateChange: (e: any) => {
            // 1 = playing, 2 = paused, 0 = ended, 3 = buffering
            if (e.data === 1) {
              setIsPlaying(true);
              setIsLoadingSong(false);
              const dur = altPlayerRef.current?.getDuration?.() || 0;
              if (dur) setDuration(dur);
            } else if (e.data === 2) {
              setIsPlaying(false);
            } else if (e.data === 3) {
              setIsLoadingSong(true);
            } else if (e.data === 0) {
              handleSongEndedRef.current();
            }
          },
          onError: () => {
            setIsLoadingSong(false);
            setIsPlaying(false);
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Poll playback position while an alt-catalog track is active (this
  // player exposes no timeupdate-style event, so we sample it instead).
  useEffect(() => {
    const isAlt = !!currentSong?.altId;
    if (altProgressIntervalRef.current) {
      clearInterval(altProgressIntervalRef.current);
      altProgressIntervalRef.current = null;
    }
    if (isAlt && isPlaying) {
      altProgressIntervalRef.current = setInterval(() => {
        const player = altPlayerRef.current;
        if (!player || typeof player.getCurrentTime !== 'function') return;
        setCurrentTime(player.getCurrentTime() || 0);
        setBuffered(player.getCurrentTime() || 0);
        const dur = player.getDuration?.() || 0;
        if (dur) setDuration(dur);
      }, 500);
    }
    return () => {
      if (altProgressIntervalRef.current) {
        clearInterval(altProgressIntervalRef.current);
        altProgressIntervalRef.current = null;
      }
    };
  }, [currentSong?.altId, isPlaying]);

  // Save changes to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.LIKED, JSON.stringify(likedSongs));
  }, [likedSongs]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
  }, [history]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PLAYLISTS, JSON.stringify(userPlaylists));
  }, [userPlaylists]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.QUALITY, quality);
  }, [quality]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.VOLUME, String(volume));
  }, [volume]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.INFINITY, String(infinityPlay));
  }, [infinityPlay]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.AUTO_GENRE, String(isAutoGenreEnabled));
  }, [isAutoGenreEnabled]);

  // Helper to determine the best stream URL based on quality setting
  const getSelectedStreamUrl = useCallback(
    (song: Song): string => {
      if (!song) return '';
      if (song.stream_qualities && song.stream_qualities.length > 0) {
        const match = song.stream_qualities.find((q) => q.quality === quality);
        if (match?.url) return match.url;
        // Fallback hierarchy
        const fallback320 = song.stream_qualities.find((q) => q.quality === '320kbps');
        if (fallback320?.url) return fallback320.url;
        const fallback160 = song.stream_qualities.find((q) => q.quality === '160kbps');
        if (fallback160?.url) return fallback160.url;
        return song.stream_qualities[0].url;
      }
      return song.media_url || '';
    },
    [quality]
  );

  // Trigger genre detection & auto-playlist fetching
  const syncAutoGenrePlaylist = useCallback(async (song: Song, existingQueue: Song[]) => {
    if (!song) return;
    const genre = detectSongGenre(song);
    setCurrentGenre(genre);

    if (!isAutoGenreEnabledRef.current) return;

    try {
      const existingIds = existingQueue.map((s) => s.id);
      const genreTracks = await fetchGenreAutoPlaylist(song, existingIds);
      if (genreTracks.length > 0) {
        const newMix: AutoGenreMix = {
          genreKey: genre.genreKey,
          name: genre.name,
          tag: genre.tag,
          color: genre.color,
          songs: genreTracks,
        };
        setAutoGenreMix(newMix);

        // If current queue only had 1 song (or no preset list), automatically append genre tracks to queue
        if (existingQueue.length <= 2) {
          setQueue((prev) => {
            const seen = new Set(prev.map((s) => s.id));
            const fresh = genreTracks.filter((t) => !seen.has(t.id));
            return [...prev, ...fresh];
          });
        }
      }
    } catch (err) {
      console.warn('Auto genre mix sync error:', err);
    }
  }, []);

  // Play a song (opens popup player by default as requested)
  const playSong = async (song: Song, newQueue?: Song[], openPopup: boolean = true) => {
    if (!song) return;
    setIsLoadingSong(true);

    if (openPopup) {
      setShowPopupPlayer(true);
    }

    let resolvedSong = song;

    // If song does not have media_url, fetch full details (not applicable to
    // secondary-catalog songs - they're already fully resolved from search).
    if (
      !song.altId &&
      (!song.media_url || (song.stream_qualities && song.stream_qualities.length === 0))
    ) {
      try {
        const res = await fetch(`/api/song/${song.id}`);
        if (res.ok) {
          const detail = await res.json();
          if (detail && detail.media_url) {
            resolvedSong = { ...song, ...detail };
          }
        }
      } catch (err) {
        console.error('Failed to fetch song detail:', err);
      }
    }

    const isAlt = !!resolvedSong.altId;
    const streamUrl = isAlt ? resolvedSong.altId! : getSelectedStreamUrl(resolvedSong);
    if (!streamUrl) {
      console.warn('No playable stream URL found for song:', resolvedSong.title);
      setIsLoadingSong(false);
      return;
    }

    setCurrentSong(resolvedSong);

    // Update history
    setHistory((prev) => {
      const filtered = prev.filter((s) => s.id !== resolvedSong.id);
      return [resolvedSong, ...filtered].slice(0, 50);
    });

    let currentQueueState: Song[] = [];

    // Update queue if provided
    if (newQueue && newQueue.length > 0) {
      const idx = newQueue.findIndex((s) => s.id === resolvedSong.id);
      currentQueueState = newQueue;
      setQueue(newQueue);
      setOriginalQueue(newQueue);
      setQueueIndex(idx >= 0 ? idx : 0);
    } else {
      // If current song is not in queue, add it
      setQueue((prevQueue) => {
        const idx = prevQueue.findIndex((s) => s.id === resolvedSong.id);
        if (idx === -1) {
          const updated = [...prevQueue, resolvedSong];
          setQueueIndex(updated.length - 1);
          currentQueueState = updated;
          return updated;
        } else {
          setQueueIndex(idx);
          currentQueueState = prevQueue;
          return prevQueue;
        }
      });
    }

    // Trigger Genre Auto-Playlist detection & background generation
    syncAutoGenrePlaylist(resolvedSong, currentQueueState);

    if (isAlt) {
      // Pause the regular <audio> element so both engines never overlap.
      if (audioRef.current) audioRef.current.pause();
      setDuration(0);
      setCurrentTime(0);
      try {
        await loadAltPlayerApi();
        const player = altPlayerRef.current;
        if (player && typeof player.loadVideoById === 'function') {
          player.loadVideoById(resolvedSong.altId);
          player.setVolume(Math.round((isMuted ? 0 : volume) * 100));
          player.playVideo();
        } else {
          console.warn('Secondary playback engine is not ready yet');
          setIsPlaying(false);
        }
      } catch (err) {
        console.error('Secondary playback error:', err);
        setIsPlaying(false);
      } finally {
        setIsLoadingSong(false);
      }
      return;
    }

    // Regular playback engine: pause the alt engine if it was active.
    if (altPlayerRef.current && typeof altPlayerRef.current.pauseVideo === 'function') {
      altPlayerRef.current.pauseVideo();
    }

    if (audioRef.current) {
      try {
        audioRef.current.src = toPlayableSrc(streamUrl);
        audioRef.current.currentTime = 0;
        await audioRef.current.play();
        setIsPlaying(true);
      } catch (err) {
        console.error('Playback error:', err);
        try {
          if (audioRef.current) {
            audioRef.current.src = streamUrl;
            await audioRef.current.play();
            setIsPlaying(true);
          }
        } catch (subErr) {
          console.error('Direct playback also failed:', subErr);
          setIsPlaying(false);
        }
      } finally {
        setIsLoadingSong(false);
      }
    }
  };

  // Toggle play/pause
  const togglePlay = () => {
    if (!currentSong) return;
    if (currentSong.altId) {
      const player = altPlayerRef.current;
      if (!player) return;
      if (isPlaying) {
        player.pauseVideo?.();
        setIsPlaying(false);
      } else {
        player.playVideo?.();
        setIsPlaying(true);
      }
      return;
    }
    if (!audioRef.current) return;
    if (!audioRef.current.paused) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch((e) => console.warn('Play interrupted:', e));
    }
  };

  // Next Track with Smart Genre Autoplay Support
  const nextTrack = useCallback(() => {
    const curQueue = queueRef.current;
    const curIdx = queueIndexRef.current;
    const curSong = currentSongRef.current;

    if (curQueue.length === 0) return;

    if (repeatMode === 'one') {
      if (curSong?.altId && altPlayerRef.current) {
        altPlayerRef.current.seekTo?.(0, true);
        altPlayerRef.current.playVideo?.();
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(console.warn);
      }
      return;
    }

    const nextIdx = curIdx + 1;
    if (nextIdx < curQueue.length) {
      setQueueIndex(nextIdx);
      playSong(curQueue[nextIdx], undefined, false);
    } else if (repeatMode === 'all') {
      setQueueIndex(0);
      playSong(curQueue[0], undefined, false);
    } else if (isAutoGenreEnabledRef.current && curSong) {
      // Smart Auto Genre Playback: Fetch next seamless songs from genre auto-playlist
      const mix = autoGenreMixRef.current;
      const unplayedGenreSongs = mix?.songs.filter(
        (s) => !curQueue.some((qSong) => qSong.id === s.id)
      ) || [];

      if (unplayedGenreSongs.length > 0) {
        const nextSong = unplayedGenreSongs[0];
        const updatedQueue = [...curQueue, ...unplayedGenreSongs];
        setQueue(updatedQueue);
        setQueueIndex(nextIdx);
        playSong(nextSong, undefined, false);
      } else {
        // Fetch more genre recommendations on the fly
        fetchGenreAutoPlaylist(curSong, curQueue.map((s) => s.id)).then((newSongs) => {
          if (newSongs.length > 0) {
            const nextSong = newSongs[0];
            const updatedQueue = [...curQueue, ...newSongs];
            setQueue(updatedQueue);
            setQueueIndex(nextIdx);
            playSong(nextSong, undefined, false);
          } else if (infinityPlay) {
            // Fallback recommendation
            fetch(`/api/recommendations/${curSong.id}`)
              .then((r) => r.json())
              .then((data) => {
                if (Array.isArray(data.results) && data.results.length > 0) {
                  const fallbackSongs = data.results.filter(
                    (rSong: Song) => !curQueue.some((qSong) => qSong.id === rSong.id)
                  );
                  if (fallbackSongs.length > 0) {
                    const updatedQueue = [...curQueue, ...fallbackSongs];
                    setQueue(updatedQueue);
                    setQueueIndex(nextIdx);
                    playSong(updatedQueue[nextIdx], undefined, false);
                  }
                }
              })
              .catch(console.error);
          }
        });
      }
    } else if (infinityPlay && curSong) {
      // General Infinity Play
      fetch(`/api/recommendations/${curSong.id}`)
        .then((r) => r.json())
        .then((data) => {
          if (Array.isArray(data.results) && data.results.length > 0) {
            const newSongs = data.results.filter(
              (rSong: Song) => !curQueue.some((qSong) => qSong.id === rSong.id)
            );
            if (newSongs.length > 0) {
              const updatedQueue = [...curQueue, ...newSongs];
              setQueue(updatedQueue);
              setQueueIndex(nextIdx);
              playSong(updatedQueue[nextIdx], undefined, false);
            }
          }
        })
        .catch(console.error);
    }
  }, [repeatMode, infinityPlay, playSong]);

  // Previous Track
  const prevTrack = useCallback(() => {
    const isAlt = !!currentSongRef.current?.altId;
    const curTime = isAlt
      ? altPlayerRef.current?.getCurrentTime?.() || 0
      : audioRef.current?.currentTime || 0;

    if (curTime > 3) {
      if (isAlt) altPlayerRef.current?.seekTo?.(0, true);
      else if (audioRef.current) audioRef.current.currentTime = 0;
      return;
    }

    if (queue.length === 0) return;
    const prevIdx = queueIndex - 1;
    if (prevIdx >= 0) {
      setQueueIndex(prevIdx);
      playSong(queue[prevIdx], undefined, false);
    } else if (isAlt) {
      altPlayerRef.current?.seekTo?.(0, true);
    } else if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
  }, [queue, queueIndex, playSong]);

  // Handle song ended
  const handleSongEnded = useCallback(() => {
    const curSong = currentSongRef.current;
    if (repeatMode === 'one') {
      if (curSong?.altId && altPlayerRef.current) {
        altPlayerRef.current.seekTo?.(0, true);
        altPlayerRef.current.playVideo?.();
      } else if (audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(console.warn);
      }
    } else {
      nextTrack();
    }
  }, [repeatMode, nextTrack]);
  handleSongEndedRef.current = handleSongEnded;

  // Seek
  const seek = (time: number) => {
    if (currentSong?.altId) {
      altPlayerRef.current?.seekTo?.(time, true);
      setCurrentTime(time);
      return;
    }
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  // Volume
  const setVolume = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    setVolumeState(clamped);
    const effective = isMuted ? 0 : clamped;
    if (audioRef.current) {
      audioRef.current.volume = effective;
    }
    altPlayerRef.current?.setVolume?.(Math.round(effective * 100));
  };

  // Toggle Mute
  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    const effective = nextMuted ? 0 : volume;
    if (audioRef.current) {
      audioRef.current.volume = effective;
    }
    altPlayerRef.current?.setVolume?.(Math.round(effective * 100));
  };

  // Shuffle toggle
  const toggleShuffle = () => {
    if (!isShuffled) {
      if (queue.length > 1) {
        const current = currentSong;
        const remaining = queue.filter((s) => s.id !== current?.id);
        // Fisher-Yates shuffle
        for (let i = remaining.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
        }
        const shuffledQueue = current ? [current, ...remaining] : remaining;
        setQueue(shuffledQueue);
        setQueueIndex(0);
      }
      setIsShuffled(true);
    } else {
      // Restore original queue
      setQueue(originalQueue);
      if (currentSong) {
        const idx = originalQueue.findIndex((s) => s.id === currentSong.id);
        setQueueIndex(idx >= 0 ? idx : 0);
      }
      setIsShuffled(false);
    }
  };

  // Switch Quality during playback seamlessly
  const setQuality = (newQuality: QualitySetting) => {
    setQualityState(newQuality);
    if (currentSong?.altId) return; // secondary catalog has a single fixed quality
    if (currentSong && audioRef.current) {
      const curTime = audioRef.current.currentTime;
      const wasPlaying = !audioRef.current.paused;

      const dummySong = { ...currentSong };
      const newUrl =
        dummySong.stream_qualities?.find((q) => q.quality === newQuality)?.url ||
        dummySong.media_url;

      if (newUrl && newUrl !== audioRef.current.src) {
        audioRef.current.src = toPlayableSrc(newUrl);
        audioRef.current.currentTime = curTime;
        if (wasPlaying) {
          audioRef.current.play().catch(console.warn);
        }
      }
    }
  };

  // Like / Favorite toggle
  const toggleLike = (song: Song) => {
    if (!song) return;
    setLikedSongs((prev) => {
      const exists = prev.some((s) => s.id === song.id);
      if (exists) {
        return prev.filter((s) => s.id !== song.id);
      } else {
        return [song, ...prev];
      }
    });
  };

  const isLiked = (songId: string) => {
    return likedSongs.some((s) => s.id === songId);
  };

  // Queue actions
  const addToQueue = (song: Song) => {
    setQueue((prev) => [...prev, song]);
    setOriginalQueue((prev) => [...prev, song]);
  };

  const removeFromQueue = (index: number) => {
    setQueue((prev) => prev.filter((_, i) => i !== index));
    if (index < queueIndex) {
      setQueueIndex((prev) => Math.max(0, prev - 1));
    }
  };

  const clearQueue = () => {
    if (currentSong) {
      setQueue([currentSong]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(-1);
    }
  };

  // Playlist management
  const createUserPlaylist = (title: string, description: string = ''): UserPlaylist => {
    const newPl: UserPlaylist = {
      id: 'pl_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
      title: title.trim() || 'My Playlist',
      description: description.trim(),
      createdAt: Date.now(),
      songs: [],
    };
    setUserPlaylists((prev) => [newPl, ...prev]);
    return newPl;
  };

  const deleteUserPlaylist = (id: string) => {
    setUserPlaylists((prev) => prev.filter((p) => p.id !== id));
  };

  const addSongToUserPlaylist = (playlistId: string, song: Song) => {
    setUserPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        if (pl.songs.some((s) => s.id === song.id)) return pl;
        return { ...pl, songs: [...pl.songs, song] };
      })
    );
  };

  const removeSongFromUserPlaylist = (playlistId: string, songId: string) => {
    setUserPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        return { ...pl, songs: pl.songs.filter((s) => s.id !== songId) };
      })
    );
  };

  const mediaActionsRef = useRef({ togglePlay, nextTrack, prevTrack, seek, isPlaying });
  mediaActionsRef.current = { togglePlay, nextTrack, prevTrack, seek, isPlaying };

  // Android / PWA media controls. This lets Chrome and an installed PWA
  // expose PGC MUSIC on the lock screen and notification shade.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    const mediaSession = navigator.mediaSession;

    if (!currentSong) {
      mediaSession.metadata = null;
      return;
    }

    const artwork = currentSong.image
      ? [{ src: currentSong.image, sizes: '512x512' }]
      : [{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' }];

    // A malformed artwork URL must not prevent OS transport controls.
    if (typeof MediaMetadata !== 'undefined') {
      const metadata = {
        title: currentSong.title || 'PGC MUSIC',
        artist: currentSong.primary_artists || currentSong.singers || currentSong.subtitle || 'PGC MUSIC',
        album: currentSong.album || 'PGC MUSIC',
      };
      try {
        mediaSession.metadata = new MediaMetadata({ ...metadata, artwork });
      } catch {
        mediaSession.metadata = new MediaMetadata(metadata);
      }
    }

    const safeSetAction = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        mediaSession.setActionHandler(action, handler);
      } catch {
        // Some Android/Chrome versions don't support every action.
      }
    };

    safeSetAction('play', () => {
      if (currentSongRef.current?.altId) {
        if (!mediaActionsRef.current.isPlaying) mediaActionsRef.current.togglePlay();
        return;
      }
      const audio = audioRef.current;
      if (audio?.paused) void audio.play().catch(err => console.warn('Media play interrupted:', err));
    });
    safeSetAction('pause', () => {
      if (currentSongRef.current?.altId) {
        if (mediaActionsRef.current.isPlaying) mediaActionsRef.current.togglePlay();
        return;
      }
      audioRef.current?.pause();
    });
    safeSetAction('previoustrack', () => mediaActionsRef.current.prevTrack());
    safeSetAction('nexttrack', () => mediaActionsRef.current.nextTrack());
    safeSetAction('seekbackward', (details) => {
      const step = details.seekOffset ?? 10;
      mediaActionsRef.current.seek(Math.max(0, currentTimeRef.current - step));
    });
    safeSetAction('seekforward', (details) => {
      const step = details.seekOffset ?? 10;
      const now = currentTimeRef.current;
      const total = durationRef.current;
      mediaActionsRef.current.seek(total > 0 ? Math.min(total, now + step) : now + step);
    });
    safeSetAction('seekto', (details) => {
      if (typeof details.seekTime === 'number') mediaActionsRef.current.seek(details.seekTime);
    });


    return () => {
      safeSetAction('play', null);
      safeSetAction('pause', null);
      safeSetAction('previoustrack', null);
      safeSetAction('nexttrack', null);
      safeSetAction('seekbackward', null);
      safeSetAction('seekforward', null);
      safeSetAction('seekto', null);
    };
  }, [currentSong]);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = currentSong ? (isPlaying ? 'playing' : 'paused') : 'none';
    }
  }, [currentSong, isPlaying]);

  // Keep the notification / lock-screen seek bar synchronized without
  // interrupting playback when Chrome is backgrounded.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (!currentSong || !Number.isFinite(duration) || duration <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: 1,
        position: Math.min(Math.max(currentTime, 0), duration),
      });
    } catch {
      // Ignore transient metadata/position errors while a new track loads.
    }
  }, [currentSong, currentTime, duration]);

  return (
    <PlayerContext.Provider
      value={{
        currentSong,
        isPlaying,
        currentTime,
        duration,
        buffered,
        volume,
        isMuted,
        queue,
        queueIndex,
        repeatMode,
        isShuffled,
        quality,
        infinityPlay,
        likedSongs,
        userPlaylists,
        history,
        showLyrics,
        showQueue,
        showPopupPlayer,
        isLoadingSong,
        isAutoGenreEnabled,
        currentGenre,
        autoGenreMix,

        playSong,
        togglePlay,
        nextTrack,
        prevTrack,
        seek,
        setVolume,
        toggleMute,
        setRepeatMode,
        toggleShuffle,
        setQuality,
        setInfinityPlay: setInfinityPlayState,
        toggleLike,
        isLiked,
        addToQueue,
        removeFromQueue,
        clearQueue,
        setShowLyrics,
        setShowQueue,
        setShowPopupPlayer,
        setIsAutoGenreEnabled: setIsAutoGenreEnabledState,
        createUserPlaylist,
        deleteUserPlaylist,
        addSongToUserPlaylist,
        removeSongFromUserPlaylist,
      }}
    >
      <audio ref={audioRef} preload="auto" aria-hidden="true" />
      {children}
    </PlayerContext.Provider>
  );
};

export const usePlayer = (): PlayerContextType => {
  const context = useContext(PlayerContext);
  if (!context) {
    throw new Error('usePlayer must be used within a PlayerProvider');
  }
  return context;
};

