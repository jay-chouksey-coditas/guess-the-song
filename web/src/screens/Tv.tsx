/** The TV inside the bus. Nothing may cover it: YouTube requires a visible player. */
import { useEffect, useRef, useState } from 'react';
import { createApiLoader, playVideo } from '../media/tv';

const loadYouTube = createApiLoader(window);

type Props = {
  title: string;
  film: string;
  videoId: string;
  videoFailed: boolean;
  onVideoFailed: () => void;
};

export function Tv({ title, film, videoId, videoFailed, onVideoFailed }: Props) {
  const screen = useRef<HTMLDivElement>(null);
  const [tapToPlay, setTapToPlay] = useState(false);
  const video = videoId !== '' && !videoFailed;
  const failed = useRef(onVideoFailed);
  failed.current = onVideoFailed;

  useEffect(() => {
    const box = screen.current;
    if (!video || !box) return;
    // YouTube replaces the element it is given, so it gets one React knows nothing of.
    const slot = box.appendChild(document.createElement('div'));
    const stop = playVideo(slot, videoId, {
      load: loadYouTube,
      onError: () => failed.current(),
      onBlocked: () => setTapToPlay(true),
    });
    return () => {
      stop();
      box.replaceChildren();
    };
  }, [video, videoId]);

  return (
    <div className="tvset">
      <div className="tv">
        {video ? (
          <div className="tv-video" ref={screen} />
        ) : (
          <div className="nowplaying">
            <p className="eyebrow">Now playing</p>
            <h1 className="song">{title}</h1>
            <p className="film">from {film}</p>
            <div className="bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </div>
          </div>
        )}
      </div>
      {video && tapToPlay && <p className="muted">Tap the TV to start the song.</p>}
      {videoId !== '' && videoFailed && (
        <p>
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
            target="_blank"
            rel="noreferrer"
          >
            Watch on YouTube
          </a>
        </p>
      )}
    </div>
  );
}
