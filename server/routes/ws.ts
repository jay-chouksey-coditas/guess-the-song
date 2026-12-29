import fastifyWebsocket from '@fastify/websocket';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireUser } from '../auth.js';
import { loadConfig } from '../config.js';
import type { Connection, Rooms } from '../game/rooms.js';

/** The largest message a client may send, in bytes. */
const MAX_MESSAGE = 4096;
/** A socket that has not answered one ping by the next is dead. */
const HEARTBEAT_MS = 15_000;
/** A socket with more than this waiting to be sent is not reading. */
const MAX_BUFFERED = 1024 * 1024;
/** How long a socket has to finish closing before it is cut off. */
const CLOSE_MS = 5000;

type Sending = {
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code: number, reason: string): void;
  terminate(): void;
};

/** A socket as the rooms use it, never holding much for a client that will not read. */
export function connectionFor(socket: Sending): Connection {
  return {
    send(data) {
      if (socket.bufferedAmount > MAX_BUFFERED) socket.terminate();
      else socket.send(data);
    },
    close(code, reason) {
      socket.close(code, reason);
      setTimeout(() => socket.terminate(), CLOSE_MS).unref();
    },
  };
}

/**
 * Other *.coditas.net apps are same-site, so the session cookie goes with their
 * requests too: only the Origin header tells them apart.
 */
function originCheck(env: NodeJS.ProcessEnv) {
  const onLab = env.LAB_ENV !== undefined;
  const own = URL.parse(env.LAB_URL || `http://localhost:${loadConfig(env).port}`)?.origin;
  // Locally the page comes from Vite's port, so any port of this machine will do.
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const { origin } = request.headers;
    if (origin && (origin === own || (!onLab && local.test(origin)))) return;
    return reply.code(403).send({ error: 'Request from another site refused' });
  };
}

export async function registerRoomRoutes(
  app: FastifyInstance,
  rooms: Rooms,
  env: NodeJS.ProcessEnv,
) {
  await app.register(fastifyWebsocket, { options: { maxPayload: MAX_MESSAGE } });
  const guards = [requireUser, originCheck(env)];

  app.post('/api/rooms', { preHandler: guards }, async (request, reply) => {
    const user = currentUser(request);
    const code = user && rooms.create(user);
    if (!code) {
      if (rooms.atCapacity()) {
        return reply.code(503).send({ error: 'The server is full. Try again later.' });
      }
      return reply.code(429).send({ error: 'You already have 3 rooms in use' });
    }
    return { code };
  });

  app.get('/api/ws', { websocket: true, preHandler: guards }, (socket, request) => {
    const user = currentUser(request);
    const { code } = request.query as { code?: unknown };
    if (!user) return socket.close();
    const connection = connectionFor(socket);
    const session = rooms.connect(typeof code === 'string' ? code : '', user, connection);
    if (!session) return;

    let alive = true;
    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, HEARTBEAT_MS);
    socket.on('pong', () => {
      alive = true;
    });
    // Binary frames and pings carry nothing for the room, but count against the limit.
    socket.on('message', (data, isBinary) => session.message(isBinary ? '' : data.toString()));
    // `ws` answers each ping by itself, which queues data like any other send.
    socket.on('ping', () => {
      if (socket.bufferedAmount > MAX_BUFFERED) socket.terminate();
      else session.message('');
    });
    socket.on('close', () => {
      clearInterval(heartbeat);
      session.closed();
    });
  });
}
