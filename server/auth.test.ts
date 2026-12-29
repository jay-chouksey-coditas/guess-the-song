import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import * as client from 'openid-client';
import { afterEach, describe, expect, it } from 'vitest';
import { type AppDeps, buildApp } from './app.js';
import { currentUser, isAllowedEmail, requireUser } from './auth.js';

const ISSUER = 'https://potato.coditas.org';
const LAB = {
  LAB_ENV: 'prod',
  LAB_URL: 'https://guess-the-song.coditas.net',
  SESSION_SECRET: 'test-only-session-secret-0123456789',
};

type Claims = Record<string, unknown>;

/** Potato without the network: the token endpoint returns an ID token with `claims`. */
function fakePotato(claims: Claims = {}) {
  const tokenRequests: URLSearchParams[] = [];
  let nonce = '';
  const config = new client.Configuration(
    {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/auth`,
      token_endpoint: `${ISSUER}/auth/token`,
    },
    'test-client',
    'test-client-secret',
  );
  config[client.customFetch] = async (_url, options) => {
    tokenRequests.push(new URLSearchParams(String(options.body)));
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const idToken = [
      part({ alg: 'RS256' }),
      part({
        iss: ISSUER,
        aud: 'test-client',
        sub: '1',
        iat: now,
        exp: now + 300,
        nonce,
        email: 'Asha.Rao@Coditas.com',
        name: 'Asha Rao',
        ...claims,
      }),
      part('signature'),
    ].join('.');
    return Response.json({ access_token: 'at', token_type: 'Bearer', id_token: idToken });
  };
  return {
    discoverOidc: async () => config,
    tokenRequests,
    setNonce: (value: string) => {
      nonce = value;
    },
  };
}

const apps: FastifyInstance[] = [];

async function build(deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = await buildApp({ pingDb: async () => {}, env: LAB, ...deps });
  app.get('/api/private', { preHandler: requireUser }, async (request) => currentUser(request));
  apps.push(app);
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

type Response_ = Awaited<ReturnType<FastifyInstance['inject']>>;
const cookie = (res: Response_, name: string) => res.cookies.find((c) => c.name === name);

/** Goes to /auth/login and returns what the browser would carry to the callback. */
async function startLogin(app: FastifyInstance, potato: ReturnType<typeof fakePotato>) {
  const res = await app.inject({ url: '/auth/login' });
  const authorize = new URL(String(res.headers.location));
  potato.setNonce(authorize.searchParams.get('nonce') ?? '');
  return {
    res,
    authorize,
    state: authorize.searchParams.get('state') ?? '',
    cookies: { '__Host-login': cookie(res, '__Host-login')?.value ?? '' },
  };
}

async function signIn(claims: Claims = {}) {
  const potato = fakePotato(claims);
  const app = await build({ discoverOidc: potato.discoverOidc });
  const login = await startLogin(app, potato);
  const res = await app.inject({
    url: `/auth/callback?code=abc&state=${login.state}`,
    cookies: login.cookies,
  });
  return { app, potato, login, res };
}

describe('isAllowedEmail', () => {
  it.each(['a@coditas.com', 'A.B@Coditas.COM'])('allows %s', (email) => {
    expect(isAllowedEmail(email)).toBe(true);
  });

  it.each([
    'a@coditas.com.evil.io',
    'a@gmail.com',
    'a@evilcoditas.com',
    'a@sub.coditas.com',
    'a@evil.io@coditas.com',
    '@coditas.com',
    'a @coditas.com',
    '',
  ])('refuses %j', (email) => {
    expect(isAllowedEmail(email)).toBe(false);
  });
});

describe('who is signed in', () => {
  it('/api/me without a cookie is 401', async () => {
    const app = await build();
    const res = await app.inject({ url: '/api/me' });
    expect(res.statusCode).toBe(401);
  });

  it('a route with requireUser is 401 without a cookie', async () => {
    const app = await build();
    expect((await app.inject({ url: '/api/private' })).statusCode).toBe(401);
  });

  it('DEV_USER_EMAIL signs in when LAB_ENV is unset', async () => {
    const app = await build({ env: { DEV_USER_EMAIL: 'dev@coditas.com' } });
    const res = await app.inject({ url: '/api/me' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ email: 'dev@coditas.com', name: 'dev' });
  });

  it.each(['prod', 'uat', ''])('DEV_USER_EMAIL is ignored when LAB_ENV is %j', async (LAB_ENV) => {
    const app = await build({ env: { ...LAB, LAB_ENV, DEV_USER_EMAIL: 'dev@coditas.com' } });
    expect((await app.inject({ url: '/api/me' })).statusCode).toBe(401);
  });

  it('DEV_USER_EMAIL outside coditas.com does not sign in', async () => {
    const app = await build({ env: { DEV_USER_EMAIL: 'dev@gmail.com' } });
    expect((await app.inject({ url: '/api/me' })).statusCode).toBe(401);
  });

  describe('?as= signs in as someone else, for trying a game alone', () => {
    const DEV = { DEV_USER_EMAIL: 'host@coditas.com' };
    const me = async (app: FastifyInstance, url: string, cookies = {}) =>
      (await app.inject({ url, cookies })).json();

    it('off the lab with DEV_USER_EMAIL set', async () => {
      const app = await build({ env: DEV });
      expect(await me(app, '/api/me?as=Player@coditas.com')).toEqual({
        email: 'player@coditas.com',
        name: 'player',
      });
      expect(await me(app, '/api/me')).toMatchObject({ email: 'host@coditas.com' });
    });

    it('only for a coditas.com address', async () => {
      const app = await build({ env: DEV });
      expect(await me(app, '/api/me?as=a@gmail.com')).toMatchObject({ email: 'host@coditas.com' });
    });

    it('not without DEV_USER_EMAIL', async () => {
      const app = await build({ env: {} });
      const res = await app.inject({ url: '/api/me?as=player@coditas.com' });
      expect(res.statusCode).toBe(401);
    });

    it.each(['prod', 'uat', ''])('never when LAB_ENV is %j', async (LAB_ENV) => {
      const app = await build({ env: { ...LAB, ...DEV, LAB_ENV } });
      const res = await app.inject({ url: '/api/me?as=player@coditas.com' });
      expect(res.statusCode).toBe(401);
    });
  });

  it('a tampered session cookie is 401', async () => {
    const { app, res } = await signIn();
    const value = cookie(res, '__Host-session')?.value ?? '';
    const [, signature] = value.split('.');
    const forged = Buffer.from(
      JSON.stringify({ email: 'boss@coditas.com', name: 'Boss', exp: Date.now() + 60_000 }),
    ).toString('base64url');
    for (const session of [`${forged}.${signature}`, `${value}x`, forged]) {
      const me = await app.inject({ url: '/api/me', cookies: { '__Host-session': session } });
      expect(me.statusCode).toBe(401);
    }
  });

  it.each([
    ['expired', { email: 'a@coditas.com', name: 'A', exp: Date.now() - 1 }],
    ['not a coditas email', { email: 'a@gmail.com', name: 'A', exp: Date.now() + 60_000 }],
    ['without an expiry', { email: 'a@coditas.com', name: 'A' }],
    ['not an object', null],
  ])('a signed session that is %s is 401', async (_label, payload) => {
    const app = await build();
    await app.ready();
    const session = app.signCookie(Buffer.from(JSON.stringify(payload)).toString('base64url'));
    const res = await app.inject({ url: '/api/me', cookies: { '__Host-session': session } });
    expect(res.statusCode).toBe(401);
  });
});

describe('potato login', () => {
  it('sends people to Potato with PKCE, state and nonce', async () => {
    const potato = fakePotato();
    const app = await build({ discoverOidc: potato.discoverOidc });
    const { res, authorize, cookies } = await startLogin(app, potato);
    expect(res.statusCode).toBe(302);
    expect(authorize.origin + authorize.pathname).toBe(`${ISSUER}/auth`);
    expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
      client_id: 'test-client',
      redirect_uri: 'https://guess-the-song.coditas.net/auth/callback',
      response_type: 'code',
      scope: 'openid profile email',
      code_challenge_method: 'S256',
      code_challenge: expect.any(String),
      state: expect.any(String),
      nonce: expect.any(String),
    });
    expect(cookies['__Host-login']).not.toBe('');
    expect(cookie(res, '__Host-login')).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      secure: true,
      path: '/',
    });
  });

  it('redirects back to localhost, without Secure cookies, off the lab', async () => {
    const potato = fakePotato();
    const app = await build({ env: { PORT: '4100' }, discoverOidc: potato.discoverOidc });
    const { res, authorize } = await startLogin(app, potato);
    expect(authorize.searchParams.get('redirect_uri')).toBe('http://localhost:4100/auth/callback');
    expect(cookie(res, 'login')).toMatchObject({ path: '/auth' });
    expect(cookie(res, 'login')?.secure).toBeFalsy();
  });

  it('signs in on the callback', async () => {
    const { app, potato, login, res } = await signIn();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
    expect(cookie(res, '__Host-session')).toMatchObject({
      httpOnly: true,
      sameSite: 'Lax',
      secure: true,
      path: '/',
    });
    expect(cookie(res, '__Host-login')).toMatchObject({ value: '', secure: true, path: '/' });

    const [token] = potato.tokenRequests;
    expect(token?.get('redirect_uri')).toBe(`${LAB.LAB_URL}/auth/callback`);
    const challenge = createHash('sha256')
      .update(token?.get('code_verifier') ?? '')
      .digest('base64url');
    expect(login.authorize.searchParams.get('code_challenge')).toBe(challenge);

    const me = await app.inject({
      url: '/api/me',
      cookies: { '__Host-session': cookie(res, '__Host-session')?.value ?? '' },
    });
    expect(me.json()).toEqual({ email: 'asha.rao@coditas.com', name: 'Asha Rao' });
  });

  it.each([
    ['a gmail address', { email: 'a@gmail.com' }],
    ['a lookalike domain', { email: 'a@coditas.com.evil.io' }],
    ['no email', { email: undefined }],
    ['an unverified email', { email_verified: false }],
  ])('refuses %s', async (_label, claims) => {
    const { res } = await signIn(claims);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/?signin=domain');
    expect(cookie(res, '__Host-session')).toBeUndefined();
  });

  it.each([
    ['another nonce', { nonce: 'other' }],
    ['another audience', { aud: 'other-client' }],
    ['another issuer', { iss: 'https://evil.example' }],
    ['an expired token', { exp: 1 }],
  ])('refuses an ID token with %s', async (_label, claims) => {
    const { res } = await signIn(claims);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/?signin=failed');
    expect(cookie(res, '__Host-session')).toBeUndefined();
  });

  it('refuses a callback whose state does not match', async () => {
    const potato = fakePotato();
    const app = await build({ discoverOidc: potato.discoverOidc });
    const { cookies } = await startLogin(app, potato);
    const res = await app.inject({ url: '/auth/callback?code=abc&state=wrong', cookies });
    expect(res.headers.location).toBe('/?signin=failed');
    expect(cookie(res, '__Host-session')).toBeUndefined();
    expect(potato.tokenRequests).toHaveLength(0);
  });

  it('refuses a callback without the login cookie', async () => {
    const potato = fakePotato();
    const app = await build({ discoverOidc: potato.discoverOidc });
    const res = await app.inject({ url: '/auth/callback?code=abc&state=x' });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/?signin=expired');
    expect(potato.tokenRequests).toHaveLength(0);
  });

  it('logout clears the session', async () => {
    const app = await build();
    const res = await app.inject({ url: '/auth/logout' });
    expect(res.statusCode).toBe(302);
    expect(cookie(res, '__Host-session')).toMatchObject({ value: '', secure: true, path: '/' });
  });

  it('uses plain cookie names off the lab, also when clearing', async () => {
    const app = await build({ env: {} });
    const res = await app.inject({ url: '/auth/logout' });
    expect(cookie(res, 'session')).toMatchObject({ value: '', path: '/' });
    expect(cookie(res, 'session')?.secure).toBeFalsy();
  });

  it('is 503 when Potato is not configured', async () => {
    const app = await build();
    expect((await app.inject({ url: '/auth/login' })).statusCode).toBe(503);
  });

  it('is 503 on the lab without SESSION_SECRET', async () => {
    const app = await build({
      env: { ...LAB, SESSION_SECRET: '' },
      discoverOidc: fakePotato().discoverOidc,
    });
    expect((await app.inject({ url: '/auth/login' })).statusCode).toBe(503);
  });

  it('tries discovery again after it fails, then remembers it', async () => {
    const potato = fakePotato();
    let calls = 0;
    const app = await build({
      discoverOidc: async () => {
        calls += 1;
        if (calls === 1) throw new Error('Potato is down');
        return potato.discoverOidc();
      },
    });
    expect((await app.inject({ url: '/auth/login' })).statusCode).toBe(503);
    expect((await app.inject({ url: '/auth/login' })).statusCode).toBe(302);
    expect((await app.inject({ url: '/auth/login' })).statusCode).toBe(302);
    expect(calls).toBe(2);
  });
});
