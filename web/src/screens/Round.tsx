import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { ClientMessage, PlayerView } from '../../../server/game/protocol';
import { api } from '../api';
import type { GuessResult } from './Room';
import { tally } from './tally';
import { verdict } from './verdict';

type Props = {
  view: PlayerView;
  serverNow: number;
  guess: (GuessResult & { key: number }) | undefined;
  send: (message: ClientMessage) => void;
  /** The socket is open: a guess sent while it is not is lost. */
  open: boolean;
};

/** The server judges one guess a second and ignores the rest. */
const GUESS_GAP_MS = 1200;

let titleRequest: Promise<string[]> | undefined;
function loadTitles() {
  titleRequest ??= api<string[]>('/api/songs/titles').catch(() => {
    titleRequest = undefined;
    return [];
  });
  return titleRequest;
}

export function Round({ view, serverNow, guess, send, open }: Props) {
  const [text, setText] = useState('');
  const [titles, setTitles] = useState<string[]>([]);
  const [waiting, setWaiting] = useState(false);
  // Results from earlier rounds, or earlier guesses, are not shown.
  const [before, setBefore] = useState(guess?.key ?? 0);
  const input = useRef<HTMLInputElement>(null);
  const result = guess && guess.key > before ? guess : undefined;

  const { you, startsAt = 0, endsAt = 0 } = view;
  const counting = view.phase === 'countdown' && serverNow < (startsAt ?? 0);
  const playing = view.phase === 'playing';
  const left = Math.max(0, Math.min(30, ((endsAt ?? 0) - serverNow) / 1000));
  const points = you?.points ?? (result?.correct ? result.points : null);
  const { got, of } = tally(view.players);
  const said = points === null ? verdict(guess, before) : '';

  useEffect(() => {
    loadTitles().then(setTitles);
  }, []);
  useEffect(() => {
    if (playing) input.current?.focus();
  }, [playing]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!playing || !open || waiting || !text.trim()) return;
    setBefore(guess?.key ?? 0);
    send({ type: 'guess', text });
    input.current?.select();
    setWaiting(true);
    setTimeout(() => setWaiting(false), GUESS_GAP_MS);
  }

  return (
    <section className="card medium center">
      <p className="eyebrow">
        Round {view.round} of {view.totalRounds}
      </p>
      {counting ? (
        <>
          <p className="countdown">{Math.ceil(((startsAt ?? 0) - serverNow) / 1000)}</p>
          <p>Get ready to listen.</p>
        </>
      ) : (
        <>
          <p className="seconds">{Math.ceil(left)}</p>
          <div className="timer">
            <div style={{ width: `${(left / 30) * 100}%` }} />
          </div>
        </>
      )}

      {!you?.eligible ? (
        <p>You joined mid-round. You will score from the next one.</p>
      ) : points !== null ? (
        <p className="verdict right" role="status">
          Correct! <strong>+{points}</strong>
        </p>
      ) : (
        <form className="joinrow" onSubmit={submit}>
          <input
            ref={input}
            aria-label="Song title"
            placeholder="Which song is this?"
            list="titles"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={100}
            autoComplete="off"
            disabled={!playing}
          />
          <button type="submit" className="button primary" disabled={!playing || !open || waiting}>
            Guess
          </button>
          <datalist id="titles">
            {titles.map((title) => (
              <option key={title} value={title} />
            ))}
          </datalist>
        </form>
      )}
      {said && (
        <p className="verdict wrong" role="status" key={guess?.key}>
          {said}
        </p>
      )}

      <h2>
        Got it{' '}
        <span className="count">
          {got.length} / {of}
        </span>
      </h2>
      <ul className="chips scroll">
        {got.length === 0 && <li className="muted">Nobody yet</li>}
        {got.map((p) => (
          <li key={p.id} className={p.id === you?.id ? 'chip got you' : 'chip got'}>
            {p.name}
          </li>
        ))}
      </ul>
    </section>
  );
}
