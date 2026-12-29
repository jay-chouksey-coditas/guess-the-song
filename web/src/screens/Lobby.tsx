import { useState } from 'react';
import type { ClientMessage, PlayerView } from '../../../server/game/protocol';

type Rounds = Extract<ClientMessage, { type: 'start' }>['rounds'];

type Props = { view: PlayerView; send: (message: ClientMessage) => void; onLeave: () => void };

export function Lobby({ view, send, onLeave }: Props) {
  const [rounds, setRounds] = useState<Rounds>(10);
  const [starting, setStarting] = useState(false);
  const [copied, setCopied] = useState(false);
  const here = view.players.filter((p) => p.connected);

  function start() {
    send({ type: 'start', rounds });
    // Looking up the clips takes a moment; a failure comes back as a message.
    setStarting(true);
    setTimeout(() => setStarting(false), 5000);
  }

  function copy() {
    const link = `${location.origin}${location.pathname}#${view.code}`;
    navigator.clipboard?.writeText(link).then(
      () => setCopied(true),
      () => {},
    );
  }

  return (
    <section className="card medium center">
      <p className="eyebrow">Room code</p>
      <h1 className="code">{view.code}</h1>
      <button type="button" className="link" onClick={copy}>
        {copied ? 'Link copied' : 'Copy invite link'}
      </button>
      <h2>
        On board <span className="count">{here.length}</span>
      </h2>
      <ul className="chips">
        {here.map((p) => (
          <li key={p.id} className={p.id === view.you?.id ? 'chip you' : 'chip'}>
            {p.name}
            {p.isHost && <small>host</small>}
          </li>
        ))}
      </ul>
      {view.youAreHost ? (
        <div className="startrow">
          <label>
            Rounds
            <select value={rounds} onChange={(e) => setRounds(Number(e.target.value) as Rounds)}>
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={15}>15</option>
            </select>
          </label>
          <button type="button" className="button primary" onClick={start} disabled={starting}>
            {starting ? 'Starting…' : 'Start the bus'}
          </button>
        </div>
      ) : (
        <p>Waiting for the host to start the bus.</p>
      )}
      <button type="button" className="link" onClick={onLeave}>
        Leave
      </button>
    </section>
  );
}
