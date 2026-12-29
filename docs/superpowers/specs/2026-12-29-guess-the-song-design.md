# Guess the Song: design

Status: approved. Lines marked **(my call)** were chosen by Claude, not asked for.

## Intent
A live Bollywood song-guessing game for a Coditas team event. Everyone plays at once, while a bus drives through realistic mountains. A correct guess earns points; the song is then played.

## Setting
- Players are remote, on a call. Each hears the clip and sees the scene and TV on their own device. A few hundred milliseconds of difference between devices is acceptable.
- Laptops come first; phones must work, with the simpler scene if needed **(my call)**.
- No event date is known. Build order: sign-in, rooms, rounds, scoring and leaderboard first, then the 3D scene in stages **(my call)**.
- Known risk: Apple's terms tie preview clips to promoting its store, so a guessing game may not be allowed (wording not checked). Keep the clip source easy to swap.

## Goals
- A host-run room that many people join and play together.
- Potato sign-in and a leaderboard.
- A 3D mountain road and bus that look realistic.
- Bollywood songs only.
- The full song plays after the guess without disturbing the scene.
- Deploys to Coditas Lab at https://guess-the-song.coditas.net.

## Non-goals
Solo mode, teams, chat, user-added songs, admin screens, native apps.

## This fails if
- the answer can be found on the player's device before the round ends;
- players hear the clip at noticeably different times;
- a typo or alternate spelling makes a right answer wrong;
- it stutters badly on an ordinary office laptop or phone.

## Game
1. A signed-in person clicks **Host a game** and gets a room code. Anyone signed in can host **(my call)**.
2. Others enter the code. People may join mid-game and score from the next round **(my call)**.
3. The host starts. A game has 10 rounds, with no song repeated; the host may choose 5, 10 or 15 **(my call)**.
4. Each round: a short countdown, then a 30-second clip for everyone. The bus drives.
5. Players type the song title, with suggestions from the whole song list. Wrong guesses may be retried, at most one per second **(my call)**.
6. A correct answer scores 500 to 1000 points, falling evenly with time taken **(my call)**. That player sees "Correct"; others see only that someone got it.
7. The round ends after 30 seconds or when everyone connected has answered. Then the reveal: title, film, round scores, standings, and the song on the bus TV **(my call: at the reveal, not the moment one player answers, so nobody is spoiled)**.
8. The host clicks **Next**, which stops the song. After the last round: a final podium.

The host plays too and sees no answers early. If the host drops for 30 seconds, another player becomes host **(my call)**. A player who reconnects keeps their score.

## Leaderboard
Per game (live) and all-time (total points, games played, best game). Only signed-in Coditas users appear, by name.

## Music
- **Guessing:** Apple's 30-second previews (iTunes Search API, India store). A check on 2026-12-29 returned a preview for "Tum Hi Ho". Show a "Listen on Apple Music" link at the reveal.
- **Reveal:** the official YouTube upload through the YouTube IFrame player, drawn as the TV inside the bus. The player stays visible, at least 200x200 pixels, uncovered; YouTube does not allow hidden or audio-only playback. The camera moves so the TV is comfortably placed.
- If a video cannot be embedded, show a link to it instead.
- A "Join / enable sound" click before playing, so browsers allow audio.
- No audio or video files are stored in the repo or served by the app.

## Song list
A JSON file in the repo of at least 100 well-known Bollywood songs, mixed eras **(my call)**: title, accepted alternate spellings, film, year, Apple track ID, YouTube video ID from the label's official channel. A script checks that every ID still resolves. Songs without a preview are left out.

## Scene
Three.js. Terrain with layered ridges, textured rock and vegetation, sky, fog, directional light with shadows, a winding road, and a detailed bus with turning wheels that follows the road endlessly. Use only freely licensed (CC0) models and textures, credited in the repo, or generate them in code. A lower-quality setting switches on automatically for slow devices, and a plain background replaces the scene if WebGL is missing.

## Architecture
- Lab stack: TypeScript, Node 22, Fastify 5, React 19 + Vite, Postgres 16 with Drizzle, Zod, Vitest, pnpm. `size: small`.
- One WebSocket per player. The server owns the clock, answers, checking and scoring. Clients receive only the preview URL during a round; title and video ID arrive at the reveal.
- Live rooms are held in memory; finished rounds are saved to Postgres. A deploy or restart ends running games, so do not deploy during an event.
- Aim: 100 players in one room **(my call)**.
- Answer matching ignores case, punctuation and spacing, accepts listed spellings, and tolerates small typos (one or two letters in longer titles) **(my call)**. A guess that exactly matches a different song in the list is always wrong. Tests check that similar titles are not confused.

## Sign-in and settings
- Potato (`https://potato.coditas.org`), OIDC with PKCE, `@coditas.com` emails only, signed session cookie. Routes: `/auth/login`, `/auth/callback`, `/auth/logout`. `GET /health` needs no login.
- Callback `https://guess-the-song.coditas.net/auth/callback` (registered, per the owner).
- Secrets, set in the lab UI only, never committed: `POTATO_CLIENT_ID`, `POTATO_CLIENT_SECRET`, `SESSION_SECRET`.
- Locally, `DEV_USER_EMAIL` stands in for sign-in and must be ignored when `LAB_ENV` is set.

## Approaches
- **Event format.** Host-run room (**chosen**: feels like an event; needs a host). Always-running rounds (no host, no winner). Timed window (simplest, not live).
- **Scene.** 3D (**chosen**: most realistic; more work, heavier). Layered 2D (light, flatter).

## Delivery
A new repo at `guess-the-song`, separate from slotify-suite. `gh` is not installed on this machine, so the owner creates the empty GitHub repo. The lab needs GitHub connected once on its New app page.

## Left to the builder
Code layout, message formats, database schema, visual styling, choice of songs and assets.
