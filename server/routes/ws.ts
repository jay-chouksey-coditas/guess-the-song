import fastifyWebsocket from '@fastify/websocket';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { currentUser, requireUser } from '../auth.js';
import { loadConfig } from '../config.js';
import type { Rooms } from '../game/rooms.js';

/** The largest message a client may send, in bytes. */
const MAX_MESSAGE = 4096;
/** A socket that has not answered one ping by the next is dead. */
const HEARTBEAT_MS = 15_000;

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
      return reply.code(429).send({ error: 'You already have 3 rooms in use' });
    }
    return { code };
  });

  app.get('/api/ws', { websocket: true, preHandler: guards }, (socket, request) => {
    const user = currentUser(request);
    const { code } = request.query as { code?: unknown };
    if (!user) return socket.close();
    const session = rooms.connect(typeof code === 'string' ? code : '', user, {
      send: (data) => socket.send(data),
      close: (status, reason) => socket.close(status, reason),
    });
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
    socket.on('message', (data, isBinary) => {
      if (!isBinary) session.message(data.toString());
    });
    socket.on('close', () => {
      clearInterval(heartbeat);
      session.closed();
    });
  });
}
