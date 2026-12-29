import type { PlayerView } from '../../../server/game/protocol';
import { Standings } from './Standings';

type Props = { view: PlayerView; onHome: () => void; onLeaderboard: () => void };

export function Podium({ view, onHome, onLeaderboard }: Props) {
  const standings = view.standings ?? [];
  const top = standings.slice(0, 3);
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
        <button type="button" className="button primary" onClick={onHome}>
          Back home
        </button>
        <button type="button" className="button" onClick={onLeaderboard}>
          All-time leaderboard
        </button>
      </div>
    </section>
  );
}
