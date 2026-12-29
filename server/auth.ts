import { randomBytes } from 'node:crypto';
import fastifyCookie, { type CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import * as client from 'openid-client';
import { loadConfig } from './config.js';

export type User = { email: string; name: string };

declare module 'fastify' {
  interface FastifyRequest {
    user: User | undefined;
  }
}

const ISSUER = 'https://potato.coditas.org';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const LOGIN_SECONDS = 10 * 60;

type Login = { state: string; nonce: string; verifier: string };

/** The web app explains these: the callback is a page a person lands on. */
const signInFailed = (reply: FastifyReply, why: 'expired' | 'failed' | 'domain') =>
  reply.redirect(`/?signin=${why}`);

export function isAllowedEmail(email: string): boolean {
  return /^[^@\s]+@coditas\.com$/i.test(email);
}

/** The signed-in user, or undefined. */
export function currentUser(request: FastifyRequest): User | undefined {
  return request.user;
}

/** preHandler for every route that shows or changes data. */
export async function requireUser(request: FastifyRequest, reply: FastifyReply) {
  if (!currentUser(request)) return reply.code(401).send({ error: 'Sign in first' });
}

export type AuthOptions = {
  env: NodeJS.ProcessEnv;
  /** Replaces Potato discovery, so tests need no network or credentials. */
  discoverOidc?: () => Promise<client.Configuration>;
};

export async function registerAuth(app: FastifyInstance, { env, discoverOidc }: AuthOptions) {
  const onLab = env.LAB_ENV !== undefined;
  const baseUrl = (env.LAB_URL || `http://localhost:${loadConfig(env).port}`).replace(/\/+$/, '');
  const redirectUri = `${baseUrl}/auth/callback`;
  // `__Host-` stops another *.coditas.net app from setting our cookies. Browsers
  // accept it only with Secure and Path=/, when setting and when clearing.
  const SESSION = onLab ? '__Host-session' : 'session';
  const LOGIN = onLab ? '__Host-login' : 'login';
  const loginPath = onLab ? '/' : '/auth';
  const cookieOptions: CookieSerializeOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: onLab,
    signed: true,
  };

  // Without SESSION_SECRET, sessions last until the process stops. On the lab
  // that is not good enough, so sign-in is turned off there instead.
  await app.register(fastifyCookie, {
    secret: env.SESSION_SECRET || randomBytes(32).toString('hex'),
  });

  const { POTATO_CLIENT_ID: clientId, POTATO_CLIENT_SECRET: clientSecret } = env;
  const discover =
    discoverOidc ??
    (clientId && clientSecret
      ? () => client.discovery(new URL(ISSUER), clientId, clientSecret)
      : undefined);
  const configured = discover && (!onLab || env.SESSION_SECRET) ? discover : undefined;
  if (!configured) app.log.warn('Potato sign-in is not configured');

  let discovery: Promise<client.Configuration> | undefined;
  function oidc(discoverNow: () => Promise<client.Configuration>) {
    discovery ??= discoverNow().catch((error) => {
      discovery = undefined;
      throw error;
    });
    return discovery;
  }

  /** The content of a signed, unexpired cookie. */
  function readCookie(request: FastifyRequest, name: string): Record<string, unknown> | undefined {
    const raw = request.cookies[name];
    if (!raw) return undefined;
    const signed = request.unsignCookie(raw);
    if (!signed.valid) return undefined;
    try {
      const data = JSON.parse(Buffer.from(signed.value, 'base64url').toString());
      return typeof data?.exp === 'number' && data.exp > Date.now() ? data : undefined;
    } catch {
      return undefined;
    }
  }

  function writeCookie(
    reply: FastifyReply,
    name: string,
    path: string,
    seconds: number,
    data: User | Login,
  ) {
    const value = JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 });
    reply.setCookie(name, Buffer.from(value).toString('base64url'), {
      ...cookieOptions,
      path,
      maxAge: seconds,
    });
  }

  const fromEmail = (email: string): User | undefined =>
    isAllowedEmail(email) ? { email, name: email.slice(0, email.indexOf('@')) } : undefined;
  // Someone's own machine only: the lab always sets LAB_ENV.
  const devUser = onLab ? undefined : fromEmail(env.DEV_USER_EMAIL?.toLowerCase() ?? '');

  function sessionUser(request: FastifyRequest): User | undefined {
    // `?as=` is a second player for trying a game alone, never without DEV_USER_EMAIL.
    const { as } = request.query as { as?: unknown };
    if (devUser && typeof as === 'string') {
      const other = fromEmail(as.toLowerCase());
      if (other) return other;
    }
    const data = readCookie(request, SESSION);
    if (typeof data?.email === 'string' && isAllowedEmail(data.email)) {
      return { email: data.email, name: String(data.name) };
    }
    return devUser;
  }

  app.decorateRequest('user', undefined);
  app.addHook('onRequest', async (request) => {
    request.user = sessionUser(request);
  });

  app.get('/auth/login', async (_request, reply) => {
    if (!configured) return reply.code(503).send({ error: 'Sign-in is not configured' });
    let config: client.Configuration;
    try {
      config = await oidc(configured);
    } catch (error) {
      app.log.error(describe(error), 'Potato discovery failed');
      return reply.code(503).send({ error: 'Potato is not answering. Try again.' });
    }
    const login: Login = {
      state: client.randomState(),
      nonce: client.randomNonce(),
      verifier: client.randomPKCECodeVerifier(),
    };
    writeCookie(reply, LOGIN, loginPath, LOGIN_SECONDS, login);
    const url = client.buildAuthorizationUrl(config, {
      redirect_uri: redirectUri,
      scope: 'openid profile email',
      state: login.state,
      nonce: login.nonce,
      code_challenge: await client.calculatePKCECodeChallenge(login.verifier),
      code_challenge_method: 'S256',
    });
    return reply.redirect(url.href);
  });

  app.get('/auth/callback', async (request, reply) => {
    const login = readCookie(request, LOGIN) as Login | undefined;
    reply.clearCookie(LOGIN, { ...cookieOptions, path: loginPath });
    if (!configured || !login?.state) {
      return signInFailed(reply, 'expired');
    }

    let claims: client.IDToken | undefined;
    try {
      // Built from our own address: behind the lab's proxy the request's host differs.
      const callback = new URL(redirectUri);
      callback.search = new URL(request.url, baseUrl).search;
      const tokens = await client.authorizationCodeGrant(await oidc(configured), callback, {
        expectedState: login.state,
        expectedNonce: login.nonce,
        pkceCodeVerifier: login.verifier,
        idTokenExpected: true,
      });
      claims = tokens.claims();
    } catch (error) {
      request.log.warn(describe(error), 'Potato sign-in failed');
      return signInFailed(reply, 'failed');
    }

    const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
    if (!isAllowedEmail(email) || claims?.email_verified === false) {
      return signInFailed(reply, 'domain');
    }
    const name = typeof claims?.name === 'string' && claims.name ? claims.name : undefined;
    writeCookie(reply, SESSION, '/', SESSION_SECONDS, {
      email,
      name: name ?? email.slice(0, email.indexOf('@')),
    });
    return reply.redirect('/');
  });

  app.get('/auth/logout', async (_request, reply) => {
    reply.clearCookie(SESSION, { ...cookieOptions, path: '/' });
    return reply.redirect('/');
  });

  app.get('/api/me', { preHandler: requireUser }, async (request) => currentUser(request));
}

/** Only these fields are logged: the full error can carry tokens or the code. */
function describe(error: unknown) {
  const { name, message, code } = error as { name?: string; message?: string; code?: string };
  return { name, message, code };
}
