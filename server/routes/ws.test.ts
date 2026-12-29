import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import type { User } from '../auth.js';
import type { RoundResult } from '../game/engine.js';
import type { PlayerView, ServerMessage } from '../game/protocol.js';
import { type Connection, createRooms, type RoomOptions } from '../game/rooms.js';
import type { Song } from '../songs/catalog.js';
import { connectionFor } from './ws.js';

const catalog: Song[] = Array.from({ length: 12 }, (_, i) => ({
  id: `s${i}`,
  title: `Number ${['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][i]}`,
  aliases: [],
  film: 'Film',
  year: 2000,
  appleTrackId: 100 + i,
  youtubeId: `yt${i}`,
}));
const urlOf = (song: Song) => `https://a.example/${song.appleTrackId}.m4a`;
const allPreviews = async (songs: Song[]) =>
  new Map(songs.map((song) => [song.appleTrackId, urlOf(song)]));

const asha: User = { email: 'asha@coditas.com', name: 'Asha' };
const ravi: User = { email: 'ravi@coditas.com', name: 'Ravi' };
const person = (i: number): User => ({ email: `p${i}@coditas.com`, name: `P${i}` });

/** A socket as the rooms see it. */
function socket() {
  const messages: ServerMessage[] = [];
  const closes: { code: number; reason: string }[] = [];
  const connection: Connection = {
    send: (data) => void messages.push(JSON.parse(data) as ServerMessage),
    close: (code, reason) => void closes.push({ code, reason }),
  };
  const view = (): PlayerView => {
    const state = messages.findLast((m) => m.type === 'state');
    if (!state) throw new Error('no state received');
    return state.view;
  };
  const of = <T extends ServerMessage['type']>(type: T) =>
    messages.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { connection, messages, closes, view, of };
}

describe('rooms', () => {
  let rooms: ReturnType<typeof createRooms>;
  let saved: RoundResult[];
  let warnings: unknown[];

  function make(options: Partial<RoomOptions> = {}) {
    rooms = createRooms({
      catalog,
      previews: allPreviews,
      saveRound: async (result) => void saved.push(result),
      log: { warn: (...args: unknown[]) => void warnings.push(args) },
      ...options,
    });
    return rooms;
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 });
    saved = [];
    warnings = [];
  });
  afterEach(() => {
    rooms.close();
    vi.useRealTimers();
  });

  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  function connect(code: string, user: User) {
    const s = socket();
    const session = rooms.connect(code, user, s.connection);
    if (!session) throw new Error('refused');
    const send = (message: unknown) => session.message(JSON.stringify(message));
    return { ...s, session, send };
  }
  function join(code: string, user: User) {
    const player = connect(code, user);
    player.send({ type: 'join' });
    return player;
  }
  function code(user = asha) {
    const made = rooms.create(user);
    if (!made) throw new Error('no room');
    return made;
  }
  /** Asha hosts, Ravi joins, the game starts. */
  async function started(options: Partial<RoomOptions> = {}) {
    make(options);
    const room = code();
    const host = join(room, asha);
    const guest = join(room, ravi);
    host.send({ type: 'start', rounds: 5 });
    await wait(0);
    return { room, host, guest };
  }
  const titleFor = (previewUrl: string | null) =>
    catalog.find((song) => urlOf(song) === previewUrl)?.title ?? '';

  it('makes codes of 6 characters without 0, O, 1 or I', () => {
    make();
    const codes = Array.from({ length: 200 }, (_, i) => code(person(i)));
    for (const made of codes) expect(made).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(new Set(codes).size).toBe(200);
  });

  it('closes a socket for an unknown code with a reason', () => {
    make();
    const s = socket();
    expect(rooms.connect('NOPE22', asha, s.connection)).toBeUndefined();
    expect(s.closes).toEqual([{ code: 4404, reason: 'Room not found' }]);
  });

  it('plays a full round: preview to both, then the reveal', async () => {
    const { host, guest } = await started();
    for (const player of [host, guest]) {
      expect(player.view().phase).toBe('countdown');
      expect(player.view().previewUrl).toMatch(/^https:\/\/a\.example\//);
      expect(player.view().reveal).toBeNull();
    }
    expect(guest.view().previewUrl).toBe(host.view().previewUrl);

    await wait(3000);
    expect(guest.view().phase).toBe('playing');
    const title = titleFor(guest.view().previewUrl);
    guest.send({ type: 'guess', text: title });
    host.send({ type: 'guess', text: title });

    expect(guest.of('guessResult')).toEqual([{ type: 'guessResult', correct: true, points: 1000 }]);
    for (const player of [host, guest]) {
      expect(player.view().phase).toBe('reveal');
      expect(player.view().reveal?.title).toBe(title);
    }
    await wait(0);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.scores).toHaveLength(2);
  });

  it('ends a round on time and reaches the podium', async () => {
    const { host } = await started();
    for (let round = 1; round <= 5; round++) {
      await wait(33_250);
      expect(host.view()).toMatchObject({ phase: 'reveal', round });
      host.send({ type: 'next' });
    }
    expect(host.view().phase).toBe('podium');
    expect(new Set(saved.map((r) => r.gameId)).size).toBe(1);
    expect(saved.map((r) => r.round)).toEqual([1, 2, 3, 4, 5]);
  });

  async function playToPodium(host: ReturnType<typeof join>) {
    for (let round = 1; round <= 5; round++) {
      await wait(33_250);
      host.send({ type: 'next' });
    }
    expect(host.view().phase).toBe('podium');
  }

  it('plays again in the same room, saving under a new game id', async () => {
    const { host, guest } = await started();
    await playToPodium(host);
    host.send({ type: 'again' });
    for (const player of [host, guest]) expect(player.view().phase).toBe('lobby');
    host.send({ type: 'start', rounds: 5 });
    await wait(0);
    await playToPodium(host);
    expect(saved.map((r) => r.round)).toEqual([1, 2, 3, 4, 5, 1, 2, 3, 4, 5]);
    expect(new Set(saved.slice(0, 5).map((r) => r.gameId)).size).toBe(1);
    expect(new Set(saved.map((r) => r.gameId)).size).toBe(2);
  });

  it('replaces a room left on its podium, even with people still in it', async () => {
    const { room, host, guest } = await started();
    await playToPodium(host);
    for (const made of [code(), code()]) join(made, asha);
    expect(rooms.create(asha)).toBeDefined();
    expect(guest.closes).toEqual([{ code: 4404, reason: 'Room closed' }]);
    expect(rooms.connect(room, asha, socket().connection)).toBeUndefined();
  });

  it('does not close a socket because the clock stepped back', () => {
    make();
    const host = join(code(), asha);
    vi.setSystemTime(Date.now() - 60_000);
    host.send({ type: 'ping', sent: 1 });
    expect(host.closes).toEqual([]);
    expect(host.of('pong')).toHaveLength(1);
  });

  it('gives each game its own id', async () => {
    await started();
    for (const player of [1, 2]) {
      const host = join(code(person(player)), person(player));
      host.send({ type: 'start', rounds: 5 });
    }
    await wait(33_250);
    expect(new Set(saved.map((r) => r.gameId)).size).toBe(3);
  });

  it('replaces a song that has no preview before its countdown', async () => {
    const missing = catalog.slice(0, 7);
    const { host } = await started({
      previews: async (songs) => {
        const found = await allPreviews(songs);
        for (const song of missing) found.delete(song.appleTrackId);
        return found;
      },
    });
    const heard = new Set<string>();
    for (let round = 1; round <= 5; round++) {
      heard.add(host.view().previewUrl ?? '');
      await wait(33_250);
      host.send({ type: 'next' });
    }
    expect(heard).toEqual(new Set(catalog.slice(7).map(urlOf)));
  });

  it.each([
    ['too few previews', async () => new Map<number, string>()],
    ['a failed lookup', () => Promise.reject(new Error('offline'))],
  ])('tells the host and stays in the lobby on %s, then can start again', async (_, previews) => {
    let fail = true;
    const { host, guest } = await started({
      previews: (songs) => (fail ? previews() : allPreviews(songs)),
    });
    expect(host.view().phase).toBe('lobby');
    expect(host.of('error')).toHaveLength(1);
    expect(guest.of('error')).toHaveLength(0);
    fail = false;
    host.send({ type: 'start', rounds: 5 });
    await wait(0);
    expect(host.view().phase).toBe('countdown');
  });

  it('ignores a second start while the previews are being looked up', async () => {
    let lookups = 0;
    let release = () => {};
    const gate = new Promise<void>((done) => {
      release = done;
    });
    const { host } = await started({
      previews: async (songs) => {
        lookups += 1;
        await gate;
        return allPreviews(songs);
      },
    });
    host.send({ type: 'start', rounds: 10 });
    release();
    await wait(0);
    expect(lookups).toBe(1);
    expect(host.view()).toMatchObject({ phase: 'countdown', totalRounds: 5 });
  });

  it('does not look up previews for someone who is not the host', async () => {
    let lookups = 0;
    make({
      previews: async (songs) => {
        lookups += 1;
        return allPreviews(songs);
      },
    });
    const room = code();
    join(room, asha);
    join(room, ravi).send({ type: 'start', rounds: 5 });
    await wait(0);
    expect(lookups).toBe(0);
  });

  it('ignores malformed and unknown messages', () => {
    make();
    const host = join(code(), asha);
    const before = host.messages.length;
    for (const text of ['{', '', 'null', '[]', '"join"', '{"type":"boom"}', '{"type":"guess"}']) {
      host.session.message(text);
    }
    expect(host.messages).toHaveLength(before);
    expect(host.closes).toEqual([]);
  });

  it('answers a ping with the server time', () => {
    make();
    const host = connect(code(), asha);
    host.send({ type: 'ping', sent: 42 });
    expect(host.messages).toEqual([{ type: 'pong', sent: 42, server: 1_000_000 }]);
  });

  it('answers a repeated join to that socket only, at most once a second', async () => {
    make();
    const room = code();
    const host = join(room, asha);
    const guest = join(room, ravi);
    await wait(250);
    const [toHost, toGuest] = [host.messages.length, guest.messages.length];
    for (let i = 0; i < 5; i++) guest.send({ type: 'join' });
    await wait(500);
    guest.send({ type: 'join' });
    expect(guest.messages).toHaveLength(toGuest + 1);
    await wait(500);
    guest.send({ type: 'join' });
    expect(guest.messages).toHaveLength(toGuest + 2);
    expect(host.messages).toHaveLength(toHost);
  });

  it('closes a socket that sends too many messages', () => {
    make();
    const room = code();
    const host = join(room, asha);
    const guest = join(room, ravi);
    for (let i = 0; i < 100; i++) guest.send({ type: 'ping', sent: i });
    expect(guest.closes).toEqual([{ code: 4429, reason: 'Too many messages' }]);
    expect(guest.of('pong').length).toBeLessThan(21);
    expect(host.closes).toEqual([]);
  });

  it('leaves room for the pings and guesses of an honest client', async () => {
    const { host } = await started();
    await wait(3000);
    for (let i = 0; i < 10; i++) host.send({ type: 'ping', sent: i });
    for (let second = 0; second < 25; second++) {
      await wait(1000);
      host.send({ type: 'guess', text: 'no idea' });
      host.send({ type: 'ping', sent: second });
    }
    expect(host.closes).toEqual([]);
    expect(host.of('guessResult')).toHaveLength(25);
  });

  it('sends a joiner the state at once, and the others one view per tick', async () => {
    make();
    const room = code();
    const host = join(room, asha);
    await wait(250);
    const before = host.of('state').length;
    const guests = Array.from({ length: 20 }, (_, i) => join(room, person(i)));
    expect(guests[0]?.view().players.length).toBeGreaterThan(1);
    expect(host.of('state')).toHaveLength(before);
    await wait(250);
    expect(host.of('state')).toHaveLength(before + 1);
    expect(host.view().players).toHaveLength(21);
    await wait(1000);
    expect(host.of('state')).toHaveLength(before + 1);
  });

  it('batches correct guesses but sends the result and the reveal at once', async () => {
    const { host, guest } = await started();
    await wait(3000);
    const before = host.of('state').length;
    guest.send({ type: 'guess', text: titleFor(guest.view().previewUrl) });
    expect(guest.of('guessResult')).toHaveLength(1);
    expect(host.of('state')).toHaveLength(before);
    await wait(250);
    expect(host.view().players[1]?.gotIt).toBe(true);
    host.send({ type: 'guess', text: titleFor(host.view().previewUrl) });
    expect(host.view().phase).toBe('reveal');
  });

  it('survives a socket that fails to send, without logging the error', async () => {
    make();
    const room = code();
    let broken = false;
    const bad = socket();
    const send = bad.connection.send;
    bad.connection.send = (data) => {
      if (broken) throw new Error('asha@coditas.com');
      send(data);
    };
    const session = rooms.connect(room, asha, bad.connection);
    session?.message('{"type":"join"}');
    await wait(250);
    broken = true;
    expect(() => session?.message('{"type":"ping","sent":1}')).not.toThrow();
    const guest = join(room, ravi);
    await wait(250);
    expect(() => session?.closed()).not.toThrow();
    await wait(250);
    expect(guest.view().players[0]?.connected).toBe(false);
    expect(warnings.length).toBeGreaterThan(0);
    expect(JSON.stringify(warnings)).not.toContain('@');
  });

  it('survives a start that fails, and can start again', async () => {
    let fail = true;
    const { host } = await started({
      random: () => {
        if (fail) throw new Error('asha@coditas.com');
        return 0;
      },
    });
    expect(host.view().phase).toBe('lobby');
    expect(warnings).toHaveLength(1);
    expect(JSON.stringify(warnings)).not.toContain('@');
    fail = false;
    host.send({ type: 'start', rounds: 5 });
    await wait(0);
    expect(host.view().phase).toBe('countdown');
  });

  it('refuses a new room when the server holds too many', () => {
    make({ maxRooms: 2 });
    code(person(1));
    expect(rooms.atCapacity()).toBe(false);
    code(person(2));
    expect(rooms.atCapacity()).toBe(true);
    expect(rooms.create(person(3))).toBeUndefined();
  });

  it('refuses a new socket when the server holds too many', () => {
    make({ maxSockets: 2 });
    const room = code();
    const first = join(room, asha);
    join(room, ravi);
    const s = socket();
    expect(rooms.connect(room, person(1), s.connection)).toBeUndefined();
    expect(s.closes).toEqual([{ code: 1013, reason: 'Server is busy' }]);
    first.session.closed();
    expect(rooms.connect(room, person(1), socket().connection)).toBeDefined();
  });

  it('keeps going and hides the error when saving a round fails', async () => {
    const { host } = await started({
      saveRound: () => {
        const cause = Object.assign(new Error('asha@coditas.com'), { code: '57P01' });
        return Promise.reject(new Error('insert asha@coditas.com ravi@coditas.com', { cause }));
      },
    });
    await wait(33_250);
    host.send({ type: 'next' });
    expect(host.view()).toMatchObject({ phase: 'countdown', round: 2 });
    expect(warnings).toHaveLength(1);
    expect(JSON.stringify(warnings)).toContain('57P01');
    expect(JSON.stringify(warnings)).not.toContain('@');
    expect(JSON.stringify(host.messages)).not.toContain('@');
  });

  it('survives a saveRound that throws at once', async () => {
    const { host } = await started({
      saveRound: () => {
        throw new Error('boom');
      },
    });
    await wait(33_250);
    expect(host.view().phase).toBe('reveal');
    expect(warnings).toHaveLength(1);
  });

  it('marks a player away only when their last socket closes', async () => {
    make();
    const room = code();
    const host = join(room, asha);
    const first = join(room, ravi);
    const second = join(room, ravi);
    const connected = () => host.view().players.find((p) => p.name === 'Ravi')?.connected;
    first.session.closed();
    await wait(250);
    expect(connected()).toBe(true);
    second.session.closed();
    await wait(250);
    expect(connected()).toBe(false);
  });

  it('closes the oldest socket when one person opens more than 5', () => {
    make();
    const room = code();
    const tabs = Array.from({ length: 6 }, () => join(room, asha));
    expect(tabs[0]?.closes).toEqual([{ code: 4409, reason: 'Opened in too many tabs' }]);
    expect(tabs[1]?.closes).toEqual([]);
    expect(tabs[5]?.view().players[0]?.connected).toBe(true);
  });

  it('closes the socket of a player refused by a full room', () => {
    make();
    const room = code();
    for (let i = 0; i < 99; i++) join(room, person(i));
    join(room, asha);
    const late = join(room, ravi);
    expect(late.closes).toEqual([{ code: 4403, reason: 'Room is full' }]);
    expect(late.messages).toEqual([]);
  });

  it('hands the host over after 30 s, ticking in the lobby', async () => {
    make();
    const room = code();
    const host = join(room, asha);
    const guest = join(room, ravi);
    host.session.closed();
    await wait(30_250);
    expect(guest.view().youAreHost).toBe(true);
  });

  it('drops a room that has been empty for 10 minutes', async () => {
    make();
    const room = code();
    const host = join(room, asha);
    host.session.closed();
    await wait(10 * 60_000 - 250);
    const back = join(room, asha);
    await wait(60_000);
    back.session.closed();
    const idle = connect(room, ravi);
    await wait(10 * 60_000);
    expect(idle.closes).toEqual([{ code: 4404, reason: 'Room closed' }]);
    const s = socket();
    expect(rooms.connect(room, asha, s.connection)).toBeUndefined();
  });

  it('limits one person to 3 rooms in use', () => {
    make();
    const codes = [code(), code(), code()];
    for (const made of codes) join(made, asha);
    expect(rooms.create(asha)).toBeUndefined();
    expect(rooms.create(ravi)).toBeDefined();
  });

  it('replaces the oldest empty room instead of adding a fourth', () => {
    make();
    const [first, second] = [code(), code(), code()];
    const fourth = code();
    const s = socket();
    expect(rooms.connect(first ?? '', asha, s.connection)).toBeUndefined();
    expect(rooms.connect(second ?? '', asha, socket().connection)).toBeDefined();
    expect(rooms.connect(fourth, asha, socket().connection)).toBeDefined();
  });
});

describe('room routes', () => {
  const LAB = {
    LAB_ENV: 'prod',
    LAB_URL: 'https://guess-the-song.coditas.net',
    SESSION_SECRET: 'test-only-session-secret-0123456789',
  };
  const ORIGIN = LAB.LAB_URL;
  const apps: FastifyInstance[] = [];

  async function build(env: NodeJS.ProcessEnv = LAB) {
    const app = await buildApp({
      env,
      pingDb: async () => {},
      previews: allPreviews,
      webDir: 'no-such-folder',
    });
    apps.push(app);
    await app.ready();
    return app;
  }
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  function headers(app: FastifyInstance, user: User | null, origin: string | null = ORIGIN) {
    const value = Buffer.from(JSON.stringify({ ...user, exp: Date.now() + 60_000 }));
    return {
      ...(origin !== null && { origin }),
      ...(user && { cookie: `__Host-session=${app.signCookie(value.toString('base64url'))}` }),
    };
  }
  async function room(app: FastifyInstance) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: headers(app, asha),
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { code: string }).code;
  }
  async function open(app: FastifyInstance, code: string, user: User) {
    const messages: ServerMessage[] = [];
    let closed: (value: [number, string]) => void = () => {};
    const close = new Promise<[number, string]>((done) => {
      closed = done;
    });
    const ws = await app.injectWS(
      `/api/ws?code=${code}`,
      { headers: headers(app, user) },
      {
        onInit: (client) => {
          client.on('message', (data) => messages.push(JSON.parse(String(data))));
          client.on('close', (status, reason) => closed([status, String(reason)]));
        },
      },
    );
    return { ws, messages, close };
  }

  it('creates a room for a signed-in user', async () => {
    const app = await build();
    expect(await room(app)).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it('refuses a fourth room in use with 429', async () => {
    const app = await build();
    for (let i = 0; i < 3; i++) {
      const player = await open(app, await room(app), asha);
      player.ws.send('{"type":"join"}');
      await vi.waitFor(() => expect(player.messages).not.toHaveLength(0));
    }
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: headers(app, asha),
    });
    expect(res.statusCode).toBe(429);
  });

  it('refuses POST /api/rooms without sign-in', async () => {
    const app = await build();
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: headers(app, null),
    });
    expect(res.statusCode).toBe(401);
  });

  it.each([
    'https://evil.coditas.net',
    'https://guess-the-song.coditas.net.evil.io',
    'http://guess-the-song.coditas.net',
    'http://localhost:5173',
    'null',
    null,
  ])('refuses the origin %j on the lab', async (origin) => {
    const app = await build();
    const options = { headers: headers(app, asha, origin) };
    const res = await app.inject({ method: 'POST', url: '/api/rooms', ...options });
    expect(res.statusCode).toBe(403);
    await expect(app.injectWS(`/api/ws?code=${await room(app)}`, options)).rejects.toThrow('403');
  });

  it('accepts the local dev server origin off the lab', async () => {
    const app = await build({ DEV_USER_EMAIL: 'dev@coditas.com' });
    for (const origin of ['http://localhost:5173', 'http://127.0.0.1:3000']) {
      const res = await app.inject({ method: 'POST', url: '/api/rooms', headers: { origin } });
      expect(res.statusCode).toBe(200);
    }
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: { origin: 'http://localhost.evil.io' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('refuses an upgrade without sign-in', async () => {
    const app = await build();
    const code = await room(app);
    await expect(
      app.injectWS(`/api/ws?code=${code}`, { headers: headers(app, null) }),
    ).rejects.toThrow('401');
  });

  it.each(['NOPE22', ''])('closes the unknown code %j with a reason', async (code) => {
    const app = await build();
    const { close } = await open(app, code, asha);
    expect(await close).toEqual([4404, 'Room not found']);
  });

  it('carries a game over the socket', async () => {
    const app = await build();
    const code = await room(app);
    const host = await open(app, code.toLowerCase(), asha);
    host.ws.send('{"type":"join"}');
    host.ws.send('{"type":"start","rounds":5}');
    await vi.waitFor(() =>
      expect(host.messages.at(-1)).toMatchObject({ view: { phase: 'countdown', code } }),
    );
  });

  it.each([
    ['binary frames', (ws: { send(data: Buffer): void }) => ws.send(Buffer.from('x'))],
    ['protocol pings', (ws: { ping(): void }) => ws.ping()],
  ])('counts %s against the message limit', async (_label, flood) => {
    const app = await build();
    const player = await open(app, await room(app), asha);
    for (let i = 0; i < 100; i++) flood(player.ws);
    expect((await player.close)[0]).toBe(4429);
  });

  it('closes only the socket that sends an oversized message', async () => {
    const app = await build();
    const code = await room(app);
    const host = await open(app, code, asha);
    const guest = await open(app, code, ravi);
    host.ws.send('{"type":"join"}');
    guest.ws.send('{"type":"join"}');
    await vi.waitFor(() => expect(guest.messages).not.toHaveLength(0));
    guest.ws.send('x'.repeat(5000));
    expect((await guest.close)[0]).toBe(1009);
    await vi.waitFor(() =>
      expect(host.messages.at(-1)).toMatchObject({
        view: { players: [{ connected: true }, { connected: false }] },
      }),
    );
    host.ws.send('{"type":"ping","sent":1}');
    await vi.waitFor(() => expect(host.messages.at(-1)).toMatchObject({ type: 'pong', sent: 1 }));
  });
});

describe('a socket that does not read', () => {
  const fake = (bufferedAmount: number) => {
    const calls: string[] = [];
    const socket = {
      bufferedAmount,
      send: () => void calls.push('send'),
      close: () => void calls.push('close'),
      terminate: () => void calls.push('terminate'),
    };
    return { calls, connection: connectionFor(socket) };
  };
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is sent to while less than 1 MB waits', () => {
    const { calls, connection } = fake(1024 * 1024);
    connection.send('x');
    expect(calls).toEqual(['send']);
  });

  it('is terminated when more than that waits', () => {
    const { calls, connection } = fake(1024 * 1024 + 1);
    connection.send('x');
    expect(calls).toEqual(['terminate']);
  });

  it('is terminated if it does not finish closing', async () => {
    vi.useFakeTimers();
    const { calls, connection } = fake(0);
    connection.close(4429, 'Too many messages');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toEqual(['close', 'terminate']);
  });
});
