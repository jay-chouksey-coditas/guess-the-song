import { useEffect, useState } from 'react';
import type { BoardRow } from '../../../server/db/results';
import { api } from '../api';

export function Leaderboard({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<BoardRow[]>();
  const [error, setError] = useState('');

  useEffect(() => {
    api<BoardRow[]>('/api/leaderboard').then(setRows, (problem) => setError(problem.message));
  }, []);

  return (
    <section className="card medium">
      <h1>All-time leaderboard</h1>
      {error && <p className="notice bad">{error}</p>}
      {!rows && !error && <p>Loading…</p>}
      {rows?.length === 0 && <p>No games yet. Be the first on the board.</p>}
      {rows && rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Player</th>
              <th>Points</th>
              <th>Games</th>
              <th>Best</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              // Rows have no id and names may repeat; the list is never reordered.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{row.name}</td>
                <td>{row.total}</td>
                <td>{row.games}</td>
                <td>{row.best}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="button" onClick={onBack}>
        Back
      </button>
    </section>
  );
}
