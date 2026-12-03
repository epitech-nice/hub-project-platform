jest.mock('../../utils/backgroundJobs');

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const request = require('supertest');
const passport = require('passport');
const app = require('../../app');
const User = require('../../models/User');
const { createUser, createAdmin, authHeader } = require('../helpers/auth');

// Fonction de vérification passée à la stratégie Microsoft : appelée à la fin de l'OAuth
const verify = (profile) =>
  new Promise((resolve, reject) => {
    passport._strategy('microsoft')._verify('access-token', 'refresh-token', profile, (err, user) => (err ? reject(err) : resolve(user)));
  });

const profileOf = (email, id = `ms-${email}`, displayName = 'Alice Martin') => ({ id, displayName, emails: [{ value: email }] });

describe('app : sécurité transverse', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...savedEnv };
  });

  describe('GET /api/health', () => {
    it('answers ok without authentication', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: 'ok' });
    });

    it('does not reveal the framework and sends the helmet headers on the API', async () => {
      const res = await request(app).get('/api/health');

      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toBeDefined();
    });

    it('exposes the standard rate-limit headers', async () => {
      const res = await request(app).get('/api/health');

      expect(res.headers['ratelimit-limit']).toBeDefined();
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
    });
  });

  describe('/uploads (PDF embedding exception)', () => {
    // Fichier réel : sur un 404 c'est le gestionnaire d'Express qui pose sa propre CSP
    const name = `app-test-${crypto.randomBytes(4).toString('hex')}.txt`;
    const file = path.join(__dirname, '../../../uploads', name);

    beforeAll(() => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'contenu');
    });

    afterAll(() => {
      fs.rmSync(file, { force: true });
    });

    it('relaxes framing to the front origin only when FRONTEND_URL is configured', async () => {
      process.env.FRONTEND_URL = 'https://hub.example.test';

      const res = await request(app).get(`/uploads/${name}`);

      expect(res.status).toBe(200);
      expect(res.headers['x-frame-options']).toBeUndefined();
      expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(res.headers['content-security-policy']).toBe('frame-ancestors https://hub.example.test');
    });

    it('drops the CSP altogether when no front origin is configured', async () => {
      delete process.env.FRONTEND_URL;

      const res = await request(app).get(`/uploads/${name}`);

      expect(res.headers['x-frame-options']).toBeUndefined();
      expect(res.headers['content-security-policy']).toBeUndefined();
    });

    it('does not apply to the API, which keeps the helmet defaults', async () => {
      process.env.FRONTEND_URL = 'https://hub.example.test';

      const res = await request(app).get('/api/health');

      expect(res.headers['content-security-policy']).not.toContain('frame-ancestors https://hub.example.test');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    });
  });

  describe('CORS', () => {
    it('accepts the local dev origin and allows credentials', async () => {
      const res = await request(app).get('/api/health').set('Origin', 'http://localhost:3000');

      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3000');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('accepts requests without an Origin header (curl, server to server)', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
    });

    it('refuses an unknown origin', async () => {
      const res = await request(app).get('/api/health').set('Origin', 'https://evil.example.test');

      expect(res.status).toBe(500);
      expect(res.body).toMatchObject({ success: false, error: expect.stringContaining('CORS') });
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('body parsing', () => {
    it('rejects a JSON body above 10 kB with 413', async () => {
      const admin = await createAdmin();

      const res = await request(app)
        .post('/api/tools')
        .set(authHeader(admin))
        .send({ name: 'x'.repeat(11 * 1024) });

      expect(res.status).toBe(413);
      expect(res.body.success).toBe(false);
    });

    it('answers 400 on malformed JSON', async () => {
      const admin = await createAdmin();

      const res = await request(app).post('/api/tools').set(authHeader(admin)).set('Content-Type', 'application/json').send('{"name":');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('rate limiters (identification by token, never blocking on a bad token)', () => {
    it.each([
      ['no Authorization header', {}],
      ['a non-Bearer scheme', { Authorization: 'Basic abc' }],
      ['a Bearer token that is not a JWT', { Authorization: 'Bearer pas-un-jwt' }],
    ])('serves a request with %s', async (_label, headers) => {
      const res = await request(app).get('/api/health').set(headers);

      expect(res.status).toBe(200);
    });

    it('serves students and admins alike, each on their own limiter', async () => {
      const student = await createUser();
      const admin = await createAdmin();

      const asStudent = await request(app).get('/api/health').set(authHeader(student));
      const asAdmin = await request(app).get('/api/health').set(authHeader(admin));

      expect(asStudent.status).toBe(200);
      expect(asAdmin.status).toBe(200);
    });
  });
});

describe('app : connexion Microsoft (stratégie passport)', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = { ...savedEnv };
  });

  it('creates a student on the first login', async () => {
    delete process.env.APP_OWNER_EMAILS;

    const user = await verify(profileOf('alice@epitech.eu', 'ms-alice'));

    expect(user).toMatchObject({ email: 'alice@epitech.eu', name: 'Alice Martin', role: 'student', microsoftId: 'ms-alice' });
    expect(await User.countDocuments()).toBe(1);
  });

  it('reuses the existing account and refreshes the last login without duplicating it', async () => {
    const existing = await createUser({ microsoftId: 'ms-bob', lastLogin: new Date('2026-01-01') });

    const user = await verify(profileOf('bob@epitech.eu', 'ms-bob'));

    expect(String(user._id)).toBe(String(existing._id));
    expect(user.lastLogin.getTime()).toBeGreaterThan(new Date('2026-01-01').getTime());
    expect(await User.countDocuments()).toBe(1);
  });

  it('creates an admin when the email is in APP_OWNER_EMAILS', async () => {
    process.env.APP_OWNER_EMAILS = 'owner@epitech.eu,autre@epitech.eu';

    const user = await verify(profileOf('owner@epitech.eu', 'ms-owner'));

    expect(user.role).toBe('admin');
  });

  it('promotes an existing student whose email joined APP_OWNER_EMAILS, and never demotes', async () => {
    process.env.APP_OWNER_EMAILS = 'owner@epitech.eu';
    await createUser({ microsoftId: 'ms-owner', email: 'owner@epitech.eu', role: 'student' });
    const adminNotOwner = await createAdmin({ microsoftId: 'ms-admin', email: 'admin@epitech.eu' });

    const promoted = await verify(profileOf('owner@epitech.eu', 'ms-owner'));
    const kept = await verify(profileOf('admin@epitech.eu', 'ms-admin'));

    expect(promoted.role).toBe('admin');
    expect(String(kept._id)).toBe(String(adminNotOwner._id));
    expect(kept.role).toBe('admin');
  });

  it('does not make an admin of a lookalike email', async () => {
    process.env.APP_OWNER_EMAILS = 'owner@epitech.eu';

    const user = await verify(profileOf('owner@epitech.eu.evil.test', 'ms-evil'));

    expect(user.role).toBe('student');
  });

  it('hands a database failure back to passport instead of crashing', async () => {
    jest.spyOn(User, 'findOne').mockRejectedValueOnce(new Error('base indisponible'));

    await expect(verify(profileOf('carol@epitech.eu'))).rejects.toThrow('base indisponible');
  });
});
