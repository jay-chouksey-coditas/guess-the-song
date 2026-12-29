import { useState } from 'react';
import type { Reveal as Answer, ClientMessage, PlayerView } from '../../../server/game/protocol';
import { Standings } from './Standings';
import { Tv } from './Tv';

type Props = {
  view: PlayerView;
  reveal: Answer;
  videoFailed: boolean;
  onVideoFailed: () => void;
  send: (message: ClientMessage) => void;
};

export function Reveal({ view, reveal, videoFailed, onVideoFailed, send }: Props) {
  const [sent, setSent] = useState(false);
  const last = view.round >= view.totalRounds;

  function next() {
    send({ type: 'next' });
    setSent(true);
    setTimeout(() => setSent(false), 1000);
  }

  return (
    <div className="reveal">
      <section className="card stage">
        <Tv
          title={reveal.title}
          film={reveal.film}
          videoId={reveal.youtubeId}
          videoFailed={videoFailed}
          onVideoFailed={onVideoFailed}
        />
        <p className="eyebrow">
          Round {view.round} of {view.totalRounds}
        </p>
        {/* Without a video the TV itself names the song. */}
        {reveal.youtubeId !== '' && !videoFailed && (
          <>
            <h1>{reveal.title}</h1>
            <p>from {reveal.film}</p>
          </>
        )}
        <div className="actions">
          <a
            className="button"
            href={`https://music.apple.com/in/song/${reveal.appleTrackId}`}
            target="_blank"
            rel="noreferrer"
          >
            Listen on Apple Music
          </a>
          {view.youAreHost ? (
            <button type="button" className="button primary" onClick={next} disabled={sent}>
              {last ? 'Final standings' : 'Next round'}
            </button>
          ) : (
            <span className="muted">Waiting for the host…</span>
          )}
        </div>
      </section>
      <section className="card side">
        <h2>This round</h2>
        <ol className="board">
          {reveal.scores.map((s) => (
            <li key={s.id} className={s.id === view.you?.id ? 'you' : undefined}>
              <span className="name">{s.name}</span>
              <span className="points">{s.points ? `+${s.points}` : '0'}</span>
            </li>
          ))}
        </ol>
        <h2>Standings</h2>
        <Standings standings={view.standings ?? []} you={view.you?.id} />
      </section>
    </div>
  );
}
