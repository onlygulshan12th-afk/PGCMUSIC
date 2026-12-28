import React, { useState, useEffect } from 'react';
import { X, Copy, Check, Type, Sparkles, Loader2, Music2 } from 'lucide-react';
import { usePlayer } from '@/context/player-context';

export const LyricsModal: React.FC = () => {
  const { currentSong, showLyrics, setShowLyrics } = usePlayer();
  const [lyricsText, setLyricsText] = useState<string>('');
  const [copyright, setCopyright] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [fontSize, setFontSize] = useState<'sm' | 'base' | 'lg' | 'xl'>('lg');

  useEffect(() => {
    if (!showLyrics || !currentSong) return;

    let isMounted = true;
    setLoading(true);
    setLyricsText('');

    fetch(`/api/lyrics/${currentSong.lyrics_id || currentSong.id}`)
      .then((res) => {
        if (!res.ok) throw new Error('Lyrics not available');
        return res.json();
      })
      .then((data) => {
        if (isMounted) {
          setLyricsText(data.lyrics || '');
          setCopyright(data.copyright || "Lyrics powered by PGC MUSIC");
        }
      })
      .catch((err) => {
        if (isMounted) {
          setLyricsText('');
          console.warn('Lyrics load error:', err);
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [showLyrics, currentSong]);

  if (!showLyrics || !currentSong) return null;

  const handleCopy = () => {
    if (!lyricsText) return;
    navigator.clipboard.writeText(lyricsText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getFontSizeClass = () => {
    switch (fontSize) {
      case 'sm':
        return 'text-base leading-relaxed';
      case 'base':
        return 'text-lg leading-relaxed';
      case 'lg':
        return 'text-xl sm:text-2xl leading-loose';
      case 'xl':
        return 'text-2xl sm:text-3xl leading-loose font-medium';
    }
  };

  return (
    <div
      id="lyrics-overlay-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-bg/90 backdrop-blur-3xl animate-in fade-in duration-300"
    >
      {/* Background ambient glow from album art */}
      <div
        className="absolute inset-0 opacity-20 blur-3xl scale-125 pointer-events-none"
        style={{
          backgroundImage: `radial-gradient(circle at center, var(--color-accent) 0%, transparent 70%), url(${currentSong.image})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />

      <div className="relative w-full max-w-3xl h-[85vh] flex flex-col bg-surface border border-white/10 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-xl">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-6 border-b border-white/10 bg-surface shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src={currentSong.image}
              alt={currentSong.title}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl object-cover shadow-md border border-white/10"
            />
            <div className="truncate">
              <h3 className="text-base font-bold text-white truncate flex items-center gap-2">
                {currentSong.title}
                <span className="text-[10px] uppercase font-bold text-accent bg-accent/10 px-2 py-0.5 rounded-full border border-accent/20">
                  Lyrics
                </span>
              </h3>
              <p className="text-xs text-gray-400 truncate">
                {currentSong.singers || currentSong.primary_artists || currentSong.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Font size toggler */}
            <div className="flex items-center bg-white/5 p-1 rounded-xl border border-white/10">
              {(['sm', 'base', 'lg', 'xl'] as const).map((size) => (
                <button
                  key={size}
                  onClick={() => setFontSize(size)}
                  className={`px-2 py-1 rounded-lg text-xs font-mono transition-colors ${
                    fontSize === size
                      ? 'bg-accent text-black font-bold'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {size.toUpperCase()}
                </button>
              ))}
            </div>

            {/* Copy button */}
            {lyricsText && (
              <button
                onClick={handleCopy}
                title="Copy Lyrics"
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white transition-colors"
              >
                {copied ? <Check className="w-4 h-4 text-accent" /> : <Copy className="w-4 h-4" />}
              </button>
            )}

            {/* Close button */}
            <button
              onClick={() => setShowLyrics(false)}
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-400 hover:text-white transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Lyrics Content Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-10 text-center select-text custom-scrollbar">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin text-accent" />
              <p className="text-sm">Fetching lyrics...</p>
            </div>
          ) : lyricsText ? (
            <div className="max-w-xl mx-auto space-y-6">
              <div className={`${getFontSizeClass()} font-sans text-gray-100 whitespace-pre-line tracking-wide`}>
                {lyricsText}
              </div>

              {copyright && (
                <div className="pt-8 border-t border-white/10 text-xs text-gray-500 font-mono">
                  {copyright}
                </div>
              )}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-gray-400">
              <div className="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-500">
                <Music2 className="w-7 h-7" />
              </div>
              <h4 className="text-base font-semibold text-gray-200">Lyrics not available</h4>
              <p className="text-xs text-gray-500 max-w-sm">
                We couldn't retrieve official lyrics for "{currentSong.title}".
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
