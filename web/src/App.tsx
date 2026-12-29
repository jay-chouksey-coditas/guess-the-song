import { useEffect, useState } from 'react';
import type { User } from '../../server/auth';
import { ApiError, api, withAs } from './api';
import { recallRoom, rememberRoom } from './invite';
import { createClip } from './media/clip';
import { Scene } from './scene/Scene';
import { Home } from './screens/Home';
import { Leaderboard } from './screens/Leaderboard';
import { Room } from './screens/Room';
import { SignIn } from './screens/SignIn';

/** One audio element for the whole visit: the click that unlocks it must be remembered. */
const audio = new Audio();
audio.preload = 'auto';

/** The page's place is kept after `#`, so a reload stays in the room. */
function useHash(): [string, (next: string) => void] {
  const read = () => location.hash.slice(1);
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const changed = () => setHash(read());
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  });
  const go = (next: string) => {
    history.pushState(null, '', `${location.pathname}${location.search}${next && `#${next}`}`);
    setHash(next);
  };
  return [hash, go];
}

export function App() {
  const [hash, go] = useHash();
  const [me, setMe] = useState<User | null>();
  const [problem, setProblem] = useState('');
  const [driving, setDriving] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [clipFailed, setClipFailed] = useState(false);
  /** A click this visit has unlocked sound: a link or a reload brings none. */
  const [soundOn, setSoundOn] = useState(false);
  const [clip] = useState(() =>
    createClip(audio, { onBlocked: setBlocked, onFailed: setClipFailed }),
  );

  // Once, on arrival: `go` only sets state, so the first one will do.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const arrived = (user: User) => {
      // An invite link's room, lost on the way through sign-in.
      const invited = recallRoom();
      if (invited && !location.hash) go(invited);
      setMe(user);
    };
    api<User>('/api/me').then(arrived, (error) => {
      if (error instanceof ApiError && error.status === 401) setMe(null);
      else setProblem(error.message);
    });
  }, []);

  const home = () => go('');
  const code = /^[A-Za-z0-9]{6}$/.test(hash) ? hash.toUpperCase() : '';

  return (
    <>
      <Scene mode={driving ? 'drive' : 'idle'} />
      <div className="app">
        <header className="topbar">
          <button type="button" className="brand" onClick={home}>
            Guess the Song
          </button>
          {me && (
            <span className="who">
              {me.name}
              <a href={withAs('/auth/logout', location.search)}>Sign out</a>
            </span>
          )}
        </header>
        {problem && <p className="notice bad">{problem}</p>}
        {me === null && (
          <SignIn
            problem={new URLSearchParams(location.search).get('signin')}
            onSignIn={() => rememberRoom(code)}
          />
        )}
        {me &&
          (code && !soundOn ? (
            <section className="card narrow center">
              <p className="eyebrow">Room code</p>
              <h1 className="code">{code}</h1>
              <p>Your browser plays sound only after a click.</p>
              <button
                type="button"
                className="button primary wide"
                onClick={() => {
                  clip.enable();
                  setSoundOn(true);
                }}
              >
                Join / enable sound
              </button>
              <button type="button" className="link" onClick={home}>
                Back home
              </button>
            </section>
          ) : code ? (
            <Room
              key={code}
              code={code}
              clip={clip}
              blocked={blocked}
              clipFailed={clipFailed}
              onDriving={setDriving}
              onHome={home}
              onLeaderboard={() => go('leaderboard')}
              onSignedOut={() => setMe(null)}
            />
          ) : hash === 'leaderboard' ? (
            <Leaderboard onBack={home} />
          ) : (
            <Home
              clip={clip}
              onRoom={(room) => {
                setSoundOn(true);
                go(room);
              }}
              onLeaderboard={() => go('leaderboard')}
            />
          ))}
      </div>
    </>
  );
}
