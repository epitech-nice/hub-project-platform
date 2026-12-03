jest.mock('../../utils/backgroundJobs');

const request = require('supertest');
const app = require('../../app');
const Workshop = require('../../models/Workshop');
const backgroundJobs = require('../../utils/backgroundJobs');
const { createAdmin, createUser, authHeader } = require('../helpers/auth');

const makeWorkshop = (owner, overrides = {}) =>
  Workshop.create({
    title: 'Découverte de LaTeX',
    details: 'Un atelier pour apprendre LaTeX',
    instructorCount: 1,
    links: { github: 'https://github.com/org/latex-workshop', presentation: 'https://slides.example.com/latex' },
    instructors: [{ email: owner.email, userId: owner._id, isMain: true }],
    submittedBy: { userId: owner._id, name: owner.name, email: owner.email },
    ...overrides,
  });

// ─────────────────────────────────────────────
// GET /api/workshops/stats
// ─────────────────────────────────────────────
describe('GET /api/workshops/stats', () => {
  it('admin gets all-time stats → 200', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .get('/api/workshops/stats')
      .set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('total');
    expect(typeof res.body.data.total).toBe('number');
  });

  it('returns 0 total for a future school year → 200', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .get('/api/workshops/stats?schoolYear=2099-2100')
      .set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(0);
  });

  it('malformed schoolYear falls back to all-time → 200', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .get('/api/workshops/stats?schoolYear=invalid-year')
      .set(authHeader(admin));
    expect(res.status).toBe(200);
    expect(typeof res.body.data.total).toBe('number');
  });

  it('student cannot access stats → 403', async () => {
    const student = await createUser();
    const res = await request(app)
      .get('/api/workshops/stats')
      .set(authHeader(student));
    expect(res.status).toBe(403);
  });
});


// ─────────────────────────────────────────────
// Emails de changement de statut
// Le service d'emails n'adresse les intervenants et n'utilise le gabarit workshop que si on lui
// passe isWorkshop: true ; sans lui, le gabarit "projet" lit des champs que les workshops n'ont
// pas et l'envoi échoue. Ces tests vérifient donc le câblage contrôleur -> file d'attente.
// ─────────────────────────────────────────────
describe('workshop status emails', () => {
  beforeEach(() => backgroundJobs.addJob.mockClear());

  it('review that changes the status queues a workshop email', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', comments: 'Parfait' });

    expect(res.status).toBe(200);
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(1);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith(
      'sendStatusEmail',
      expect.objectContaining({ status: 'approved', isWorkshop: true })
    );
  });

  it('review that keeps the same status queues no email', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', comments: 'Commentaire ajouté' });

    expect(res.status).toBe(200);
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('completing an approved workshop queues a workshop email', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/complete`)
      .set(authHeader(admin))
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('completed');
    expect(backgroundJobs.addJob).toHaveBeenCalledWith(
      'sendStatusEmail',
      expect.objectContaining({ status: 'completed', isWorkshop: true })
    );
  });
});
