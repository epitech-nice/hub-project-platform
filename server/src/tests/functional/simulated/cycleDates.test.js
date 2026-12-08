jest.mock('../../../utils/backgroundJobs');

const request = require('supertest');
const app = require('../../../app');
const SimulatedCycle = require('../../../models/SimulatedCycle');
const { createAdmin, authHeader } = require('../../helpers/auth');

const dates = (overrides = {}) => ({
  startDate: '2026-12-07',
  firstSubmissionDeadline: '2026-12-12',
  firstDefenseDate: '2026-12-21',
  secondSubmissionDeadline: '2026-12-26',
  secondDefenseDate: '2027-01-04',
  ...overrides,
});
const body = (overrides = {}) => ({ name: 'Cycle 1', ...dates(overrides) });

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

const BAD_ORDERS = [
  ['the first deadline before the start', { firstSubmissionDeadline: '2026-12-01' }],
  ['the first defense before the first deadline', { firstDefenseDate: '2026-12-10' }],
  ['the second deadline before the first defense', { secondSubmissionDeadline: '2026-12-15' }],
  ['the second defense before the second deadline', { secondDefenseDate: '2026-12-20' }],
  ['the first deadline the day before the start', { firstSubmissionDeadline: '2026-12-06' }],
];

describe('POST /api/simulated/cycles : chronologie des dates', () => {
  it('accepts dates in chronological order', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(body());

    expect(res.status).toBe(201);
  });

  it.each(BAD_ORDERS)('refuses %s with 400 and creates nothing', async (_label, override) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(body(override));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/chronologique|ordre/i);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });

  it('refuses a date that is not a date', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(body({ startDate: 'pas une date' }));

    expect(res.status).toBe(400);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });
});

describe('PUT /api/simulated/cycles/:id : chronologie sur les valeurs finales', () => {
  const makeCycle = async (admin) => {
    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(body());
    return res.body.data._id;
  };

  it('accepts a change that keeps the order', async () => {
    const admin = await createAdmin();
    const id = await makeCycle(admin);

    const res = await request(app).put(`/api/simulated/cycles/${id}`).set(authHeader(admin)).send({ secondDefenseDate: '2027-01-08' });

    expect(res.status).toBe(200);
  });

  it('refuses a partial change that breaks the order with the stored dates, and keeps the cycle intact', async () => {
    const admin = await createAdmin();
    const id = await makeCycle(admin);

    const res = await request(app).put(`/api/simulated/cycles/${id}`).set(authHeader(admin)).send({ startDate: '2026-12-30' });

    expect(res.status).toBe(400);
    const stored = await SimulatedCycle.findById(id);
    expect(stored.startDate.toISOString().slice(0, 10)).toBe('2026-12-07');
  });
});

describe('POST /api/simulated/cycles/import : chronologie', () => {
  it('names the faulty cycle and imports nothing', async () => {
    const admin = await createAdmin();

    const res = await request(app)
      .post('/api/simulated/cycles/import')
      .set(authHeader(admin))
      .send({ cycles: [body({ name: 'Bon' }), body({ name: 'Mauvais', firstDefenseDate: '2026-12-01' })] });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Cycle 2/);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });
});
