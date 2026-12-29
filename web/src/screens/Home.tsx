import { type FormEvent, useState } from 'react';
import { api } from '../api';
import type { createClip } from '../media/clip';

type Props = {
  clip: ReturnType<typeof createClip>;
  onRoom: (code: string) => void;
  onLeaderboard: () => void;
};

export function Home({ clip, onRoom, onLeaderboard }: Props) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function host() {
    clip.enable();
    setBusy(true);
    setError('');
    try {
      onRoom((await api<{ code: string }>('/api/rooms', 'POST')).code);
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    clip.enable();
    onRoom(code);
  }

  return (
    <section className="card narrow center">
      <p className="eyebrow">Next stop: the hills</p>
      <h1>Guess the Song</h1>
      <p>Bollywood clips play on the bus. Name the song first, score the most.</p>
      <button type="button" className="button primary wide" onClick={host} disabled={busy}>
        Host a game
      </button>
      <form className="joinrow" onSubmit={join}>
        <input
          aria-label="Room code"
          placeholder="Room code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          maxLength={6}
          autoCapitalize="characters"
          autoComplete="off"
        />
        <button type="submit" className="button" disabled={code.length !== 6}>
          Join
        </button>
      </form>
      {error && <p className="notice bad">{error}</p>}
      <button type="button" className="link" onClick={onLeaderboard}>
        All-time leaderboard
      </button>
    </section>
  );
}
