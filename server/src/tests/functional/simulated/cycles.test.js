const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../../app');
const SimulatedCycle = require('../../../models/SimulatedCycle');
const { createUser, createAdmin, authHeader } = require('../../helpers/auth');

const DAY = 24 * 60 * 60 * 1000;
const unknownId = () => new mongoose.Types.ObjectId().toString();

// Cycle dont les dates sont exprimées en jours par rapport à maintenant
const cycleAround = (admin, offsets, overrides = {}) => {
  const at = (d) => new Date(Date.now() + d * DAY);
  return SimulatedCycle.create({
    name: 'Cycle test',
    startDate: at(offsets.start),
    firstSubmissionDeadline: at(offsets.firstDeadline),
    firstDefenseDate: at(offsets.firstDefense),
    secondSubmissionDeadline: at(offsets.secondDeadline),
    secondDefenseDate: at(offsets.secondDefense),
    createdBy: { userId: admin._id, name: admin.name },
    ...overrides,
  });
};

const validBody = (overrides = {}) => ({
  name: '  Cycle 1 — Automne  ',
  startDate: '2026-09-04',
  firstSubmissionDeadline: '2026-09-09',
  firstDefenseDate: '2026-09-18',
  secondSubmissionDeadline: '2026-09-23',
  secondDefenseDate: '2026-10-02',
  ...overrides,
});

const iso = (d) => new Date(d).toISOString();

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────
// GET /api/simulated/cycles/current
// ─────────────────────────────────────────────
describe('GET /api/simulated/cycles/current', () => {
  it('reports the first phase while the first submission window is open', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await cycleAround(admin, { start: -2, firstDeadline: 3, firstDefense: 12, secondDeadline: 17, secondDefense: 26 });

    const res = await request(app).get('/api/simulated/cycles/current').set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.data.currentPhase).toBe(1);
    expect(res.body.data.cycle.name).toBe('Cycle test');
  });

  it('reports the second phase between the first defense and the second deadline', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await cycleAround(admin, { start: -20, firstDeadline: -15, firstDefense: -6, secondDeadline: 3, secondDefense: 12 });

    const res = await request(app).get('/api/simulated/cycles/current').set(authHeader(student));

    expect(res.body.data.currentPhase).toBe(2);
  });

  it('reports no window between the first deadline and the first defense', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await cycleAround(admin, { start: -10, firstDeadline: -5, firstDefense: 4, secondDeadline: 9, secondDefense: 18 });

    const res = await request(app).get('/api/simulated/cycles/current').set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.data).toBeNull();
  });

  it('reports no window when no cycle exists, or when all of them are over or still to come', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const empty = await request(app).get('/api/simulated/cycles/current').set(authHeader(student));

    await cycleAround(admin, { start: -60, firstDeadline: -55, firstDefense: -46, secondDeadline: -41, secondDefense: -32 });
    await cycleAround(admin, { start: 30, firstDeadline: 35, firstDefense: 44, secondDeadline: 49, secondDefense: 58 });
    const none = await request(app).get('/api/simulated/cycles/current').set(authHeader(student));

    expect(empty.body.data).toBeNull();
    expect(none.body.data).toBeNull();
  });
});

// ─────────────────────────────────────────────
// GET /api/simulated/cycles/upcoming et GET /api/simulated/cycles
// ─────────────────────────────────────────────
describe('listing the cycles', () => {
  it('upcoming returns every cycle by start date, for any authenticated user', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await cycleAround(admin, { start: 40, firstDeadline: 45, firstDefense: 54, secondDeadline: 59, secondDefense: 68 }, { name: 'Dans 40 jours' });
    await cycleAround(admin, { start: -40, firstDeadline: -35, firstDefense: -26, secondDeadline: -21, secondDefense: -12 }, { name: 'Il y a 40 jours' });
    await cycleAround(admin, { start: 10, firstDeadline: 15, firstDefense: 24, secondDeadline: 29, secondDefense: 38 }, { name: 'Dans 10 jours' });

    const res = await request(app).get('/api/simulated/cycles/upcoming').set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.data.map((c) => c.name)).toEqual(['Il y a 40 jours', 'Dans 10 jours', 'Dans 40 jours']);
  });

  it('the admin list is sorted the same way and closed to students', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await cycleAround(admin, { start: 20, firstDeadline: 25, firstDefense: 34, secondDeadline: 39, secondDefense: 48 }, { name: 'B' });
    await cycleAround(admin, { start: 5, firstDeadline: 10, firstDefense: 19, secondDeadline: 24, secondDefense: 33 }, { name: 'A' });

    const ok = await request(app).get('/api/simulated/cycles').set(authHeader(admin));
    const forbidden = await request(app).get('/api/simulated/cycles').set(authHeader(student));

    expect(ok.body.data.map((c) => c.name)).toEqual(['A', 'B']);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// POST /api/simulated/cycles
// ─────────────────────────────────────────────
describe('POST /api/simulated/cycles', () => {
  it('creates a cycle: name trimmed, deadlines set at the end of their day (UTC)', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(validBody());

    expect(res.status).toBe(201);
    const c = res.body.data;
    expect(c.name).toBe('Cycle 1 — Automne');
    expect(c.startDate).toBe('2026-09-04T00:00:00.000Z');
    expect(c.firstSubmissionDeadline).toBe('2026-09-09T23:59:59.999Z');
    expect(c.firstDefenseDate).toBe('2026-09-18T00:00:00.000Z');
    expect(c.secondSubmissionDeadline).toBe('2026-09-23T23:59:59.999Z');
    expect(c.secondDefenseDate).toBe('2026-10-02T00:00:00.000Z');
    expect(c.isDoubleCycle).toBe(false);
    expect(c.createdBy).toMatchObject({ name: admin.name });
  });

  it.each([true, 'true'])('reads the double-cycle flag %p', async (flag) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(validBody({ isDoubleCycle: flag }));

    expect(res.body.data.isDoubleCycle).toBe(true);
  });

  it.each(['name', 'startDate', 'firstSubmissionDeadline', 'firstDefenseDate', 'secondSubmissionDeadline', 'secondDefenseDate'])(
    'rejects a cycle without %s → 400',
    async (field) => {
      const admin = await createAdmin();
      const body = validBody();
      delete body[field];

      const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(body);

      expect(res.status).toBe(400);
      expect(await SimulatedCycle.countDocuments()).toBe(0);
    }
  );

  it('rejects a date that is not a date → 400', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(validBody({ startDate: 'pas-une-date' }));

    expect(res.status).toBe(400);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });

  it('a student cannot create a cycle → 403', async () => {
    const student = await createUser();

    const res = await request(app).post('/api/simulated/cycles').set(authHeader(student)).send(validBody());

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PUT /api/simulated/cycles/:id
// ─────────────────────────────────────────────
describe('PUT /api/simulated/cycles/:id', () => {
  const makeCycle = async (admin) =>
    (await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(validBody({ name: 'Original' }))).body.data;

  it('changes only the given fields and keeps deadlines at the end of the day', async () => {
    const admin = await createAdmin();
    const cycle = await makeCycle(admin);

    const res = await request(app)
      .put(`/api/simulated/cycles/${cycle._id}`)
      .set(authHeader(admin))
      .send({ name: '  Renommé ', firstSubmissionDeadline: '2026-09-11', isDoubleCycle: 'true' });

    expect(res.status).toBe(200);
    const saved = await SimulatedCycle.findById(cycle._id);
    expect(saved.name).toBe('Renommé');
    expect(iso(saved.firstSubmissionDeadline)).toBe('2026-09-11T23:59:59.999Z');
    expect(saved.isDoubleCycle).toBe(true);
    expect(iso(saved.startDate)).toBe('2026-09-04T00:00:00.000Z'); // inchangé
    expect(iso(saved.secondSubmissionDeadline)).toBe('2026-09-23T23:59:59.999Z'); // inchangé
  });

  it('can switch the double-cycle flag back off', async () => {
    const admin = await createAdmin();
    const created = await request(app).post('/api/simulated/cycles').set(authHeader(admin)).send(validBody({ isDoubleCycle: true }));

    await request(app).put(`/api/simulated/cycles/${created.body.data._id}`).set(authHeader(admin)).send({ isDoubleCycle: false });

    expect((await SimulatedCycle.findById(created.body.data._id)).isDoubleCycle).toBe(false);
  });

  it('answers 404 for an unknown cycle and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const cycle = await makeCycle(admin);

    const unknown = await request(app).put(`/api/simulated/cycles/${unknownId()}`).set(authHeader(admin)).send({ name: 'X' });
    const forbidden = await request(app).put(`/api/simulated/cycles/${cycle._id}`).set(authHeader(student)).send({ name: 'X' });

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect((await SimulatedCycle.findById(cycle._id)).name).toBe('Original');
  });
});

// ─────────────────────────────────────────────
// DELETE /api/simulated/cycles/:id
// ─────────────────────────────────────────────
describe('DELETE /api/simulated/cycles/:id', () => {
  it('deletes a cycle, answers 404 when it does not exist and 403 to a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const cycle = await cycleAround(admin, { start: 1, firstDeadline: 6, firstDefense: 15, secondDeadline: 20, secondDefense: 29 });

    const forbidden = await request(app).delete(`/api/simulated/cycles/${cycle._id}`).set(authHeader(student));
    const ok = await request(app).delete(`/api/simulated/cycles/${cycle._id}`).set(authHeader(admin));
    const gone = await request(app).delete(`/api/simulated/cycles/${cycle._id}`).set(authHeader(admin));

    expect(forbidden.status).toBe(403);
    expect(ok.status).toBe(200);
    expect(gone.status).toBe(404);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });
});

// ─────────────────────────────────────────────
// POST /api/simulated/cycles/import
// ─────────────────────────────────────────────
describe('POST /api/simulated/cycles/import', () => {
  it('creates all the cycles at once, deadlines at the end of the day', async () => {
    const admin = await createAdmin();

    const res = await request(app)
      .post('/api/simulated/cycles/import')
      .set(authHeader(admin))
      .send({ cycles: [validBody({ name: 'Un' }), validBody({
        name: 'Deux',
        startDate: '2026-10-02',
        firstSubmissionDeadline: '2026-10-07',
        firstDefenseDate: '2026-10-16',
        secondSubmissionDeadline: '2026-10-21',
        secondDefenseDate: '2026-10-30',
        isDoubleCycle: 'true',
      })] });

    expect(res.status).toBe(201);
    expect(res.body.count).toBe(2);
    const saved = await SimulatedCycle.find().sort({ startDate: 1 });
    expect(saved.map((c) => c.name)).toEqual(['Un', 'Deux']);
    expect(saved.map((c) => c.isDoubleCycle)).toEqual([false, true]);
    expect(iso(saved[0].firstSubmissionDeadline)).toBe('2026-09-09T23:59:59.999Z');
  });

  it('imports nothing when one of the cycles is invalid, and says which one', async () => {
    const admin = await createAdmin();
    const broken = validBody({ name: 'Cassé' });
    delete broken.secondDefenseDate;

    const res = await request(app)
      .post('/api/simulated/cycles/import')
      .set(authHeader(admin))
      .send({ cycles: [validBody({ name: 'Bon' }), broken] });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Cycle 2/);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });

  it.each([
    ['no list', {}],
    ['an empty list', { cycles: [] }],
    ['something that is not a list', { cycles: 'oui' }],
  ])('rejects %s → 400', async (_label, body) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles/import').set(authHeader(admin)).send(body);

    expect(res.status).toBe(400);
  });

  it('a student cannot import → 403', async () => {
    const student = await createUser();

    const res = await request(app).post('/api/simulated/cycles/import').set(authHeader(student)).send({ cycles: [validBody()] });

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// POST /api/simulated/cycles/generate
// ─────────────────────────────────────────────
describe('POST /api/simulated/cycles/generate', () => {
  it('generates consecutive 4-week cycles with their deadlines and defenses', async () => {
    const admin = await createAdmin();

    const res = await request(app)
      .post('/api/simulated/cycles/generate')
      .set(authHeader(admin))
      .send({ firstStartDate: '2026-09-04', numberOfCycles: 2 });

    expect(res.status).toBe(201);
    expect(res.body.count).toBe(2);
    const [first, second] = (await SimulatedCycle.find().sort({ startDate: 1 })).map((c) => ({
      name: c.name,
      start: iso(c.startDate),
      d1: iso(c.firstSubmissionDeadline),
      def1: iso(c.firstDefenseDate),
      d2: iso(c.secondSubmissionDeadline),
      def2: iso(c.secondDefenseDate),
      double: c.isDoubleCycle,
    }));
    expect(first).toEqual({
      name: 'Cycle 1',
      start: '2026-09-04T00:00:00.000Z',
      d1: '2026-09-09T23:59:59.999Z',
      def1: '2026-09-18T00:00:00.000Z',
      d2: '2026-09-23T23:59:59.999Z',
      def2: '2026-10-02T00:00:00.000Z',
      double: false,
    });
    // le cycle suivant démarre à la défense finale du précédent
    expect(second).toMatchObject({ name: 'Cycle 2', start: '2026-10-02T00:00:00.000Z', def2: '2026-10-30T00:00:00.000Z' });
  });

  it('continues the numbering after the existing cycles of the same prefix only', async () => {
    const admin = await createAdmin();
    for (const name of ['Cycle 3', 'Cycle 7', 'Atelier 20', 'Cycle spécial']) {
      await cycleAround(admin, { start: 1, firstDeadline: 6, firstDefense: 15, secondDeadline: 20, secondDefense: 29 }, { name });
    }

    const res = await request(app)
      .post('/api/simulated/cycles/generate')
      .set(authHeader(admin))
      .send({ firstStartDate: '2027-01-08', numberOfCycles: 2 });

    expect(res.body.data.map((c) => c.name)).toEqual(['Cycle 8', 'Cycle 9']);
  });

  it('uses a custom prefix, taken literally', async () => {
    const admin = await createAdmin();
    await cycleAround(admin, { start: 1, firstDeadline: 6, firstDefense: 15, secondDeadline: 20, secondDefense: 29 }, { name: 'A.B 4' });
    await cycleAround(admin, { start: 1, firstDeadline: 6, firstDefense: 15, secondDeadline: 20, secondDefense: 29 }, { name: 'AxB 40' });

    const res = await request(app)
      .post('/api/simulated/cycles/generate')
      .set(authHeader(admin))
      .send({ firstStartDate: '2027-01-08', numberOfCycles: 1, namePrefix: '  A.B ' });

    expect(res.body.data[0].name).toBe('A.B 5'); // "AxB 40" n'est pas pris pour un cycle "A.B"
  });

  it.each([
    ['no start date', { numberOfCycles: 2 }],
    ['no number of cycles', { firstStartDate: '2026-09-04' }],
    ['0 cycles', { firstStartDate: '2026-09-04', numberOfCycles: 0 }],
    ['27 cycles', { firstStartDate: '2026-09-04', numberOfCycles: 27 }],
    ['a number of cycles that is not a number', { firstStartDate: '2026-09-04', numberOfCycles: 'beaucoup' }],
  ])('rejects %s → 400', async (_label, body) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/simulated/cycles/generate').set(authHeader(admin)).send(body);

    expect(res.status).toBe(400);
    expect(await SimulatedCycle.countDocuments()).toBe(0);
  });

  it('accepts the maximum of 26 cycles', async () => {
    const admin = await createAdmin();

    const res = await request(app)
      .post('/api/simulated/cycles/generate')
      .set(authHeader(admin))
      .send({ firstStartDate: '2026-09-04', numberOfCycles: 26 });

    expect(res.status).toBe(201);
    expect(res.body.count).toBe(26);
  });

  it('a student cannot generate cycles → 403', async () => {
    const student = await createUser();

    const res = await request(app)
      .post('/api/simulated/cycles/generate')
      .set(authHeader(student))
      .send({ firstStartDate: '2026-09-04', numberOfCycles: 1 });

    expect(res.status).toBe(403);
  });
});
