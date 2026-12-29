/** Why the last sign-in did not work, by the code the server redirects with. */
const PROBLEMS = new Map([
  ['expired', 'Sign-in took too long. Try again.'],
  ['failed', 'Sign-in did not work. Try again.'],
  ['domain', 'Only @coditas.com accounts can play.'],
]);

type Props = { problem: string | null; onSignIn: () => void };

export function SignIn({ problem, onSignIn }: Props) {
  const said = PROBLEMS.get(problem ?? '');
  return (
    <section className="card narrow center">
      <h1>All aboard</h1>
      {said && <p className="notice bad">{said}</p>}
      <p>A bus, a mountain road and Bollywood songs. Sign in to take a seat.</p>
      <a className="button primary" href="/auth/login" onClick={onSignIn}>
        Sign in with Potato
      </a>
    </section>
  );
}
