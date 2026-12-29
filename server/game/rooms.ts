/**
 * Live rooms, held in memory: each holds a game and its sockets. The rules are in
 * engine.ts; here events are fed to it and its effects carried out.
 */
import { randomInt, randomUUID } from 'node:crypto';
import type { User } from '../auth.js';
import { pickSongs, type Song } from '../songs/catalog.js';
import type { PreviewLookup } from '../songs/preview.js';
import {
  createGame,
  type GameEvent,
  type GameState,
  type RoundResult,
  reduce,
  viewFor,
} from './engine.js';
import { ClientMessage, type ServerMessage } from './protocol.js';

const TICK_MS = 250;
const EMPTY_ROOM_MS = 10 * 60_000;
const ROOMS_PER_USER = 3;
const SOCKETS_PER_USER = 5;
/** For the whole server, so that no one can fill its memory. */
const MAX_ROOMS = 300;
const MAX_SOCKETS = 3000;
/** Each socket may send this many messages at once, then this many a second. */
const MESSAGE_BURST = 20;
const MESSAGES_PER_SECOND = 10;
const REPEAT_JOIN_MS = 1000;
/** No 0, O, 1 or I: the code is read out on a call. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Why the server closes a socket. A client should not reconnect after one of these. */
export const CLOSE = {
  notFound: { code: 4404, reason: 'Room not found' },
  expired: { code: 4404, reason: 'Room closed' },
  full: { code: 4403, reason: 'Room is full' },
  tooManyTabs: { code: 4409, reason: 'Opened in too many tabs' },
  tooFast: { code: 4429, reason: 'Too many messages' },
  /** Not a 44xx: the client may try again later. */
  busy: { code: 1013, reason: 'Server is busy' },
};

/** What a room needs of a socket. */
export type Connection = {
  send(data: string): void;
  close(code: number, reason: string): void;
};

/** What the owner of a socket calls. */
export type Session = {
  message(text: string): void;
  closed(): void;
};

export type RoomOptions = {
  catalog: Song[];
  previews: PreviewLookup;
  saveRound: (result: RoundResult) => Promise<void>;
  log: { warn(details: object, message: string): void };
  now?: () => number;
  /** Numbers in [0, 1), for the order of the songs. */
  random?: () => number;
  maxRooms?: number;
  maxSockets?: number;
};

type Socket = {
  user: User;
  /** Once it has sent `join`. */
  joined: boolean;
  /** Messages it may still send, as of `refilledAt`. */
  allowance: number;
  refilledAt: number;
  /** When a repeated `join` was last answered. */
  repeatedAt: number;
};

type Room = {
  state: GameState;
  createdBy: string;
  /** Every open socket, oldest first. */
  sockets: Map<Connection, Socket>;
  /** Changed since the last views were sent: the next tick sends them. */
  dirty: boolean;
  /** When the last joined socket went, or null while there is one. */
  emptySince: number | null;
  /** Previews for a start are being looked up. */
  starting: boolean;
};

/** Only a short code of capitals: an error's text can hold email addresses. */
function errorCode(error: unknown) {
  const { code, cause } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown } };
  return [code, cause?.code].find(
    (value) => typeof value === 'string' && /^[A-Z0-9_]{1,32}$/.test(value),
  );
}

export type Rooms = ReturnType<typeof createRooms>;

export function createRooms(options: RoomOptions) {
  const { catalog, previews, saveRound, log, now = Date.now, random = Math.random } = options;
  const { maxRooms = MAX_ROOMS, maxSockets = MAX_SOCKETS } = options;
  const rooms = new Map<string, Room>();

  const timer = setInterval(tick, TICK_MS);
  timer.unref();

  /** A bug in one room must not stop the process, which holds them all. */
  function guard(doing: string, work: () => void) {
    try {
      work();
    } catch (error) {
      log.warn({ code: errorCode(error) }, `${doing} failed`);
    }
  }

  function sendText(connection: Connection, data: string) {
    guard('sending', () => connection.send(data));
  }

  function send(connection: Connection, message: ServerMessage) {
    sendText(connection, JSON.stringify(message));
  }

  function sendState(room: Room, connection: Connection, email: string) {
    send(connection, { type: 'state', view: viewFor(room.state, email) });
  }

  function sendTo(room: Room, email: string, message: ServerMessage) {
    for (const [connection, { user, joined }] of room.sockets) {
      if (joined && user.email === email) send(connection, message);
    }
  }

  function broadcast(room: Room) {
    room.dirty = false;
    const views = new Map<string, string>();
    for (const [connection, { user, joined }] of room.sockets) {
      if (!joined) continue;
      let view = views.get(user.email);
      if (!view) {
        view = JSON.stringify({ type: 'state', view: viewFor(room.state, user.email) });
        views.set(user.email, view);
      }
      sendText(connection, view);
    }
  }

  /** A failure is logged and the game goes on. */
  async function save(result: RoundResult) {
    try {
      await saveRound(result);
    } catch (error) {
      const { gameId, round } = result;
      log.warn({ gameId, round, code: errorCode(error) }, 'saving a round failed');
    }
  }

  function dispatch(room: Room, event: GameEvent) {
    const { phase, round } = room.state;
    const { state, effects } = reduce(room.state, event, now(), catalog);
    room.state = state;
    for (const effect of effects) {
      // A new phase goes out at once; the rest is gathered up until the next tick,
      // or a full room would be sent thousands of views a second.
      if (effect.type === 'broadcast') {
        if (state.phase !== phase || state.round !== round) broadcast(room);
        else room.dirty = true;
      } else if (effect.type === 'tell') sendTo(room, effect.email, effect.message);
      else void save(effect.result);
    }
  }

  function hasJoined(room: Room, email?: string) {
    return [...room.sockets.values()].some(
      (s) => s.joined && (email === undefined || s.user.email === email),
    );
  }

  /** Forgets a socket. The player leaves when it was their last. */
  function remove(room: Room, connection: Connection) {
    const socket = room.sockets.get(connection);
    if (!socket) return;
    room.sockets.delete(connection);
    if (!socket.joined || hasJoined(room, socket.user.email)) return;
    if (!hasJoined(room)) room.emptySince = now();
    dispatch(room, { type: 'leave', email: socket.user.email });
  }

  function join(room: Room, connection: Connection) {
    const socket = room.sockets.get(connection);
    if (!socket) return;
    // A repeat only asks for the state again: a join would send it to everyone.
    if (socket.joined) {
      if (now() - socket.repeatedAt < REPEAT_JOIN_MS) return;
      socket.repeatedAt = now();
      sendState(room, connection, socket.user.email);
      return;
    }
    socket.joined = true;
    dispatch(room, { type: 'join', user: socket.user });
    if (room.state.players.has(socket.user.email)) {
      room.emptySince = null;
      sendState(room, connection, socket.user.email);
    } else {
      room.sockets.delete(connection);
      connection.close(CLOSE.full.code, CLOSE.full.reason);
    }
  }

  async function start(room: Room, email: string, rounds: number) {
    const { phase, hostEmail, code } = room.state;
    if (room.starting || phase !== 'lobby' || email !== hostEmail) return;
    room.starting = true;
    try {
      const urls = await previews(catalog).catch(() => new Map<number, string>());
      if (rooms.get(code) !== room) return;
      // Every song in random order: one without a preview gives way to the next.
      const songs = pickSongs(catalog, catalog.length, random)
        .flatMap((song) => {
          const previewUrl = urls.get(song.appleTrackId);
          return previewUrl ? [{ ...song, previewUrl }] : [];
        })
        .slice(0, rounds);
      if (songs.length < rounds) {
        log.warn({ found: songs.length, rounds }, 'not enough previews to start');
        const message = 'Could not get the song clips from Apple. Try again in a minute.';
        sendTo(room, email, { type: 'error', message });
        return;
      }
      dispatch(room, { type: 'start', email, rounds, songs });
    } finally {
      room.starting = false;
    }
  }

  function receive(room: Room, connection: Connection, text: string) {
    const socket = room.sockets.get(connection);
    if (!socket) return;
    // Never negative: the machine's clock can be set back.
    const refill = (Math.max(0, now() - socket.refilledAt) * MESSAGES_PER_SECOND) / 1000;
    socket.allowance = Math.min(MESSAGE_BURST, socket.allowance + refill) - 1;
    socket.refilledAt = now();
    if (socket.allowance < 0) {
      remove(room, connection);
      connection.close(CLOSE.tooFast.code, CLOSE.tooFast.reason);
      return;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return;
    }
    const { success, data: message } = ClientMessage.safeParse(data);
    if (!success) return;
    if (message.type === 'ping') {
      send(connection, { type: 'pong', sent: message.sent, server: now() });
      return;
    }
    if (message.type === 'join') {
      join(room, connection);
      return;
    }
    if (!socket.joined) return;
    const { email } = socket.user;
    if (message.type === 'start') {
      start(room, email, message.rounds).catch((error) => {
        log.warn({ code: errorCode(error) }, 'starting a game failed');
      });
    } else if (message.type === 'guess')
      dispatch(room, { type: 'guess', email, text: message.text });
    else if (message.type === 'again')
      dispatch(room, { type: 'again', email, gameId: randomUUID() });
    else dispatch(room, { type: 'next', email });
  }

  function drop(code: string, room: Room) {
    rooms.delete(code);
    for (const connection of room.sockets.keys()) {
      connection.close(CLOSE.expired.code, CLOSE.expired.reason);
    }
    room.sockets.clear();
  }

  function tick() {
    for (const [code, room] of rooms) {
      guard('ticking a room', () => {
        if (room.emptySince !== null && now() - room.emptySince >= EMPTY_ROOM_MS) {
          drop(code, room);
          return;
        }
        dispatch(room, { type: 'tick' });
        if (room.dirty) broadcast(room);
      });
    }
  }

  function newCode(): string {
    let code: string;
    do {
      code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  const atCapacity = () => rooms.size >= maxRooms;
  const socketCount = () => [...rooms.values()].reduce((sum, room) => sum + room.sockets.size, 0);

  return {
    /** Whether the server holds as many rooms as it will. */
    atCapacity,

    /**
     * The new room's code. At the limit, the user's oldest room that is empty or on
     * its podium makes way; undefined when all are in use, or the server is full.
     */
    create(user: User): string | undefined {
      const own = [...rooms].filter(([, room]) => room.createdBy === user.email);
      if (own.length >= ROOMS_PER_USER) {
        const idle = own.find(
          ([, room]) => room.emptySince !== null || room.state.phase === 'podium',
        );
        if (!idle) return undefined;
        drop(...idle);
      }
      if (atCapacity()) return undefined;
      const code = newCode();
      rooms.set(code, {
        state: createGame(code, randomUUID(), user, now()),
        createdBy: user.email,
        sockets: new Map(),
        dirty: false,
        emptySince: now(),
        starting: false,
      });
      return code;
    },

    /** Takes a new socket, or closes it and returns undefined. */
    connect(code: string, user: User, connection: Connection): Session | undefined {
      const room = rooms.get(code.toUpperCase());
      if (!room) {
        connection.close(CLOSE.notFound.code, CLOSE.notFound.reason);
        return undefined;
      }
      if (socketCount() >= maxSockets) {
        connection.close(CLOSE.busy.code, CLOSE.busy.reason);
        return undefined;
      }
      room.sockets.set(connection, {
        user,
        joined: false,
        allowance: MESSAGE_BURST,
        refilledAt: now(),
        repeatedAt: Number.NEGATIVE_INFINITY,
      });
      const own = [...room.sockets].filter(([, s]) => s.user.email === user.email);
      const oldest = own[0]?.[0];
      if (own.length > SOCKETS_PER_USER && oldest) {
        remove(room, oldest);
        oldest.close(CLOSE.tooManyTabs.code, CLOSE.tooManyTabs.reason);
      }
      return {
        message: (text) => guard('handling a message', () => receive(room, connection, text)),
        closed: () => guard('closing a socket', () => remove(room, connection)),
      };
    },

    /** Stops the clock. */
    close() {
      clearInterval(timer);
    },
  };
}
