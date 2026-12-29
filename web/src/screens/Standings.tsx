import type { Standing } from '../../../server/game/protocol';

export function Standings({ standings, you }: { standings: Standing[]; you: number | undefined }) {
  return (
    <ol className="board">
      {standings.map((s) => (
        <li key={s.id} className={s.id === you ? 'you' : undefined}>
          <span className="rank">{s.rank}</span>
          <span className="name">{s.name}</span>
          <span className="points">{s.score}</span>
        </li>
      ))}
    </ol>
  );
}
