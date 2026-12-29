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
/** No 0, O, 1 or I: the code is read out on a call. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Why the server closes a socket. A client should not reconnect after one of these. */
export const CLOSE = {
  notFound: { code: 4404, reason: 'Room not found' },
  expired: { code: 4404, reason: 'Room closed' },
  full: { code: 4403, reason: 'Room is full' },
  tooManyTabs: { code: 4409, reason: 'Opened in too many tabs' },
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
};

type Room = {
  state: GameState;
  createdBy: string;
  /** Every open socket, oldest first. `joined` once it has sent `join`. */
  sockets: Map<Connection, { user: User; joined: boolean }>;
  /** When the last joined socket went, or null while there is one. */
  emptySince: number | null;
  /** Previews for a start are being looked up. */
  starting: boolean;
};

export type Rooms = ReturnType<typeof createRooms>;

export function createRooms(options: RoomOptions) {
  const { catalog, previews, saveRound, log, now = Date.now, random = Math.random } = options;
  const rooms = new Map<string, Room>();

  const timer = setInterval(tick, TICK_MS);
  timer.unref();

  function send(connection: Connection, message: ServerMessage) {
    connection.send(JSON.stringify(message));
  }

  function sendTo(room: Room, email: string, message: ServerMessage) {
    for (const [connection, { user, joined }] of room.sockets) {
      if (joined && user.email === email) send(connection, message);
    }
  }

  function broadcast(room: Room) {
    const views = new Map<string, string>();
    for (const [connection, { user, joined }] of room.sockets) {
      if (!joined) continue;
      let view = views.get(user.email);
      if (!view) {
        view = JSON.stringify({ type: 'state', view: viewFor(room.state, user.email) });
        views.set(user.email, view);
      }
      connection.send(view);
    }
  }

  /** A failure is logged and the game goes on. */
  async function save(result: RoundResult) {
    try {
      await saveRound(result);
    } catch (error) {
      // Only a database error code: the error itself holds email addresses.
      const { code, cause } = (error ?? {}) as { code?: unknown; cause?: { code?: unknown } };
      const found = [code, cause?.code].find(
        (value) => typeof value === 'string' && /^[A-Z0-9_]{1,32}$/.test(value),
      );
      const { gameId, round } = result;
      log.warn({ gameId, round, code: found }, 'saving a round failed');
    }
  }

  function dispatch(room: Room, event: GameEvent) {
    const { state, effects } = reduce(room.state, event, now(), catalog);
    room.state = state;
    for (const effect of effects) {
      if (effect.type === 'broadcast') broadcast(room);
      else if (effect.type === 'tell') sendTo(room, effect.email, effect.message);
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
      send(connection, { type: 'state', view: viewFor(room.state, socket.user.email) });
      return;
    }
    socket.joined = true;
    dispatch(room, { type: 'join', user: socket.user });
    if (room.state.players.has(socket.user.email)) {
      room.emptySince = null;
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
    if (message.type === 'start') void start(room, email, message.rounds);
    else if (message.type === 'guess') dispatch(room, { type: 'guess', email, text: message.text });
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
      if (room.emptySince !== null && now() - room.emptySince >= EMPTY_ROOM_MS) drop(code, room);
      else dispatch(room, { type: 'tick' });
    }
  }

  function newCode(): string {
    let code: string;
    do {
      code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    } while (rooms.has(code));
    return code;
  }

  return {
    /**
     * The new room's code. At the limit, the user's oldest empty room makes way;
     * undefined when all of them are in use.
     */
    create(user: User): string | undefined {
      const own = [...rooms].filter(([, room]) => room.createdBy === user.email);
      if (own.length >= ROOMS_PER_USER) {
        const idle = own.find(([, room]) => room.emptySince !== null);
        if (!idle) return undefined;
        drop(...idle);
      }
      const code = newCode();
      rooms.set(code, {
        state: createGame(code, randomUUID(), user, now()),
        createdBy: user.email,
        sockets: new Map(),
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
      room.sockets.set(connection, { user, joined: false });
      const own = [...room.sockets].filter(([, s]) => s.user.email === user.email);
      const oldest = own[0]?.[0];
      if (own.length > SOCKETS_PER_USER && oldest) {
        remove(room, oldest);
        oldest.close(CLOSE.tooManyTabs.code, CLOSE.tooManyTabs.reason);
      }
      return {
        message: (text) => receive(room, connection, text),
        closed: () => remove(room, connection),
      };
    },

    /** Stops the clock. */
    close() {
      clearInterval(timer);
    },
  };
}
