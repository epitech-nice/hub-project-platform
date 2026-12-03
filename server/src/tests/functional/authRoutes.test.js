// La poignée de main OAuth avec Microsoft ne peut pas être jouée en test : passport est remplacé
// par un double qui enregistre les options reçues et injecte l'utilisateur « authentifié ».
const mockAuthenticate = jest.fn();

jest.mock('passport', () => ({
  authenticate: (...args) => mockAuthenticate(...args),
}));

const express = require('express');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const config = require('../../config/auth');

const FRONT = 'https://hub.example.test';

const buildApp = (authenticatedUser) => {
  // Le double de passport.authenticate : pose l'utilisateur, ou laisse la requête sans utilisateur
  mockAuthenticate.mockImplementation((_strategy, options) => (req, _res, next) => {
    req.authOptions = options;
    if (authenticatedUser) req.user = authenticatedUser;
    next();
  });
  const app = express();
  app.use('/api/auth', require('../../routes/auth'));
  return app;
};

const loadRouter = (authenticatedUser) => {
  let app;
  jest.isolateModules(() => {
    app = buildApp(authenticatedUser);
  });
  return app;
};

const fragmentOf = (res) => new URLSearchParams(new URL(res.headers.location).hash.slice(1));

describe('routes/auth', () => {
  const savedFront = process.env.FRONTEND_URL;

  beforeEach(() => {
    process.env.FRONTEND_URL = FRONT;
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mockAuthenticate.mockReset();
    if (savedFront === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = savedFront;
  });

  describe('GET /api/auth/microsoft', () => {
    it('starts the Microsoft flow, asking to pick an account, without any server session', async () => {
      const app = loadRouter();
      let seen;
      mockAuthenticate.mockImplementation((strategy, options) => (req, res) => {
        seen = { strategy, options };
        res.sendStatus(204);
      });

      await request(app).get('/api/auth/microsoft');

      expect(seen.strategy).toBe('microsoft');
      expect(seen.options).toMatchObject({ prompt: 'select_account', session: false });
      expect(seen.options.state).toBeUndefined();
    });

    it('carries the requested return page in the state, hex encoded to avoid reserved characters', async () => {
      const app = loadRouter();
      let seen;
      mockAuthenticate.mockImplementation((_s, options) => (_req, res) => {
        seen = options;
        res.sendStatus(204);
      });

      await request(app).get('/api/auth/microsoft').query({ redirectTo: '/projects/edit/42?tab=a+b=c' });

      expect(seen.state).toMatch(/^[0-9a-f]+$/);
      expect(Buffer.from(seen.state, 'hex').toString('utf8')).toBe('/projects/edit/42?tab=a+b=c');
    });
  });

  describe('GET /api/auth/microsoft/callback', () => {
    const user = { _id: 'u-1', name: 'Alice', email: 'alice@epitech.eu', role: 'student' };

    it('uses the cookie-less, session-less options and sends a failed login to /login', async () => {
      const app = loadRouter(user);

      await request(app).get('/api/auth/microsoft/callback');

      expect(mockAuthenticate).toHaveBeenCalledWith('microsoft', { failureRedirect: '/login', session: false });
    });

    it('redirects a student to the front with a signed token in the fragment, never in the query', async () => {
      const app = loadRouter(user);

      const res = await request(app).get('/api/auth/microsoft/callback');

      expect(res.status).toBe(302);
      const url = new URL(res.headers.location);
      expect(url.origin + url.pathname).toBe(`${FRONT}/auth/callback`);
      expect(url.search).toBe('');
      const fragment = fragmentOf(res);
      expect(fragment.get('redirectTo')).toBe('/dashboard');
      const payload = jwt.verify(fragment.get('token'), config.jwt.secret);
      expect(payload).toMatchObject({ id: 'u-1', name: 'Alice', email: 'alice@epitech.eu', role: 'student' });
    });

    it('signs a token that expires within 8 hours', async () => {
      const app = loadRouter(user);

      const res = await request(app).get('/api/auth/microsoft/callback');

      const { iat, exp } = jwt.decode(fragmentOf(res).get('token'));
      expect(exp - iat).toBe(8 * 3600);
    });

    it('sends an admin to the admin dashboard by default', async () => {
      const app = loadRouter({ ...user, role: 'admin' });

      const res = await request(app).get('/api/auth/microsoft/callback');

      expect(fragmentOf(res).get('redirectTo')).toBe('/admin/dashboard');
    });

    it('goes back to the page requested before the login, decoded from the state', async () => {
      const app = loadRouter(user);
      const state = Buffer.from('/projects/edit/42?tab=1', 'utf8').toString('hex');

      const res = await request(app).get('/api/auth/microsoft/callback').query({ state });

      expect(fragmentOf(res).get('redirectTo')).toBe('/projects/edit/42?tab=1');
    });

    it.each([
      ['an absolute URL to another site', 'https://evil.example.test/phish'],
      ['a relative path without a leading slash', 'dashboard'],
    ])('ignores a state holding %s and keeps the default page', async (_label, target) => {
      const app = loadRouter(user);
      const state = Buffer.from(target, 'utf8').toString('hex');

      const res = await request(app).get('/api/auth/microsoft/callback').query({ state });

      expect(fragmentOf(res).get('redirectTo')).toBe('/dashboard');
    });

    it('ignores a state that is not hexadecimal', async () => {
      const app = loadRouter(user);

      const res = await request(app).get('/api/auth/microsoft/callback').query({ state: 'zz-pas-hexa' });

      expect(res.status).toBe(302);
      expect(fragmentOf(res).get('redirectTo')).toBe('/dashboard');
    });

    it('answers 500 without issuing a token when passport gave no user', async () => {
      const app = loadRouter(undefined);

      const res = await request(app).get('/api/auth/microsoft/callback');

      expect(res.status).toBe(500);
      expect(res.headers.location).toBeUndefined();
      expect(res.text).not.toContain('token');
    });

    it('answers 500 when the user has no id', async () => {
      const app = loadRouter({ name: 'Sans id' });

      const res = await request(app).get('/api/auth/microsoft/callback');

      expect(res.status).toBe(500);
    });

    it('answers 500 instead of crashing, without leaking the cause, when the token cannot be built', async () => {
      const broken = {
        _id: 'u-2',
        get name() {
          throw new Error('détail interne');
        },
      };
      const app = loadRouter(broken);

      const res = await request(app).get('/api/auth/microsoft/callback');

      expect(res.status).toBe(500);
      expect(res.text).not.toContain('détail interne');
    });
  });
});
