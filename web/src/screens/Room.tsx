/** One room, from lobby to podium: the connection, the clock and the sound. */
import { useEffect, useRef, useState } from 'react';
import type { ClientMessage, PlayerView, ServerMessage } from '../../../server/game/protocol';
import { ApiError, api, withAs } from '../api';
import { clipPlan, type createClip } from '../media/clip';
import { type ConnectionStatus, openRoom, type RoomSocket, type SocketLike } from '../socket';
import { Lobby } from './Lobby';
import { Podium } from './Podium';
import { Reveal } from './Reveal';
import { Round } from './Round';

export type GuessResult = Extract<ServerMessage, { type: 'guessResult' }>;

type Props = {
  code: string;
  clip: ReturnType<typeof createClip>;
  blocked: boolean;
  clipFailed: boolean;
  onDriving: (driving: boolean) => void;
  onHome: () => void;
  onLeaderboard: () => void;
  onSignedOut: () => void;
};

/** How often the countdown, the timer and the clip are brought up to date. */
const TICK_MS = 100;

export function Room(props: Props) {
  const { code, clip, blocked, clipFailed, onDriving, onHome, onLeaderboard } = props;
  const signedOut = useRef(props.onSignedOut);
  signedOut.current = props.onSignedOut;
  const socket = useRef<RoomSocket>(null);
  const [view, setView] = useState<PlayerView>();
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [closed, setClosed] = useState('');
  const [error, setError] = useState('');
  const [guess, setGuess] = useState<GuessResult & { key: number }>();
  const [now, setNow] = useState(Date.now());
  /** The round whose video would not play. */
  const [videoFailed, setVideoFailed] = useState(0);

  useEffect(() => {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const path = withAs(`/api/ws?code=${code}`, location.search);
    const room = openRoom({
      // Only the parts of a WebSocket that openRoom uses; their handler types differ.
      create: () => new WebSocket(`${scheme}//${location.host}${path}`) as unknown as SocketLike,
      onStatus: setStatus,
      onClosed: setClosed,
      // A refused socket says nothing about why, so ask.
      onFailing() {
        api('/api/me').catch((problem) => {
          if (problem instanceof ApiError && problem.status === 401) signedOut.current();
        });
      },
      onMessage(message) {
        if (message.type === 'state') setView(message.view);
        else if (message.type === 'error') setError(message.message);
        else if (message.type === 'guessResult') {
          setGuess((last) => ({ ...message, key: (last?.key ?? 0) + 1 }));
        }
      },
    });
    socket.current = room;
    return () => room.close();
  }, [code]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const serverNow = socket.current?.serverNow() ?? now;
  const failed = view !== undefined && videoFailed === view.round;

  // `now` is not read, but the clip has to follow it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!view || closed) clip.apply(null);
    else clip.apply(clipPlan(view, socket.current?.serverNow() ?? Date.now(), failed));
  }, [clip, view, closed, failed, now]);
  useEffect(() => () => clip.apply(null), [clip]);

  const phase = view?.phase;
  // Another game starts its round numbers again.
  useEffect(() => {
    if (phase === 'lobby') setVideoFailed(0);
  }, [phase]);
  const driving = phase === 'countdown' || phase === 'playing' || phase === 'reveal';
  useEffect(() => {
    onDriving(driving);
    return () => onDriving(false);
  }, [driving, onDriving]);

  const send = (message: ClientMessage) => {
    setError('');
    socket.current?.send(message);
  };

  if (closed) {
    return (
      <section className="card narrow center">
        <h1>{closed}</h1>
        <p>You are no longer in room {code}.</p>
        <button type="button" className="button primary" onClick={onHome}>
          Back home
        </button>
      </section>
    );
  }
  if (!view) {
    return (
      <section className="card narrow center">
        <p>{status === 'reconnecting' ? 'Trying to reach the bus again…' : 'Boarding…'}</p>
        <button type="button" className="link" onClick={onHome}>
          Leave
        </button>
      </section>
    );
  }

  return (
    <div className="room">
      {status !== 'open' && <p className="notice">Connection lost. Reconnecting…</p>}
      {error && <p className="notice bad">{error}</p>}
      {blocked && (
        <p className="notice">
          Your browser is holding the sound back.
          <button type="button" className="button primary" onClick={() => clip.enable()}>
            Enable sound
          </button>
        </p>
      )}
      {clipFailed && <p className="notice bad">This clip would not load on your device.</p>}

      {view.phase === 'lobby' && <Lobby view={view} send={send} onLeave={onHome} />}
      {(view.phase === 'countdown' || view.phase === 'playing') && (
        <Round
          key={view.round}
          view={view}
          serverNow={serverNow}
          guess={guess}
          send={send}
          open={status === 'open'}
        />
      )}
      {view.phase === 'reveal' && view.reveal && (
        <Reveal
          key={view.round}
          view={view}
          reveal={view.reveal}
          videoFailed={failed}
          onVideoFailed={() => setVideoFailed(view.round)}
          send={send}
        />
      )}
      {view.phase === 'podium' && (
        <Podium view={view} send={send} onHome={onHome} onLeaderboard={onLeaderboard} />
      )}
    </div>
  );
}
