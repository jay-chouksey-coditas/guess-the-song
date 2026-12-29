# Guess the Song Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A live, host-run Bollywood song-guessing game with Potato sign-in, a leaderboard and a 3D mountain bus ride, deployable to Coditas Lab.

**Architecture:** One Fastify process serves the API, a WebSocket and the built React app. Game rules are a pure state machine; the server owns time, answers and scores. Live rooms are in memory, finished rounds go to Postgres.

**Tech Stack:** TypeScript (strict), Node 22, pnpm, Fastify 5, `@fastify/websocket`, React 19 + Vite, Three.js, Drizzle + Postgres 16, Zod, Vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-29-guess-the-song-design.md`

## Global Constraints

- App name `guess-the-song`; address `https://guess-the-song.coditas.net`; `runtime: node22`; `size: small`.
- Secrets `POTATO_CLIENT_ID`, `POTATO_CLIENT_SECRET`, `SESSION_SECRET`: never in code, `.env.example`, logs or commits.
- Sign-in: Potato `https://potato.coditas.org`, OIDC + PKCE, `@coditas.com` only, callback `/auth/callback`. `DEV_USER_EMAIL` is ignored when `LAB_ENV` is set.
- Rounds 10 by default (5, 10 or 15); clip 30 s; 1 guess per second; score 1000 falling evenly to 500; host handover after 30 s; 100 players per room.
- Bollywood songs only; at least 100. No audio or video files in the repo or served by the app.
- YouTube player visible, uncovered, at least 200x200.
- 3D assets are CC0 or generated in code, credited in `CREDITS.md`.
- `GET /health` needs no login. API routes live under `/api/`.
- Laptops first; phones must work.

## Review Focus

- A player opens a second tab or reconnects mid-round: one player, score kept, no second chance to score. (Task 4)
- A guess arrives after the deadline, after already scoring, or faster than 1/s: ignored, no points. (Task 4)
- A preview cannot be fetched: that song is replaced before the round starts, never a silent round. (Task 6)
- The browser blocks audio or the video cannot be embedded: an "enable sound" button, or a link to the video. (Task 7)
- Host double-clicks Start or Next, or a non-host sends them: one transition at most. (Task 4)

## File Structure

```
server/{index,app,config,auth}.ts
server/songs/{catalog,match,preview}.ts   songs.json
server/game/{engine,rooms,protocol}.ts
server/routes/{ws,leaderboard,songs}.ts
server/db/{schema,client,migrate,results}.ts
web/src/{App,socket}.tsx?  web/src/screens/{Home,Lobby,Round,Reveal,Podium,Leaderboard}.tsx
web/src/media/{clip,tv}.ts
web/src/scene/{Scene.tsx,terrain.ts,road.ts,bus.ts,quality.ts}
scripts/check-songs.ts
lab.yml
```

Tests sit beside the code as `*.test.ts`.

---

### Task 1: Project skeleton

**Files:** Create `package.json`, `tsconfig.server.json`, `tsconfig.web.json`, `vite.config.ts`, `biome.json`, `.gitignore`, `.env.example`, `lab.yml`, `server/{index,app,config}.ts`, `web/index.html`, `web/src/{main,App}.tsx`; Test `server/app.test.ts`.

**Produces:** `buildApp(deps?: AppDeps): Promise<FastifyInstance>`; `loadConfig(env: NodeJS.ProcessEnv): Config`; scripts `dev`, `build`, `start`, `test`, `typecheck`, `lint`, `db:generate`, `db:migrate`, `songs:check`.

- [ ] `git init -b main`, add `.gitignore` covering `node_modules`, `dist`, `.env`, `*credentials*.json`.
- [ ] Test `health answers without login`: `GET /health` returns 200 `{ ok: true }` (database ping injected as a dep). Run `pnpm test`: FAIL.
- [ ] Implement; serve `dist/web` with a fallback to `index.html`. `lab.yml`: `build.install: pnpm install --frozen-lockfile`, `build.command: pnpm build`, `release: pnpm db:migrate`, `services.web` port 3000, healthcheck `/health`, `database.postgres: 16`, the three secrets.
- [ ] `pnpm test && pnpm typecheck && pnpm build` pass. `node $HOME/.claude/skills/coditas-lab/scripts/check.mjs` exits 0.
- [ ] Commit `chore: project skeleton`.

### Task 2: Potato sign-in

**Files:** Create `server/auth.ts`; Modify `server/app.ts`; Test `server/auth.test.ts`.

**Produces:** `type User = { email: string; name: string }`; `currentUser(req): User | undefined`; `requireUser` preHandler; routes `/auth/login`, `/auth/callback`, `/auth/logout`, `GET /api/me`.

- [ ] Confirm `https://potato.coditas.org/.well-known/openid-configuration` answers. If it does not, stop and ask the owner.
- [ ] Tests: `/api/me` without cookie is 401; `isAllowedEmail("a@coditas.com")` true, `"a@coditas.com.evil.io"` and `"a@gmail.com"` false; `DEV_USER_EMAIL` signs in when `LAB_ENV` is unset and is ignored when set; a tampered session cookie is 401. Run: FAIL.
- [ ] Implement with `openid-client` (discovery, PKCE, state, nonce) and a signed, HttpOnly, SameSite=Lax session cookie, Secure on the lab. Redirect URI is `${LAB_URL}/auth/callback`.
- [ ] Tests pass. Commit `feat: potato sign-in`.

### Task 3: Song catalog and answer matching

**Files:** Create `server/songs/{catalog,match,preview}.ts`, `server/songs/songs.json`, `server/routes/songs.ts`, `scripts/check-songs.ts`; Tests `match.test.ts`, `catalog.test.ts`.

**Produces:**
```ts
type Song = { id: string; title: string; aliases: string[]; film: string; year: number; appleTrackId: number; youtubeId: string }
loadCatalog(): Song[]
pickSongs(catalog: Song[], count: number, random: () => number): Song[]
isCorrectGuess(guess: string, song: Song, catalog: Song[]): boolean
getPreviewUrl(song: Song, fetchFn?: typeof fetch): Promise<string | null>
```
`GET /api/songs/titles` (signed in) returns `string[]` only.

- [ ] Tests: `"  tum-hi ho! "` matches "Tum Hi Ho"; a listed alias matches; `"Channa Mereya"` accepts `"Chana Mereya"`; a title under 6 letters gets no typo allowance; a guess equal to another song's title is false even if within distance; empty and 500-character guesses are false; `pickSongs` never repeats; catalog has 100+ entries with unique ids and titles; the titles route leaks no other field. Run: FAIL.
- [ ] Implement. Normalise (lowercase, strip non-alphanumerics), then edit distance 1 for 6 to 11 characters, 2 for 12+.
- [ ] Fill `songs.json`. Take `appleTrackId` from the iTunes Search API (`country=IN`), `youtubeId` from the label's official channel only.
- [ ] `check-songs.ts` checks each preview through `https://itunes.apple.com/lookup?id=<id>&country=IN` and each video through `https://www.youtube.com/oembed?format=json&url=...`, prints title and channel, exits 1 on any failure. Keep under Apple's rate limit (about 20 requests a minute). Run `pnpm songs:check`: exit 0, and read the printed channels to confirm each is official.
- [ ] Commit `feat: song catalog and matching`.

### Task 4: Game engine

**Files:** Create `server/game/{engine,protocol}.ts`; Test `engine.test.ts`.

**Consumes:** `Song`, `isCorrectGuess`, `User`.

**Produces:**
```ts
type Phase = 'lobby' | 'countdown' | 'playing' | 'reveal' | 'podium'
type GameState // code, hostEmail, phase, players: Map<email, Player>, songs, round, startsAt, endsAt
createGame(code: string, gameId: string, host: User, songs: Song[], now: number): GameState  // state.gameId goes into RoundResult; gameId is a random UUID
reduce(state: GameState, event: GameEvent, now: number, catalog: Song[]): { state: GameState; effects: Effect[] }
// GameEvent: join | leave | start | guess | next | tick
// Effect: broadcast | tell(email) | roundFinished(RoundResult)
scoreFor(elapsedMs: number): number
viewFor(state: GameState, email: string): PlayerView
```
`protocol.ts` holds Zod schemas for `ClientMessage` (`join`, `start {rounds}`, `guess {text}`, `next`, `ping`) and the types of `ServerMessage` (`state`, `guessResult`, `pong`).

- [ ] Tests: `scoreFor(0)=1000`, `scoreFor(15000)=750`, `scoreFor(30000)=500`; guess at 30001 ms scores 0; second correct guess adds nothing; two guesses within 1000 ms, the second is ignored; rejoin keeps score and player count; join mid-round cannot score until the next round; round ends when all connected eligible players answered or at `endsAt`; non-host `start`/`next` ignored; repeated `start`/`next` cause one transition; host gone 30 s hands over to the earliest joined connected player; 101st player refused; `viewFor` during `countdown`/`playing` contains no title, film or `youtubeId` (assert on the serialised JSON); after the last reveal `next` gives `podium`. Run: FAIL.
- [ ] Implement as a pure function; countdown 3 s; the clock is only the `now` argument.
- [ ] Tests pass. Commit `feat: game engine`.

### Task 5: Results and leaderboard

**Files:** Create `server/db/{schema,client,migrate,results}.ts`, `server/routes/leaderboard.ts`, `drizzle/*`; Test `results.test.ts`.

**Produces:**
```ts
type RoundResult = { gameId: string; round: number; scores: { email: string; name: string; points: number }[] }
saveRound(db, result: RoundResult): Promise<void>
allTimeBoard(db, limit: number): Promise<{ name: string; total: number; games: number; best: number }[]>
```
`GET /api/leaderboard` (signed in), top 50, no emails.

- [ ] Tests (skipped without `DATABASE_URL`): totals across two games; `best` is the best single game; saving the same round twice counts once; route without login is 401. Run: FAIL.
- [ ] Table `round_scores` with primary key `(game_id, round, email)`; insert with on-conflict-do-nothing. `pnpm db:generate`.
- [ ] Tests pass against a local Postgres 16; if none is available, say so. Commit `feat: leaderboard`.

### Task 6: Live rooms over WebSocket

**Files:** Create `server/game/rooms.ts`, `server/routes/ws.ts`; Modify `server/app.ts`; Test `ws.test.ts`.

**Consumes:** `reduce`, `viewFor`, `getPreviewUrl`, `saveRound`, `currentUser`.

**Produces:** `POST /api/rooms` returns `{ code }` (6 characters, no 0/O/1/I); `GET /api/ws?code=...`.

- [ ] Tests with two injected sockets and fake timers: unauthenticated upgrade refused; foreign `Origin` refused; unknown code closes with a reason; a full round delivers `previewUrl` then the reveal to both; a song whose preview returns `null` is replaced before its countdown; malformed JSON and oversized messages do not crash the room; a failing `saveRound` does not stop the game. Run: FAIL.
- [ ] Implement. Resolve all previews at `start`; tick every 250 ms; drop rooms empty for 10 minutes; `maxPayload` 4 KB; ping/pong carries server time.
- [ ] Tests pass. Commit `feat: live rooms`.

### Task 7: Game screens, clip and bus TV

**Files:** Create `web/src/socket.ts`, `web/src/screens/*.tsx`, `web/src/media/{clip,tv}.ts`, `web/src/styles.css`; Modify `web/src/App.tsx`; Test `web/src/socket.test.ts`, `web/src/media/clip.test.ts`.

**Consumes:** `PlayerView`, `ClientMessage`, `ServerMessage`.

**Produces:** `serverOffset(samples: {sent:number; server:number; received:number}[]): number`; `clipPosition(startsAt: number, serverNow: number): number` (seconds, clamped 0 to 30); `<App>` renders a `<Scene mode={'drive'|'idle'}/>` slot behind the screens.

- [ ] Tests: offset picks the lowest round-trip sample; `clipPosition` for a late joiner 7 s in is 7, before start is 0, after 30 s is 30. Run: FAIL.
- [ ] Implement screens: Home (host, join by code), Lobby, Round (countdown, timer, input with title suggestions, "Correct" or try again, who has got it), Reveal (answer, round scores, standings, TV, "Listen on Apple Music"), Podium, Leaderboard. The join click unlocks audio and creates the YouTube IFrame player; reveal calls `loadVideoById`; leaving reveal stops it. Player error shows a watch link; blocked audio shows "Enable sound". Reconnect with backoff.
- [ ] Verify in the browser with `DEV_USER_EMAIL`, two windows (second user by a dev-only `?as=` override, off when `LAB_ENV` is set, with a test in `auth.test.ts`): play 5 rounds; TV is at least 200x200 and uncovered at 1366x768 and 375x812.
- [ ] Commit `feat: game screens`.

### Task 8: 3D mountains and road

**Files:** Create `web/src/scene/{Scene.tsx,terrain.ts,road.ts,quality.ts}`, `CREDITS.md`; Test `road.test.ts`, `quality.test.ts`.

**Produces:** `roadPoint(distance: number): { position: Vector3; tangent: Vector3 }` (loops); `terrainHeight(x: number, z: number): number`; `chooseQuality(input: { webgl: boolean; avgFrameMs: number; mobile: boolean }): 'high'|'low'|'none'`.

- [ ] Tests: `roadPoint` is continuous across the loop point; terrain stays below the road within its width; no WebGL is `none`; mobile or `avgFrameMs > 33` is `low`. Run: FAIL.
- [ ] Implement with plain Three.js: layered ridges from seeded noise, rock/grass/snow by height and slope, instanced trees, sky, fog, sun with shadows, follow camera that frames the TV at reveal. `low` drops shadows and cuts tree count; `none` shows a CSS gradient. Lazy-load the scene chunk.
- [ ] Verify with screenshots in the browser; show the owner before continuing.
- [ ] Commit `feat: mountain scene`.

### Task 9: The bus

**Files:** Create `web/src/scene/bus.ts`; Modify `Scene.tsx`, `CREDITS.md`; Test `bus.test.ts`.

**Produces:** `createBus(): { object: Object3D; update(distance: number, dt: number): void }`.

- [ ] Test: after `update`, the bus sits on `roadPoint(distance)` facing its tangent and the wheels have rotated. Run: FAIL.
- [ ] Build the bus in code (body, glass, lights, mirrors, roof rack, four turning wheels). If it does not look realistic enough, propose a specific CC0 model (name, source, size) and ask before downloading it.
- [ ] Screenshots; owner confirms the look. Commit `feat: bus`.

### Task 10: Release to Coditas Lab

**Files:** Create `README.md`.

- [ ] `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm songs:check`; lab checker exits 0. `git grep` finds no secret value.
- [ ] README: local run, settings names, "do not deploy during an event".
- [ ] Owner creates the empty GitHub repo and connects GitHub on the lab. Ask before pushing.
- [ ] Ask before creating and deploying the app. The owner enters the Potato ID and secret; `SESSION_SECRET` is generated on the lab's page by the owner.
- [ ] On the live address: sign in, play a round with two people, check the leaderboard. Report what was not checked (100 players, real phones).
