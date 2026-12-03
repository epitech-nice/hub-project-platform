// passport est remplacé : on ne teste ici que le calcul de la page de retour après connexion
jest.mock('passport', () => ({
  authenticate: () => (req, _res, next) => {
    req.user = { _id: 'u-1', name: 'Alice', email: 'alice@epitech.eu', role: 'student' };
    next();
  },
}));

process.env.FRONTEND_URL = 'https://hub.example.test';

const express = require('express');
const request = require('supertest');

const app = express();
app.use('/api/auth', require('../../routes/auth'));

const redirectFor = async (target) => {
  const state = Buffer.from(target, 'utf8').toString('hex');
  const res = await request(app).get('/api/auth/microsoft/callback').query({ state });
  return new URLSearchParams(new URL(res.headers.location).hash.slice(1)).get('redirectTo');
};

describe('page de retour après connexion', () => {
  beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => jest.restoreAllMocks());

  it('keeps an internal path', async () => {
    expect(await redirectFor('/projects/edit/42?tab=1')).toBe('/projects/edit/42?tab=1');
  });

  it.each([['//evil.example.test'], ['/\\evil.example.test'], ['https://evil.example.test'], ['dashboard']])('falls back to the default page for %s', async (target) => {
    expect(await redirectFor(target)).toBe('/dashboard');
  });
});
