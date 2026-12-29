import { useState } from 'react';
import type { ClientMessage, PlayerView } from '../../../server/game/protocol';
import { Standings } from './Standings';

type Props = {
  view: PlayerView;
  send: (message: ClientMessage) => void;
  onHome: () => void;
  onLeaderboard: () => void;
};

export function Podium({ view, send, onHome, onLeaderboard }: Props) {
  const [sent, setSent] = useState(false);
  const standings = view.standings ?? [];
  const top = standings.slice(0, 3);

  function again() {
    send({ type: 'again' });
    setSent(true);
    setTimeout(() => setSent(false), 1000);
  }

  return (
    <section className="card medium center">
      <p className="eyebrow">Last stop</p>
      <h1>Final standings</h1>
      <div className="podium">
        {top.map((s) => (
          <div key={s.id} className={`step place${s.rank}`}>
            <span className="name">{s.name}</span>
            <span className="points">{s.score}</span>
            <span className="block">{s.rank}</span>
          </div>
        ))}
      </div>
      <Standings standings={standings} you={view.you?.id} />
      <div className="actions">
        {view.youAreHost && (
          <button type="button" className="button primary" onClick={again} disabled={sent}>
            Play again
          </button>
        )}
        <button
          type="button"
          className={view.youAreHost ? 'button' : 'button primary'}
          onClick={onHome}
        >
          Back home
        </button>
        <button type="button" className="button" onClick={onLeaderboard}>
          All-time leaderboard
        </button>
      </div>
    </section>
  );
}
