# Guess the Song

A multiplayer Bollywood quiz set on a bus in the mountains. A host opens a room, shares the code on
a call, and everyone names the song from a 30-second clip. Built for Coditas Lab, at
`https://guess-the-song.coditas.net`.

## Playing

- The host's **Copy invite link** opens the room directly. Someone not yet signed in is brought
  back to the same room after signing in.
- One guess a second is judged. A quicker one is answered with "Too fast, press Guess again".
- On the final standings the host can **Play again**: the same room and code return to the lobby
  with scores at zero, and the new game counts separately on the all-time leaderboard.
- One person can hold 3 rooms. Hosting a fourth closes their oldest room that is empty or on its
  final standings.

## Run it locally

You need Node 22.12 or later and pnpm.

```sh
pnpm install
cp .env.example .env     # then set DEV_USER_EMAIL to a @coditas.com address
pnpm dev                 # open http://localhost:5173
```

`DEV_USER_EMAIL` signs you in without Potato. To try a game alone, open a second tab with
`http://localhost:5173/?as=second@coditas.com#ROOMCODE`.

No database is needed: without `DATABASE_URL` the game works, scores are not saved and the
leaderboard is empty. To save them, set `DATABASE_URL` in `.env` to a Postgres 16, then:

```sh
pnpm build
node --env-file=.env dist/server/db/migrate.js
pnpm dev
```

(`pnpm db:migrate` and `pnpm start` do not read `.env`. The lab sets the variables itself.)

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm songs:check   # asks Apple and YouTube about every song; takes about 7 minutes
```

## Settings

The values go in `.env` locally and on the app's Variables tab on the lab. Never commit them.

| Name                   | What it is                                                               |
| ---------------------- | ------------------------------------------------------------------------ |
| `POTATO_CLIENT_ID`     | Potato sign-in client                                                    |
| `POTATO_CLIENT_SECRET` | Potato sign-in client                                                    |
| `SESSION_SECRET`       | Signs the session cookie (7 days). On the lab, sign-in is off without it |
| `DATABASE_URL`         | Set by the lab. Optional locally                                         |
| `PORT`                 | Set by the lab. Default 3000                                             |
| `DEV_USER_EMAIL`       | Local only. Ignored on the lab                                           |

## Do not deploy during an event

Live rooms are held in memory. A deploy or restart ends every running game. Finished rounds are
already saved.

## Release to Coditas Lab (owner's steps)

1. Create an empty GitHub repo and push the branch `build/game`:

   ```sh
   git remote add origin <repo URL>
   git push -u origin build/game
   ```

   **The lab must deploy `build/game`.** `main` holds only the design and plan, with no app and no
   `lab.yml`. Either choose `build/game` for the app on the lab, or merge it into `main`, push
   `main` and deploy that.
2. On [lab.coditas.net](https://lab.coditas.net), click **New app**, connect GitHub and pick the
   repo. The name in `lab.yml` is `guess-the-song`.
3. On the app's **Variables** tab set `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET`. The Potato
   client's callback must be `https://guess-the-song.coditas.net/auth/callback`.
4. On the same tab, generate `SESSION_SECRET`. All three must have a value before a deploy can pass.
5. Check the first deploy:
   - The release log shows `Migrations applied.`
   - `https://guess-the-song.coditas.net/health` answers `{"ok":true}`.
   - Sign-in works. It needs Potato to send an `email` claim with a `@coditas.com` address; if it
     answers "Only @coditas.com accounts can play", check that claim.
   - WebSockets work through the lab: a room's lobby lists a second player as they join.
   - Play a round with two people, then open the all-time leaderboard.

Not tested before release: a real Potato sign-in, a real Postgres, the lab's Linux build, 100
players at once and real phones.

## Before a real event

- **There are no YouTube videos yet.** Every `youtubeId` in `server/songs/songs.json` is empty, so
  at the reveal the bus TV shows the song's name and film instead of a video. To add one, put the
  11-character id of the video (the part after `watch?v=`) in that song's `youtubeId`. Only uploads
  from these channels pass: T-Series, Saregama Music, YRF, Sony Music India, Zee Music Company,
  Tips Official. Then run `pnpm songs:check`.
- **Apple's terms may not allow this use.** The clips are Apple's 30-second previews, which its
  terms tie to promoting its store, so a guessing game may not be permitted. The wording has not
  been checked. Check it before relying on the game.

Credits for the 3D scene are in [CREDITS.md](CREDITS.md).
