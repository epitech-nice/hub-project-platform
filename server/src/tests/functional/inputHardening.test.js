jest.mock('../../utils/backgroundJobs');

// Espion à la place du vrai nettoyeur : il note ce que req.body contient quand il s'exécute
const mockSeen = {};
jest.mock('express-mongo-sanitize', () => () => (req, _res, next) => {
  mockSeen.body = req.body;
  next();
});

const request = require('supertest');
const app = require('../../app');
const { createAdmin, authHeader } = require('../helpers/auth');

describe('input hardening', () => {
  it('runs the NoSQL sanitizer once the body is parsed, otherwise it never sees it', async () => {
    mockSeen.body = 'jamais appelé';
    const admin = await createAdmin();

    await request(app).post('/api/tools').set(authHeader(admin)).send({ name: 'Scie', quantity: 1 });

    expect(mockSeen.body).toMatchObject({ name: 'Scie', quantity: 1 });
  });

  it('names the invalid field in a validation error', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/tools').set(authHeader(admin)).send({ name: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe('name');
  });
});
