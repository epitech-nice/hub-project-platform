jest.mock('../../../utils/backgroundJobs');

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../../app');
const SimulatedCycle = require('../../../models/SimulatedCycle');
const SimulatedProject = require('../../../models/SimulatedProject');
const SimulatedEnrollment = require('../../../models/SimulatedEnrollment');
const backgroundJobs = require('../../../utils/backgroundJobs');
const { createUser, createAdmin, authHeader } = require('../../helpers/auth');

const DAY = 24 * 60 * 60 * 1000;
const LINK = 'https://github.com/orgs/epitech/projects/42';
const unknownId = () => new mongoose.Types.ObjectId().toString();

const makeProject = (admin, overrides = {}) =>
  SimulatedProject.create({ title: 'Projet catalogue', isActive: true, createdBy: { userId: admin._id, name: admin.name }, ...overrides });

// Inscription en base ; par défaut : phase 1, en attente
const makeEnrollment = (student, project, overrides = {}) =>
  SimulatedEnrollment.create({
    student: { userId: student._id, name: student.name, email: student.email },
    simulatedProject: { projectId: project._id, title: project.title },
    cycleNumber: 1,
    githubProjectLink: LINK,
    ...overrides,
  });

const openCycle = (admin, overrides = {}) =>
  SimulatedCycle.create({
    name: 'Cycle ouvert',
    startDate: new Date(Date.now() - DAY),
    firstSubmissionDeadline: new Date(Date.now() + 4 * DAY),
    firstDefenseDate: new Date(Date.now() + 14 * DAY),
    secondSubmissionDeadline: new Date(Date.now() + 19 * DAY),
    secondDefenseDate: new Date(Date.now() + 28 * DAY),
    createdBy: { userId: admin._id, name: admin.name },
    ...overrides,
  });

const patch = (admin, id, action, body = {}) =>
  request(app).patch(`/api/simulated/enrollments/${id}/${action}`).set(authHeader(admin)).send(body);

beforeEach(() => {
  backgroundJobs.addJob.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────
// GET /api/simulated/my-history
// ─────────────────────────────────────────────
describe('GET /api/simulated/my-history', () => {
  it('returns all my cycles, whatever their status, newest first, and nobody else\'s', async () => {
    const admin = await createAdmin();
    const me = await createUser();
    const other = await createUser();
    const a = await makeProject(admin, { title: 'A' });
    const b = await makeProject(admin, { title: 'B' });
    await makeEnrollment(me, a, { status: 'completed', submittedAt: new Date('2026-01-01') });
    await makeEnrollment(me, b, { status: 'approved', submittedAt: new Date('2026-03-01') });
    await makeEnrollment(other, a, { submittedAt: new Date('2026-02-01') });

    const res = await request(app).get('/api/simulated/my-history').set(authHeader(me));

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.data.map((e) => e.simulatedProject.title)).toEqual(['B', 'A']);
  });
});

// ─────────────────────────────────────────────
// POST /api/simulated/enroll (compléments)
// ─────────────────────────────────────────────
describe('POST /api/simulated/enroll (cycle data)', () => {
  it('copies the dates and the double-cycle flag of the open cycle and records the student and the project', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(admin, { title: 'Mon projet' });
    const cycle = await openCycle(admin, { isDoubleCycle: true });

    const res = await request(app)
      .post('/api/simulated/enroll')
      .set(authHeader(student))
      .send({ projectId: String(project._id), githubProjectLink: LINK });

    expect(res.status).toBe(201);
    const e = res.body.data;
    expect(e).toMatchObject({ phase: 1, status: 'pending', isDoubleCycle: true, githubProjectLink: LINK, cycleNumber: 1 });
    expect(e.student).toMatchObject({ name: student.name, email: student.email });
    expect(e.simulatedProject).toMatchObject({ projectId: String(project._id), title: 'Mon projet' });
    expect(new Date(e.startDate).getTime()).toBe(cycle.startDate.getTime());
    expect(new Date(e.submissionDeadline).getTime()).toBe(cycle.firstSubmissionDeadline.getTime());
    expect(new Date(e.defenseDate).getTime()).toBe(cycle.firstDefenseDate.getTime());
  });

  it('numbers the cycle after the first phases the student has already started', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const old = await makeProject(admin, { title: 'Ancien' });
    const fresh = await makeProject(admin, { title: 'Nouveau' });
    await openCycle(admin);
    await makeEnrollment(student, old, { status: 'completed', phase: 1 });
    await makeEnrollment(student, old, { status: 'rejected', phase: 1 });

    const res = await request(app)
      .post('/api/simulated/enroll')
      .set(authHeader(student))
      .send({ projectId: String(fresh._id), githubProjectLink: LINK });

    expect(res.body.data.cycleNumber).toBe(3);
  });

  it.each([
    ['a link that is not on GitHub', { githubProjectLink: 'https://gitlab.com/x/y' }],
    ['a link that is not https', { githubProjectLink: 'http://github.com/x/y' }],
    ['no project', { projectId: undefined }],
  ])('rejects %s → 400', async (_label, overrides) => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(admin);
    await openCycle(admin);

    const res = await request(app)
      .post('/api/simulated/enroll')
      .set(authHeader(student))
      .send({ projectId: String(project._id), githubProjectLink: LINK, ...overrides });

    expect(res.status).toBe(400);
    expect(await SimulatedEnrollment.countDocuments()).toBe(0);
  });

  it('answers 404 for a project that does not exist', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await openCycle(admin);

    const res = await request(app).post('/api/simulated/enroll').set(authHeader(student)).send({ projectId: unknownId(), githubProjectLink: LINK });

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PUT /api/simulated/enrollments/:id (compléments)
// ─────────────────────────────────────────────
describe('PUT /api/simulated/enrollments/:id (guards and history)', () => {
  it.each(['approved', 'rejected', 'completed'])('refuses to edit a %s cycle → 400', async (status) => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(admin);
    const e = await makeEnrollment(student, project, { status });

    const res = await request(app).put(`/api/simulated/enrollments/${e._id}`).set(authHeader(student)).send({ githubProjectLink: 'https://github.com/x/new' });

    expect(res.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).githubProjectLink).toBe(LINK);
  });

  it('logs the update in the history and answers 404 for an unknown enrollment', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(admin);
    const e = await makeEnrollment(student, project);

    const ok = await request(app).put(`/api/simulated/enrollments/${e._id}`).set(authHeader(student)).send({ githubProjectLink: 'https://github.com/x/new' });
    const unknown = await request(app).put(`/api/simulated/enrollments/${unknownId()}`).set(authHeader(student)).send({ githubProjectLink: 'https://github.com/x/new' });

    expect(ok.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved.githubProjectLink).toBe('https://github.com/x/new');
    expect(saved.changeHistory.at(-1)).toMatchObject({ status: 'pending', comments: "Lien GitHub mis à jour par l'étudiant" });
    expect(unknown.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// POST /api/simulated/force-enroll
// ─────────────────────────────────────────────
describe('POST /api/simulated/force-enroll', () => {
  const force = (admin, body) => request(app).post('/api/simulated/force-enroll').set(authHeader(admin)).send(body);

  it('enrolls a student found by email (case and spaces ignored), without a link, and logs who did it', async () => {
    const admin = await createAdmin();
    const student = await createUser({ email: 'alice@epitech.eu' });
    const project = await makeProject(admin, { title: 'Forcé', isActive: false }); // même inactif

    const res = await force(admin, { projectId: String(project._id), studentEmail: '  Alice@Epitech.EU ' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ phase: 1, status: 'pending', githubProjectLink: null, cycleNumber: 1 });
    expect(res.body.data.student).toMatchObject({ userId: String(student._id), email: 'alice@epitech.eu' });
    expect(res.body.data.changeHistory[0].comments).toContain(admin.name);
  });

  it('numbers the cycle after the student\'s previous first phases', async () => {
    const admin = await createAdmin();
    const student = await createUser({ email: 'alice@epitech.eu' });
    const old = await makeProject(admin, { title: 'Ancien' });
    const fresh = await makeProject(admin, { title: 'Nouveau' });
    await makeEnrollment(student, old, { status: 'completed' });

    const res = await force(admin, { projectId: String(fresh._id), studentEmail: 'alice@epitech.eu' });

    expect(res.body.data.cycleNumber).toBe(2);
  });

  it.each([
    ['no project', () => ({ studentEmail: 'alice@epitech.eu' })],
    ['no email', (p) => ({ projectId: String(p._id) })],
  ])('rejects %s → 400', async (_label, build) => {
    const admin = await createAdmin();
    await createUser({ email: 'alice@epitech.eu' });
    const project = await makeProject(admin);

    const res = await force(admin, build(project));

    expect(res.status).toBe(400);
  });

  it('answers 404 for an unknown email or an unknown project', async () => {
    const admin = await createAdmin();
    await createUser({ email: 'alice@epitech.eu' });
    const project = await makeProject(admin);

    const noUser = await force(admin, { projectId: String(project._id), studentEmail: 'inconnu@epitech.eu' });
    const noProject = await force(admin, { projectId: unknownId(), studentEmail: 'alice@epitech.eu' });

    expect(noUser.status).toBe(404);
    expect(noProject.status).toBe(404);
  });

  it.each(['pending', 'pending_changes', 'approved'])('refuses a student who already has a %s cycle → 400', async (status) => {
    const admin = await createAdmin();
    const student = await createUser({ email: 'alice@epitech.eu' });
    const current = await makeProject(admin, { title: 'En cours' });
    const other = await makeProject(admin, { title: 'Autre' });
    await makeEnrollment(student, current, { status });

    const res = await force(admin, { projectId: String(other._id), studentEmail: 'alice@epitech.eu' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('En cours');
    expect(await SimulatedEnrollment.countDocuments()).toBe(1);
  });

  it('refuses a project the student has already done (second phase approved or completed) → 400', async () => {
    const admin = await createAdmin();
    const student = await createUser({ email: 'alice@epitech.eu' });
    const project = await makeProject(admin);
    await makeEnrollment(student, project, { phase: 2, status: 'completed' });

    const res = await force(admin, { projectId: String(project._id), studentEmail: 'alice@epitech.eu' });

    expect(res.status).toBe(400);
  });

  it('a student cannot force an enrollment → 403', async () => {
    const student = await createUser();
    const project = await makeProject(await createAdmin());

    const res = await force(student, { projectId: String(project._id), studentEmail: student.email });

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// GET /api/simulated/enrollments, /export, /:id
// ─────────────────────────────────────────────
describe('admin reading of the enrollments', () => {
  it('lists the enrollments newest first, with pagination and a status filter', async () => {
    const admin = await createAdmin();
    const project = await makeProject(admin);
    for (let i = 1; i <= 3; i += 1) {
      const s = await createUser();
      await makeEnrollment(s, project, { submittedAt: new Date(`2026-0${i}-10`), status: i === 2 ? 'approved' : 'pending' });
    }

    const page1 = await request(app).get('/api/simulated/enrollments?limit=2&page=1').set(authHeader(admin));
    const page2 = await request(app).get('/api/simulated/enrollments?limit=2&page=2').set(authHeader(admin));
    const approved = await request(app).get('/api/simulated/enrollments?status=approved').set(authHeader(admin));

    expect(page1.body).toMatchObject({ count: 2, total: 3, page: 1, totalPages: 2 });
    expect(page1.body.data.map((e) => e.status)).toEqual(['pending', 'approved']);
    expect(page2.body.count).toBe(1);
    expect(approved.body.total).toBe(1);
  });

  describe('search and limits (an admin must be able to find any student)', () => {
    const seed = async () => {
      const admin = await createAdmin();
      const p1 = await makeProject(admin, { title: 'epiKodi' });
      const p2 = await makeProject(admin, { title: 'epiTrello' });
      const alice = await createUser({ name: 'Alice Martin', email: 'alice.martin@epitech.eu' });
      const bob = await createUser({ name: 'Bob (Dupont)', email: 'bob@epitech.eu' });
      const old = await makeEnrollment(alice, p1, { submittedAt: new Date('2026-01-01') });
      for (let i = 0; i < 25; i += 1) {
        const s = await createUser();
        await makeEnrollment(s, p2, { submittedAt: new Date(`2026-03-${String((i % 28) + 1).padStart(2, '0')}`) });
      }
      await makeEnrollment(bob, p2, { submittedAt: new Date('2026-02-01'), status: 'approved' });
      return { admin, old };
    };

    it('finds by name an enrollment that is far beyond the first page', async () => {
      const { admin, old } = await seed();

      const res = await request(app).get('/api/simulated/enrollments?search=alice').set(authHeader(admin));

      expect(res.body.total).toBe(1);
      expect(res.body.data[0]._id).toBe(String(old._id));
    });

    it.each([
      ['email', 'alice.martin@'],
      ['project title', 'epikodi'],
      ['name, case-insensitively', 'ALICE MARTIN'],
    ])('searches by %s', async (_label, search) => {
      const { admin } = await seed();

      const res = await request(app).get('/api/simulated/enrollments').query({ search }).set(authHeader(admin));

      expect(res.body.total).toBe(1);
    });

    it('treats the search as text, not as a regular expression', async () => {
      const { admin } = await seed();

      const literal = await request(app).get('/api/simulated/enrollments').query({ search: '(Dupont)' }).set(authHeader(admin));
      const wildcard = await request(app).get('/api/simulated/enrollments').query({ search: '.*' }).set(authHeader(admin));

      expect(literal.body.total).toBe(1);
      expect(wildcard.body.total).toBe(0);
    });

    it('combines search and status, and refuses a non-string search', async () => {
      const { admin } = await seed();

      const both = await request(app).get('/api/simulated/enrollments?search=bob&status=approved').set(authHeader(admin));
      const mismatch = await request(app).get('/api/simulated/enrollments?search=bob&status=pending').set(authHeader(admin));
      const object = await request(app).get('/api/simulated/enrollments?search[$ne]=x').set(authHeader(admin));

      expect(both.body.total).toBe(1);
      expect(mismatch.body.total).toBe(0);
      expect(object.status).toBe(400);
    });

    it('caps the page size at 200 and falls back on nonsense values', async () => {
      const { admin } = await seed();

      const big = await request(app).get('/api/simulated/enrollments?limit=100000').set(authHeader(admin));
      const junk = await request(app).get('/api/simulated/enrollments?limit=abc&page=-4').set(authHeader(admin));

      expect(big.body.count).toBe(27);
      expect(big.body.totalPages).toBe(1);
      expect(junk.status).toBe(200);
      expect(junk.body).toMatchObject({ page: 1, count: 20 });
    });

    it('reports the number of pending enrollments across all pages', async () => {
      const { admin } = await seed();

      const res = await request(app).get('/api/simulated/enrollments?status=approved').set(authHeader(admin));

      expect(res.body.pendingCount).toBe(26);
    });
  });

  it('gets one enrollment, answers 404 for an unknown or malformed id, and refuses a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(admin);
    const e = await makeEnrollment(student, project);

    const ok = await request(app).get(`/api/simulated/enrollments/${e._id}`).set(authHeader(admin));
    const unknown = await request(app).get(`/api/simulated/enrollments/${unknownId()}`).set(authHeader(admin));
    const malformed = await request(app).get('/api/simulated/enrollments/pas-un-id').set(authHeader(admin));
    const forbidden = await request(app).get(`/api/simulated/enrollments/${e._id}`).set(authHeader(student));

    expect(ok.body.data.githubProjectLink).toBe(LINK);
    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });

  it('refuses the list to a student → 403', async () => {
    const student = await createUser();

    const res = await request(app).get('/api/simulated/enrollments').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});

describe('GET /api/simulated/enrollments/export', () => {
  it('downloads the completed cycles as a CSV with a BOM, the double-cycle flag and the total credits', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ email: 'alice@epitech.eu' });
    const bob = await createUser({ email: 'bob@epitech.eu' });
    const a = await makeProject(admin, { title: 'Projet A' });
    const b = await makeProject(admin, { title: 'Projet B' });
    await makeEnrollment(alice, a, { status: 'completed', cycleNumber: 2, isDoubleCycle: true, totalCredits: 3.5 });
    await makeEnrollment(bob, b, { status: 'completed', cycleNumber: 1, totalCredits: 0 });
    await makeEnrollment(bob, a, { status: 'approved', totalCredits: 9 });

    const res = await request(app).get('/api/simulated/enrollments/export').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('simulated_completed_all_to_all.csv');
    expect(res.text.startsWith('﻿login;projet;cycles_effectues;double_cycle;total_credits\n')).toBe(true);
    const lines = res.text.split('\n').slice(1).sort();
    expect(lines).toEqual(['alice@epitech.eu;Projet A;2;Oui;3.5', 'bob@epitech.eu;Projet B;1;Non;0']);
  });

  it('filters by update date, the whole end day included, and answers 404 when nothing matches', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ email: 'alice@epitech.eu' });
    const project = await makeProject(admin);
    await makeEnrollment(alice, project, { status: 'completed', updatedAt: new Date(2026, 2, 10, 23, 30) });

    const inRange = await request(app).get('/api/simulated/enrollments/export?startDate=2026-03-10&endDate=2026-03-10').set(authHeader(admin));
    const outOfRange = await request(app).get('/api/simulated/enrollments/export?startDate=2030-01-01').set(authHeader(admin));

    expect(inRange.status).toBe(200);
    expect(inRange.headers['content-disposition']).toContain('simulated_completed_2026-03-10_to_2026-03-10.csv');
    expect(outOfRange.status).toBe(404);
  });

  it('refuses a student → 403', async () => {
    const student = await createUser();

    const res = await request(app).get('/api/simulated/enrollments/export').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PATCH /:id/review (compléments)
// ─────────────────────────────────────────────
describe('PATCH /api/simulated/enrollments/:id/review (history, email, guards)', () => {
  it('records the reviewer and a history entry, and queues a simulated email when the status changes', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const e = await makeEnrollment(student, await makeProject(admin));

    const res = await patch(admin, e._id, 'review', { status: 'approved', comments: 'GitHub Project validé' });

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved.reviewedBy).toMatchObject({ name: admin.name, comments: 'GitHub Project validé' });
    expect(saved.changeHistory.at(-1)).toMatchObject({ status: 'approved', comments: 'GitHub Project validé' });
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(1);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith('sendStatusEmail', expect.objectContaining({ status: 'approved', isSimulated: true }));
  });

  it('queues no email when the status does not change', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status: 'approved', lockedByAdmin: true });

    await patch(admin, e._id, 'review', { status: 'approved', comments: 'Précision' });

    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('refuses to review a completed cycle → 400, and answers 404 for an unknown enrollment', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status: 'completed' });

    const completed = await patch(admin, e._id, 'review', { status: 'rejected' });
    const unknown = await patch(admin, unknownId(), 'review', { status: 'rejected' });

    expect(completed.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).status).toBe('completed');
    expect(unknown.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PATCH /:id/defend (compléments)
// ─────────────────────────────────────────────
describe('PATCH /api/simulated/enrollments/:id/defend (credits and phases)', () => {
  const approved = async (overrides = {}) => {
    const admin = await createAdmin();
    const student = await createUser();
    const e = await makeEnrollment(student, await makeProject(admin), { status: 'approved', lockedByAdmin: true, ...overrides });
    return { admin, e };
  };

  it('a first-phase defense stores the credits, moves to phase 2 and asks the student to update the link', async () => {
    const { admin, e } = await approved();

    const res = await patch(admin, e._id, 'defend', { credits: 1, comments: 'Bon début' });

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved).toMatchObject({ phase: 2, status: 'pending_changes', lockedByAdmin: false, phase1Credits: 1, totalCredits: 1 });
    expect(saved.credits).toBeNull();
    expect(saved.defenseHistory).toHaveLength(1);
    expect(saved.defenseHistory[0]).toMatchObject({ defenseNumber: 1, phase: 1, credits: 1, comments: 'Bon début' });
    expect(saved.changeHistory.at(-1).comments).toMatch(/Défense 1 \(phase 1\) — 1 crédit\(s\)\. Bon début/);
  });

  it('a final defense stores the credits, adds them to the total and locks the cycle as approved', async () => {
    const { admin, e } = await approved({ phase: 2, phase1Credits: 1, totalCredits: 1 });

    const res = await patch(admin, e._id, 'defend', { credits: 1.5 });

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved).toMatchObject({ phase: 2, status: 'approved', lockedByAdmin: true, credits: 1.5, totalCredits: 2.5 });
    expect(saved.defenseHistory[0]).toMatchObject({ defenseNumber: 1, phase: 2, credits: 1.5 });
  });

  it('numbers the defenses globally and queues a simulated email each time', async () => {
    const { admin, e } = await approved();

    await patch(admin, e._id, 'defend', { credits: 0.5 });
    await patch(admin, e._id, 'review', { status: 'approved' });
    await patch(admin, e._id, 'defend', { credits: 1 });

    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved.defenseHistory.map((d) => [d.defenseNumber, d.phase])).toEqual([[1, 1], [2, 2]]);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith('sendStatusEmail', expect.objectContaining({ isSimulated: true, status: 'pending_changes' }));
    expect(backgroundJobs.addJob).toHaveBeenLastCalledWith('sendStatusEmail', expect.objectContaining({ isSimulated: true, status: 'approved' }));
  });

  it('requires credits', async () => {
    const { admin, e } = await approved();

    const missing = await patch(admin, e._id, 'defend', {});
    const empty = await patch(admin, e._id, 'defend', { credits: null });

    expect(missing.status).toBe(400);
    expect(empty.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).phase).toBe(1);
  });

  it.each([
    ['normal', false, 2],
    ['normal', false, 0.75],
    ['normal', false, 'beaucoup'],
    ['double', true, 4.5],
  ])('refuses invalid credits on a %s cycle (%p, %p) → 400', async (_kind, isDoubleCycle, credits) => {
    const { admin, e } = await approved({ isDoubleCycle });

    const res = await patch(admin, e._id, 'defend', { credits });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Valeur de crédits invalide/);
    expect((await SimulatedEnrollment.findById(e._id)).defenseHistory).toHaveLength(0);
  });

  it('accepts up to 4 credits on a double cycle, but only 1.5 on a normal one', async () => {
    const double = await approved({ isDoubleCycle: true });
    const normal = await approved();

    const ok = await patch(double.admin, double.e._id, 'defend', { credits: 4 });
    const tooMuch = await patch(normal.admin, normal.e._id, 'defend', { credits: 4 });

    expect(ok.status).toBe(200);
    expect(tooMuch.status).toBe(400);
  });

  it('accepts 0 credits', async () => {
    const { admin, e } = await approved();

    const res = await patch(admin, e._id, 'defend', { credits: 0 });

    expect(res.status).toBe(200);
    expect((await SimulatedEnrollment.findById(e._id)).phase1Credits).toBe(0);
  });

  it('refuses a defense that was already given for the current phase → 400', async () => {
    const first = await approved({ phase: 1, phase1Credits: 1 });
    const final = await approved({ phase: 2, credits: 1 });

    const again1 = await patch(first.admin, first.e._id, 'defend', { credits: 1 });
    const again2 = await patch(final.admin, final.e._id, 'defend', { credits: 1 });

    expect(again1.status).toBe(400);
    expect(again1.body.error).toMatch(/phase 1/);
    expect(again2.status).toBe(400);
    expect(again2.body.error).toMatch(/phase 2/);
  });

  it('answers 404 for an unknown enrollment and 403 for a student', async () => {
    const { admin, e } = await approved();
    const student = await createUser();

    const unknown = await patch(admin, unknownId(), 'defend', { credits: 1 });
    const forbidden = await patch(student, e._id, 'defend', { credits: 1 });

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PATCH /:id/toggle-double-cycle
// ─────────────────────────────────────────────
describe('PATCH /api/simulated/enrollments/:id/toggle-double-cycle', () => {
  it('flips the flag back and forth', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin));

    const on = await patch(admin, e._id, 'toggle-double-cycle');
    const off = await patch(admin, e._id, 'toggle-double-cycle');

    expect(on.body.data.isDoubleCycle).toBe(true);
    expect(off.body.data.isDoubleCycle).toBe(false);
  });

  it('drops the credits that are no longer valid for the new kind of cycle, keeps the valid ones', async () => {
    const admin = await createAdmin();
    const high = await makeEnrollment(await createUser(), await makeProject(admin), { isDoubleCycle: true, credits: 3, phase: 2, status: 'approved' });
    const low = await makeEnrollment(await createUser(), await makeProject(admin), { isDoubleCycle: true, credits: 1, phase: 2, status: 'approved' });

    await patch(admin, high._id, 'toggle-double-cycle');
    await patch(admin, low._id, 'toggle-double-cycle');

    expect((await SimulatedEnrollment.findById(high._id)).credits).toBeNull();
    expect((await SimulatedEnrollment.findById(low._id)).credits).toBe(1);
  });

  it('refuses a completed cycle → 400, answers 404 for an unknown one and 403 to a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const done = await makeEnrollment(student, await makeProject(admin), { status: 'completed' });

    const completed = await patch(admin, done._id, 'toggle-double-cycle');
    const unknown = await patch(admin, unknownId(), 'toggle-double-cycle');
    const forbidden = await patch(student, done._id, 'toggle-double-cycle');

    expect(completed.status).toBe(400);
    expect((await SimulatedEnrollment.findById(done._id)).isDoubleCycle).toBe(false);
    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PATCH /:id/update-credits
// ─────────────────────────────────────────────
describe('PATCH /api/simulated/enrollments/:id/update-credits', () => {
  it('sets the credits, recomputes the total and logs the change', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), {
      phase: 2, status: 'approved', phase1Credits: 1, credits: 0.5, totalCredits: 1.5,
    });

    const res = await patch(admin, e._id, 'update-credits', { credits: 1.5 });

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved).toMatchObject({ credits: 1.5, totalCredits: 2.5 });
    expect(saved.changeHistory.at(-1).comments).toBe("Crédits mis à jour manuellement à 1.5 par l'admin");
  });

  it.each([
    ['normal', false, 2],
    ['normal', false, -1],
    ['double', true, 4.5],
  ])('refuses invalid credits on a %s cycle (%p) → 400', async (_kind, isDoubleCycle, credits) => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { isDoubleCycle, status: 'approved' });

    const res = await patch(admin, e._id, 'update-credits', { credits });

    expect(res.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).credits).toBeNull();
  });

  it('requires credits', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status: 'approved' });

    const res = await patch(admin, e._id, 'update-credits', {});

    expect(res.status).toBe(400);
  });

  it('refuses a completed cycle → 400, answers 404 for an unknown one and 403 to a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const done = await makeEnrollment(student, await makeProject(admin), { status: 'completed', credits: 1, totalCredits: 1 });

    const completed = await patch(admin, done._id, 'update-credits', { credits: 0.5 });
    const unknown = await patch(admin, unknownId(), 'update-credits', { credits: 0.5 });
    const forbidden = await patch(student, done._id, 'update-credits', { credits: 0.5 });

    expect(completed.status).toBe(400);
    expect((await SimulatedEnrollment.findById(done._id)).credits).toBe(1);
    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PATCH /:id/complete
// ─────────────────────────────────────────────
describe('PATCH /api/simulated/enrollments/:id/complete', () => {
  it('completes an approved cycle that has credits, locks it and logs it', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { phase: 2, status: 'approved', credits: 1 });

    const res = await patch(admin, e._id, 'complete');

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved).toMatchObject({ status: 'completed', lockedByAdmin: true });
    expect(saved.changeHistory.at(-1).comments).toContain(admin.name);
  });

  it('can close a rejected cycle even without credits', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status: 'rejected' });

    const res = await patch(admin, e._id, 'complete');

    expect(res.status).toBe(200);
    expect((await SimulatedEnrollment.findById(e._id)).status).toBe('completed');
  });

  it('refuses an approved cycle that has no credits yet → 400', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status: 'approved' });

    const res = await patch(admin, e._id, 'complete');

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/crédits/);
    expect((await SimulatedEnrollment.findById(e._id)).status).toBe('approved');
  });

  it.each(['pending', 'pending_changes'])('refuses a %s cycle → 400', async (status) => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { status });

    const res = await patch(admin, e._id, 'complete');

    expect(res.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).status).toBe(status);
  });

  it('refuses a cycle that is already completed → 400, answers 404 for an unknown one and 403 to a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const done = await makeEnrollment(student, await makeProject(admin), { status: 'completed' });

    const again = await patch(admin, done._id, 'complete');
    const unknown = await patch(admin, unknownId(), 'complete');
    const forbidden = await patch(student, done._id, 'complete');

    expect(again.status).toBe(400);
    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// POST /:id/relaunch (compléments)
// ─────────────────────────────────────────────
describe('POST /api/simulated/enrollments/:id/relaunch (what is reset and what is kept)', () => {
  const relaunch = (admin, id) => request(app).post(`/api/simulated/enrollments/${id}/relaunch`).set(authHeader(admin));

  it('starts a new cycle: back to phase 1 pending, credits reset, history and total kept', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), {
      phase: 2,
      status: 'completed',
      cycleNumber: 2,
      phase1Credits: 1,
      credits: 1.5,
      totalCredits: 2.5,
      lockedByAdmin: true,
      defenseHistory: [{ defenseNumber: 1, cycleNumber: 2, phase: 1, credits: 1 }, { defenseNumber: 2, cycleNumber: 2, phase: 2, credits: 1.5 }],
    });

    const res = await relaunch(admin, e._id);

    expect(res.status).toBe(200);
    const saved = await SimulatedEnrollment.findById(e._id);
    expect(saved).toMatchObject({ phase: 1, status: 'pending', cycleNumber: 3, lockedByAdmin: false, totalCredits: 2.5, githubProjectLink: LINK });
    expect(saved.credits).toBeNull();
    expect(saved.phase1Credits).toBeNull();
    expect(saved.defenseHistory).toHaveLength(2);
    expect(saved.changeHistory.at(-1).comments).toBe("Cycle n°3 relancé par l'administrateur");
  });

  it('refuses a second-phase cycle that is neither approved nor completed → 400', async () => {
    const admin = await createAdmin();
    const e = await makeEnrollment(await createUser(), await makeProject(admin), { phase: 2, status: 'pending_changes' });

    const res = await relaunch(admin, e._id);

    expect(res.status).toBe(400);
    expect((await SimulatedEnrollment.findById(e._id)).phase).toBe(2);
  });

  it('answers 404 for an unknown enrollment and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const e = await makeEnrollment(student, await makeProject(admin), { phase: 2, status: 'approved' });

    const unknown = await relaunch(admin, unknownId());
    const forbidden = await relaunch(student, e._id);

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// DELETE /:id
// ─────────────────────────────────────────────
describe('DELETE /api/simulated/enrollments/:id', () => {
  it('deletes an enrollment, answers 404 for an unknown one and 403 to a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const e = await makeEnrollment(student, await makeProject(admin));

    const forbidden = await request(app).delete(`/api/simulated/enrollments/${e._id}`).set(authHeader(student));
    const ok = await request(app).delete(`/api/simulated/enrollments/${e._id}`).set(authHeader(admin));
    const gone = await request(app).delete(`/api/simulated/enrollments/${e._id}`).set(authHeader(admin));

    expect(forbidden.status).toBe(403);
    expect(ok.status).toBe(200);
    expect(gone.status).toBe(404);
    expect(await SimulatedEnrollment.countDocuments()).toBe(0);
  });
});
