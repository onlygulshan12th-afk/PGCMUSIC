import React from 'react';
import { X, Trash2, Sparkles, Play, Pause, Music, Radio } from 'lucide-react';
import { usePlayer } from '@/context/player-context';

export const QueueDrawer: React.FC = () => {
  const {
    queue,
    queueIndex,
    currentSong,
    isPlaying,
    infinityPlay,
    showQueue,
    playSong,
    togglePlay,
    removeFromQueue,
    clearQueue,
    setInfinityPlay,
    setShowQueue,
  } = usePlayer();

  if (!showQueue) return null;

  return (
    <div
      id="queue-drawer-overlay"
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
      onClick={() => setShowQueue(false)}
    >
      <div
        className="w-full max-w-md h-full bg-surface border-l border-white/10 p-5 flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-white">Play Queue</h3>
            <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-xs font-mono text-accent">
              {queue.length} Tracks
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {queue.length > 0 && (
              <button
                onClick={clearQueue}
                title="Clear queue"
                className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-white/5 transition-colors text-xs flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear
              </button>
            )}
            <button
              onClick={() => setShowQueue(false)}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/5 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Infinity Auto-Play Toggle */}
        <div className="my-3 p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-accent/10 flex items-center justify-center text-accent">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-white">Autoplay Infinity Mode</p>
              <p className="text-[10px] text-gray-400">
                Keep playing similar tracks when queue ends
              </p>
            </div>
          </div>
          <button
            onClick={() => setInfinityPlay(!infinityPlay)}
            className={`w-10 h-6 flex items-center rounded-full p-1 transition-colors ${
              infinityPlay ? 'bg-accent' : 'bg-white/20'
            }`}
          >
            <div
              className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
                infinityPlay ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Queue List */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 custom-scrollbar">
          {queue.length === 0 ? (
            <div className="h-48 flex flex-col items-center justify-center text-center text-gray-400 gap-2">
              <Music className="w-8 h-8 text-gray-600" />
              <p className="text-xs">Your playback queue is empty.</p>
              <p className="text-[10px] text-gray-500">
                Play a song or click "Add to Queue" on any track.
              </p>
            </div>
          ) : (
            queue.map((song, idx) => {
              const isCurrent = idx === queueIndex;
              const isPlayingThis = isCurrent && isPlaying;

              return (
                <div
                  key={`queue-item-${song.id}-${idx}`}
                  className={`group flex items-center justify-between p-2.5 rounded-xl transition-all cursor-pointer ${
                    isCurrent
                      ? 'bg-accent/15 border border-accent/30'
                      : 'hover:bg-white/5 border border-transparent'
                  }`}
                  onClick={() => {
                    if (isCurrent) togglePlay();
                    else playSong(song, queue);
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {/* Index / Play indicator */}
                    <div className="w-5 text-center shrink-0">
                      {isPlayingThis ? (
                        <div className="flex items-end justify-center gap-0.5 h-3 w-3 mx-auto">
                          <span className="w-0.5 bg-accent h-2 animate-[bounce_1s_infinite_100ms]" />
                          <span className="w-0.5 bg-accent h-3 animate-[bounce_1s_infinite_300ms]" />
                          <span className="w-0.5 bg-accent h-1.5 animate-[bounce_1s_infinite_200ms]" />
                        </div>
                      ) : (
                        <span
                          className={`text-xs font-mono ${
                            isCurrent ? 'text-accent font-bold' : 'text-gray-500'
                          }`}
                        >
                          {idx + 1}
                        </span>
                      )}
                    </div>

                    {/* Thumbnail */}
                    <img
                      src={song.image}
                      alt={song.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-10 rounded-lg object-cover bg-white/5 shrink-0"
                    />

                    {/* Info */}
                    <div className="truncate">
                      <p
                        className={`text-xs font-semibold truncate ${
                          isCurrent ? 'text-accent' : 'text-gray-200'
                        }`}
                      >
                        {song.title}
                      </p>
                      <p className="text-[10px] text-gray-400 truncate">
                        {song.singers || song.primary_artists || song.subtitle}
                      </p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFromQueue(idx);
                      }}
                      className="p-1 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-white/10 transition-colors"
                      title="Remove from queue"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
