/**
 * What travels over the WebSocket. The browser imports these types, so this file
 * must not import server code.
 */
import { z } from 'zod';

export const ClientMessage = z.discriminatedUnion('type', [
  /** The room is named by the socket's address. */
  z.object({ type: z.literal('join') }),
  z.object({ type: z.literal('start'), rounds: z.literal([5, 10, 15]) }),
  z.object({ type: z.literal('guess'), text: z.string().max(100) }),
  z.object({ type: z.literal('next') }),
  /** The host, from the podium: the same room, back to the lobby. */
  z.object({ type: z.literal('again') }),
  /** `sent` is the player's own clock, echoed back to work out the server's. */
  z.object({ type: z.literal('ping'), sent: z.number() }),
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

export type ServerMessage =
  | { type: 'state'; view: PlayerView }
  /**
   * Sent only to the player who guessed. `points` is 0 for a wrong guess.
   * `ignored`: it came too soon after the last one and was not judged.
   */
  | { type: 'guessResult'; correct: boolean; points: number; ignored?: true }
  /** Sent to the host when the game could not start. */
  | { type: 'error'; message: string }
  | { type: 'pong'; sent: number; server: number };

export type Phase = 'lobby' | 'countdown' | 'playing' | 'reveal' | 'podium';

/** `id` is the order of joining. It stays the same for as long as the room lasts. */
export type PlayerSummary = {
  id: number;
  name: string;
  score: number;
  connected: boolean;
  /** Has answered the current round correctly. */
  gotIt: boolean;
  isHost: boolean;
};

export type You = {
  id: number;
  score: number;
  /** May score in the current round. False for someone who joined after it began. */
  eligible: boolean;
  /** Points won in the current round, or null if not answered. */
  points: number | null;
};

export type Reveal = {
  title: string;
  film: string;
  /** Empty when there is no video: keep playing the preview. */
  youtubeId: string;
  previewUrl: string;
  /** For the "Listen on Apple Music" link. */
  appleTrackId: number;
  /** This round, best first. */
  scores: { id: number; name: string; points: number }[];
};

/** Best first. Players with the same score share a rank. */
export type Standing = { id: number; rank: number; name: string; score: number };

/** Everything one player may see. It holds no email addresses. */
export type PlayerView = {
  code: string;
  phase: Phase;
  youAreHost: boolean;
  /** Null for someone who is not in the room. */
  you: You | null;
  /** In order of joining. */
  players: PlayerSummary[];
  /** 0 in the lobby. */
  round: number;
  totalRounds: number;
  /** When the clip starts and stops, on the server's clock. */
  startsAt: number | null;
  endsAt: number | null;
  /** The clip, during the countdown and play. */
  previewUrl: string | null;
  /** Only in the reveal. */
  reveal: Reveal | null;
  /** In the reveal and on the podium. */
  standings: Standing[] | null;
};
