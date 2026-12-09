jest.mock('../../utils/backgroundJobs');

const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../app');
const Workshop = require('../../models/Workshop');
const backgroundJobs = require('../../utils/backgroundJobs');
const { createAdmin, createUser, authHeader } = require('../helpers/auth');

const GITHUB = 'https://github.com/org/latex-workshop';
const SLIDES = 'https://slides.example.com/latex';

// Workshop prêt à l'emploi en base ; `owner` est celui qui l'a créé (intervenant principal)
const makeWorkshop = (owner, overrides = {}) =>
  Workshop.create({
    title: 'Découverte de LaTeX',
    details: 'Un atelier pour apprendre LaTeX',
    instructorCount: 1,
    links: { github: GITHUB, presentation: SLIDES },
    instructors: [{ email: owner.email, userId: owner._id, isMain: true }],
    submittedBy: { userId: owner._id, name: owner.name, email: owner.email },
    ...overrides,
  });

const validBody = (overrides = {}) => ({
  title: 'Introduction à Docker',
  details: 'Conteneurs, images et compose',
  instructorCount: 2,
  instructorEmails: [],
  links: { github: GITHUB, presentation: SLIDES },
  ...overrides,
});

const unknownId = () => new mongoose.Types.ObjectId().toString();

beforeEach(() => {
  backgroundJobs.addJob.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────
// POST /api/workshops : création (admin)
// ─────────────────────────────────────────────
describe('POST /api/workshops', () => {
  it('creates a pending workshop with the creator as main instructor', async () => {
    const admin = await createAdmin();
    const res = await request(app).post('/api/workshops').set(authHeader(admin)).send(validBody());

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      title: 'Introduction à Docker',
      status: 'pending',
      submittedBy: { name: admin.name, email: admin.email },
    });
    expect(res.body.data.instructors).toHaveLength(1);
    expect(res.body.data.instructors[0]).toMatchObject({ email: admin.email, isMain: true });
    expect(await Workshop.countDocuments()).toBe(1);
  });

  it('adds the other instructors, linking those who already have an account', async () => {
    const admin = await createAdmin();
    const known = await createUser({ email: 'known@epitech.eu' });
    const res = await request(app)
      .post('/api/workshops')
      .set(authHeader(admin))
      .send(validBody({ instructorEmails: ['known@epitech.eu', 'unknown@epitech.eu'] }));

    expect(res.status).toBe(201);
    const [main, a, b] = res.body.data.instructors;
    expect(main.isMain).toBe(true);
    expect(a).toMatchObject({ email: 'known@epitech.eu', userId: String(known._id), isMain: false });
    expect(b).toMatchObject({ email: 'unknown@epitech.eu', userId: null, isMain: false });
  });

  it.each([
    ['the presentation link', { github: GITHUB }],
    ['the GitHub link', { presentation: SLIDES }],
  ])('rejects a workshop without %s → 400', async (_label, links) => {
    const admin = await createAdmin();
    const res = await request(app)
      .post('/api/workshops')
      .set(authHeader(admin))
      .send(validBody({ links }));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/GitHub|présentation/);
    expect(await Workshop.countDocuments()).toBe(0);
  });

  it.each([
    ['http instead of https', 'http://github.com/org/repo'],
    ['another host', 'https://gitlab.com/org/repo'],
    ['a sub-path', 'https://github.com/org/repo/tree/main'],
  ])('rejects a GitHub link with %s → 400', async (_label, github) => {
    const admin = await createAdmin();
    const res = await request(app)
      .post('/api/workshops')
      .set(authHeader(admin))
      .send(validBody({ links: { github, presentation: SLIDES } }));

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/format/);
  });

  it('rejects a body missing a required model field → 400', async () => {
    const admin = await createAdmin();
    const body = validBody();
    delete body.details;
    const res = await request(app).post('/api/workshops').set(authHeader(admin)).send(body);

    expect(res.status).toBe(400);
    expect(await Workshop.countDocuments()).toBe(0);
  });

  it('rejects a title longer than 100 characters → 400', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .post('/api/workshops')
      .set(authHeader(admin))
      .send(validBody({ title: 'x'.repeat(101) }));

    expect(res.status).toBe(400);
    expect(await Workshop.countDocuments()).toBe(0);
  });

  it('a student cannot create a workshop → 403', async () => {
    const student = await createUser();
    const res = await request(app).post('/api/workshops').set(authHeader(student)).send(validBody());

    expect(res.status).toBe(403);
    expect(await Workshop.countDocuments()).toBe(0);
  });
});

// ─────────────────────────────────────────────
// GET /api/workshops : liste admin
// ─────────────────────────────────────────────
describe('GET /api/workshops', () => {
  it('lists newest first with the total and page info', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin, { title: 'C ancien', createdAt: new Date('2025-01-10') });
    await makeWorkshop(admin, { title: 'A récent', createdAt: new Date('2025-03-10') });
    await makeWorkshop(admin, { title: 'B milieu', createdAt: new Date('2025-02-10') });

    const res = await request(app).get('/api/workshops').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.data.map((w) => w.title)).toEqual(['A récent', 'B milieu', 'C ancien']);
    expect(res.body).toMatchObject({ count: 3, total: 3, page: 1, totalPages: 1 });
  });

  it('paginates', async () => {
    const admin = await createAdmin();
    for (let i = 1; i <= 3; i += 1) {
      await makeWorkshop(admin, { title: `W${i}`, createdAt: new Date(`2025-0${i}-10`) });
    }

    const res = await request(app).get('/api/workshops?limit=2&page=2').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.data.map((w) => w.title)).toEqual(['W1']); // le plus ancien est sur la 2e page
    expect(res.body).toMatchObject({ count: 1, total: 3, page: 2, totalPages: 2 });
  });

  it('filters by status', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin, { title: 'En attente' });
    await makeWorkshop(admin, { title: 'Validé', status: 'approved' });

    const res = await request(app).get('/api/workshops?status=approved').set(authHeader(admin));

    expect(res.body.data.map((w) => w.title)).toEqual(['Validé']);
    expect(res.body.total).toBe(1);
  });

  it('filters by school year (1 September to 31 August)', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin, { title: 'Année 2024-2025', createdAt: new Date(2024, 9, 15) });
    await makeWorkshop(admin, { title: 'Année 2025-2026', createdAt: new Date(2025, 9, 15) });

    const res = await request(app).get('/api/workshops?schoolYear=2024-2025').set(authHeader(admin));

    expect(res.body.data.map((w) => w.title)).toEqual(['Année 2024-2025']);
  });

  it('ignores a malformed school year', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin);

    const res = await request(app).get('/api/workshops?schoolYear=n-importe-quoi').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
  });

  it('a student cannot list all workshops → 403', async () => {
    const student = await createUser();
    const res = await request(app).get('/api/workshops').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// GET /api/workshops/me : mes workshops
// ─────────────────────────────────────────────
describe('GET /api/workshops/me', () => {
  it('returns the workshops I submitted, flagged as main instructor', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin, { title: 'Le mien' });
    const other = await createAdmin();
    await makeWorkshop(other, { title: 'Pas le mien' });

    const res = await request(app).get('/api/workshops/me').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0]).toMatchObject({ title: 'Le mien', isMain: true });
  });

  it('returns the workshops where I am an invited instructor, not flagged as main', async () => {
    const admin = await createAdmin();
    const student = await createUser({ email: 'invited@epitech.eu' });
    await makeWorkshop(admin, {
      title: 'Invité',
      instructors: [
        { email: admin.email, userId: admin._id, isMain: true },
        { email: 'invited@epitech.eu', userId: null, isMain: false },
      ],
    });

    const res = await request(app).get('/api/workshops/me').set(authHeader(student));

    expect(res.body.count).toBe(1);
    expect(res.body.data[0]).toMatchObject({ title: 'Invité', isMain: false });
  });

  it('returns nothing for someone not involved', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin);
    const stranger = await createUser();

    const res = await request(app).get('/api/workshops/me').set(authHeader(stranger));

    expect(res.body).toMatchObject({ count: 0, data: [] });
  });
});

// ─────────────────────────────────────────────
// GET /api/workshops/:id
// ─────────────────────────────────────────────
describe('GET /api/workshops/:id', () => {
  it('lets the owner, an invited instructor and any admin read it', async () => {
    const owner = await createAdmin();
    const invited = await createUser({ email: 'invited@epitech.eu' });
    const otherAdmin = await createAdmin();
    const workshop = await makeWorkshop(owner, {
      instructors: [
        { email: owner.email, userId: owner._id, isMain: true },
        { email: 'invited@epitech.eu', userId: null, isMain: false },
      ],
    });

    for (const user of [owner, invited, otherAdmin]) {
      const res = await request(app).get(`/api/workshops/${workshop._id}`).set(authHeader(user));
      expect(res.status).toBe(200);
      expect(res.body.data.title).toBe('Découverte de LaTeX');
    }
  });

  it('refuses someone not involved → 403', async () => {
    const owner = await createAdmin();
    const workshop = await makeWorkshop(owner);
    const stranger = await createUser();

    const res = await request(app).get(`/api/workshops/${workshop._id}`).set(authHeader(stranger));

    expect(res.status).toBe(403);
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const admin = await createAdmin();

    const unknown = await request(app).get(`/api/workshops/${unknownId()}`).set(authHeader(admin));
    const malformed = await request(app).get('/api/workshops/pas-un-id').set(authHeader(admin));

    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PATCH /api/workshops/:id/review
// ─────────────────────────────────────────────
describe('PATCH /api/workshops/:id/review', () => {
  it('records the decision, the reviewer and a history entry', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', comments: 'Parfait' });

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved.status).toBe('approved');
    expect(saved.reviewedBy).toMatchObject({ name: admin.name, comments: 'Parfait' });
    expect(saved.changeHistory).toHaveLength(1);
    expect(saved.changeHistory[0]).toMatchObject({ status: 'approved', comments: 'Parfait' });
  });

  it('queues a workshop email when the status changes', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', comments: 'Parfait' });

    // isWorkshop: true est indispensable : sans lui le service d'emails rend un gabarit "projet"
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(1);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith(
      'sendStatusEmail',
      expect.objectContaining({ status: 'approved', isWorkshop: true })
    );
  });

  it('queues no email when the status stays the same', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', comments: 'Commentaire ajouté' });

    expect(res.status).toBe(200);
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('rejects an unknown status → 400 and changes nothing', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'excellent' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Statut invalide');
    expect((await Workshop.findById(workshop._id)).status).toBe('pending');
  });

  it('answers 404 for an unknown workshop and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const workshop = await makeWorkshop(admin);

    const unknown = await request(app)
      .patch(`/api/workshops/${unknownId()}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved' });
    const forbidden = await request(app)
      .patch(`/api/workshops/${workshop._id}/review`)
      .set(authHeader(student))
      .send({ status: 'approved' });

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect((await Workshop.findById(workshop._id)).status).toBe('pending');
  });
});

// ─────────────────────────────────────────────
// PATCH /api/workshops/:id/request-changes
// ─────────────────────────────────────────────
describe('PATCH /api/workshops/:id/request-changes', () => {
  it('moves the workshop to pending_changes with the admin comment', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/request-changes`)
      .set(authHeader(admin))
      .send({ comments: 'Ajoutez la date' });

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved.status).toBe('pending_changes');
    expect(saved.reviewedBy.comments).toBe('Ajoutez la date');
  });

  it('falls back to a default comment', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin);

    await request(app).patch(`/api/workshops/${workshop._id}/request-changes`).set(authHeader(admin)).send({});

    expect((await Workshop.findById(workshop._id)).reviewedBy.comments).toBe('Des modifications sont requises.');
  });

  it('answers 404 for an unknown workshop and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const workshop = await makeWorkshop(admin);

    const unknown = await request(app).patch(`/api/workshops/${unknownId()}/request-changes`).set(authHeader(admin)).send({});
    const forbidden = await request(app).patch(`/api/workshops/${workshop._id}/request-changes`).set(authHeader(student)).send({});

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect((await Workshop.findById(workshop._id)).status).toBe('pending');
  });
});

// ─────────────────────────────────────────────
// PATCH /api/workshops/:id/complete
// ─────────────────────────────────────────────
describe('PATCH /api/workshops/:id/complete', () => {
  it('completes an approved workshop, with the comment in the history', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    const res = await request(app)
      .patch(`/api/workshops/${workshop._id}/complete`)
      .set(authHeader(admin))
      .send({ comments: 'Très bien animé' });

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved.status).toBe('completed');
    expect(saved.reviewedBy.comments).toBe('Très bien animé');
    expect(saved.changeHistory[0]).toMatchObject({ status: 'completed', comments: 'Très bien animé' });
  });

  it('uses a default history comment and keeps reviewedBy when no comment is given', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, {
      status: 'approved',
      reviewedBy: { userId: admin._id, name: admin.name, comments: 'Validé' },
    });

    await request(app).patch(`/api/workshops/${workshop._id}/complete`).set(authHeader(admin)).send({});

    const saved = await Workshop.findById(workshop._id);
    expect(saved.reviewedBy.comments).toBe('Validé');
    expect(saved.changeHistory[0].comments).toBe('Workshop marqué comme terminé');
  });

  it('queues a workshop email', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    await request(app).patch(`/api/workshops/${workshop._id}/complete`).set(authHeader(admin)).send({});

    expect(backgroundJobs.addJob).toHaveBeenCalledWith(
      'sendStatusEmail',
      expect.objectContaining({ status: 'completed', isWorkshop: true })
    );
  });

  it.each(['pending', 'pending_changes', 'rejected', 'completed'])(
    'refuses a workshop that is %s → 400',
    async (status) => {
      const admin = await createAdmin();
      const workshop = await makeWorkshop(admin, { status });

      const res = await request(app).patch(`/api/workshops/${workshop._id}/complete`).set(authHeader(admin)).send({});

      expect(res.status).toBe(400);
      expect((await Workshop.findById(workshop._id)).status).toBe(status);
      expect(backgroundJobs.addJob).not.toHaveBeenCalled();
    }
  );

  it('answers 404 for an unknown workshop and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const workshop = await makeWorkshop(admin, { status: 'approved' });

    const unknown = await request(app).patch(`/api/workshops/${unknownId()}/complete`).set(authHeader(admin)).send({});
    const forbidden = await request(app).patch(`/api/workshops/${workshop._id}/complete`).set(authHeader(student)).send({});

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect((await Workshop.findById(workshop._id)).status).toBe('approved');
  });
});

// ─────────────────────────────────────────────
// PUT /api/workshops/:id : modification par l'intervenant principal
// ─────────────────────────────────────────────
describe('PUT /api/workshops/:id', () => {
  it('updates a pending workshop and rebuilds the instructor list', async () => {
    const owner = await createAdmin();
    const known = await createUser({ email: 'known@epitech.eu' });
    const workshop = await makeWorkshop(owner);

    const res = await request(app)
      .put(`/api/workshops/${workshop._id}`)
      .set(authHeader(owner))
      .send(validBody({ title: 'Nouveau titre', instructorEmails: ['known@epitech.eu', 'new@epitech.eu'], instructorCount: 3 }));

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved).toMatchObject({ title: 'Nouveau titre', instructorCount: 3, status: 'pending' });
    expect(saved.instructors.map((i) => [i.email, i.isMain])).toEqual([
      [owner.email, true],
      ['known@epitech.eu', false],
      ['new@epitech.eu', false],
    ]);
    expect(String(saved.instructors[1].userId)).toBe(String(known._id));
    expect(saved.instructors[2].userId).toBeNull();
  });

  it('puts a workshop back to pending after the requested changes, with a note and a history entry', async () => {
    const owner = await createAdmin();
    const workshop = await makeWorkshop(owner, {
      status: 'pending_changes',
      reviewedBy: { userId: owner._id, name: owner.name, comments: 'Ajoutez la date' },
    });

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved.status).toBe('pending');
    expect(saved.reviewedBy.comments).toMatch(/^Ajoutez la date\n\n\[Modifications effectuées par l'intervenant le /);
    expect(saved.changeHistory).toHaveLength(1);
    expect(saved.changeHistory[0]).toMatchObject({ status: 'pending', comments: "Modifications effectuées par l'intervenant" });
  });

  it.each(['approved', 'rejected', 'completed'])('refuses to edit a %s workshop → 400', async (status) => {
    const owner = await createAdmin();
    const workshop = await makeWorkshop(owner, { status });

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(400);
    expect((await Workshop.findById(workshop._id)).title).toBe('Découverte de LaTeX');
  });

  it('refuses an admin who is not the main instructor → 403', async () => {
    const owner = await createAdmin();
    const otherAdmin = await createAdmin();
    const workshop = await makeWorkshop(owner);

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(otherAdmin)).send(validBody());

    expect(res.status).toBe(403);
    expect((await Workshop.findById(workshop._id)).title).toBe('Découverte de LaTeX');
  });

  it('refuses a student, even the main instructor of the workshop (route reserved to admins) → 403', async () => {
    const student = await createUser();
    const workshop = await makeWorkshop(student);

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(student)).send(validBody());

    expect(res.status).toBe(403);
  });

  it('requires both links and a well-formed GitHub link → 400', async () => {
    const owner = await createAdmin();
    const workshop = await makeWorkshop(owner);

    const missing = await request(app)
      .put(`/api/workshops/${workshop._id}`)
      .set(authHeader(owner))
      .send(validBody({ links: { github: GITHUB } }));
    const malformed = await request(app)
      .put(`/api/workshops/${workshop._id}`)
      .set(authHeader(owner))
      .send(validBody({ links: { github: 'https://example.com/x', presentation: SLIDES } }));

    expect(missing.status).toBe(400);
    expect(malformed.status).toBe(400);
  });

  it('answers 404 for an unknown workshop', async () => {
    const owner = await createAdmin();

    const res = await request(app).put(`/api/workshops/${unknownId()}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// POST /api/workshops/:id/leave
// ─────────────────────────────────────────────
describe('POST /api/workshops/:id/leave', () => {
  const withInvitedStudent = async () => {
    const owner = await createAdmin();
    const student = await createUser({ email: 'invited@epitech.eu', name: 'Invitée' });
    const workshop = await makeWorkshop(owner, {
      instructorCount: 2,
      instructorEmails: ['invited@epitech.eu'],
      instructors: [
        { email: owner.email, userId: owner._id, isMain: true },
        { email: 'invited@epitech.eu', userId: student._id, isMain: false },
      ],
    });
    return { owner, student, workshop };
  };

  it('removes an invited instructor from the workshop and logs it', async () => {
    const { student, workshop } = await withInvitedStudent();

    const res = await request(app).post(`/api/workshops/${workshop._id}/leave`).set(authHeader(student));

    expect(res.status).toBe(200);
    const saved = await Workshop.findById(workshop._id);
    expect(saved.instructors.map((i) => i.email)).not.toContain('invited@epitech.eu');
    expect(saved.instructorEmails).toEqual([]);
    expect(saved.instructorCount).toBe(1);
    expect(saved.changeHistory.at(-1).comments).toContain('invited@epitech.eu');
  });

  it('refuses the main instructor → 400', async () => {
    const { owner, workshop } = await withInvitedStudent();

    const res = await request(app).post(`/api/workshops/${workshop._id}/leave`).set(authHeader(owner));

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/principal/);
    expect((await Workshop.findById(workshop._id)).instructors).toHaveLength(2);
  });

  it('refuses someone who is not an instructor → 400', async () => {
    const { workshop } = await withInvitedStudent();
    const stranger = await createUser();

    const res = await request(app).post(`/api/workshops/${workshop._id}/leave`).set(authHeader(stranger));

    expect(res.status).toBe(400);
    expect((await Workshop.findById(workshop._id)).instructors).toHaveLength(2);
  });

  it('answers 404 for an unknown workshop', async () => {
    const student = await createUser();

    const res = await request(app).post(`/api/workshops/${unknownId()}/leave`).set(authHeader(student));

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// DELETE /api/workshops/:id
// ─────────────────────────────────────────────
describe('DELETE /api/workshops/:id', () => {
  it('lets an admin delete a workshop whatever its status', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'completed' });

    const res = await request(app).delete(`/api/workshops/${workshop._id}`).set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(await Workshop.findById(workshop._id)).toBeNull();
  });

  it('refuses a student (route reserved to admins) and keeps the workshop → 403', async () => {
    const student = await createUser();
    const workshop = await makeWorkshop(student);

    const res = await request(app).delete(`/api/workshops/${workshop._id}`).set(authHeader(student));

    expect(res.status).toBe(403);
    expect(await Workshop.findById(workshop._id)).not.toBeNull();
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const admin = await createAdmin();

    const unknown = await request(app).delete(`/api/workshops/${unknownId()}`).set(authHeader(admin));
    const malformed = await request(app).delete('/api/workshops/pas-un-id').set(authHeader(admin));

    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// GET /api/workshops/stats
// ─────────────────────────────────────────────
describe('GET /api/workshops/stats', () => {
  it('counts the workshops per status and in total', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin);
    await makeWorkshop(admin);
    await makeWorkshop(admin, { status: 'approved' });
    await makeWorkshop(admin, { status: 'completed' });

    const res = await request(app).get('/api/workshops/stats').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ pending: 2, pending_changes: 0, approved: 1, rejected: 0, completed: 1, total: 4 });
  });

  it('restricts the count to a school year', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin, { createdAt: new Date(2024, 9, 15) });
    await makeWorkshop(admin, { createdAt: new Date(2025, 9, 15) });

    const res = await request(app).get('/api/workshops/stats?schoolYear=2024-2025').set(authHeader(admin));

    expect(res.body.data.total).toBe(1);
  });

  it('ignores a malformed school year and counts everything', async () => {
    const admin = await createAdmin();
    await makeWorkshop(admin);

    const res = await request(app).get('/api/workshops/stats?schoolYear=invalid-year').set(authHeader(admin));

    expect(res.body.data.total).toBe(1);
  });

  it('a student cannot read the stats → 403', async () => {
    const student = await createUser();
    const res = await request(app).get('/api/workshops/stats').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});
