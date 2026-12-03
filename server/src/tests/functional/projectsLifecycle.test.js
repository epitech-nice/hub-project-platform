jest.mock('../../utils/backgroundJobs');
jest.mock('axios');

const mongoose = require('mongoose');
const axios = require('axios');
const request = require('supertest');
const app = require('../../app');
const Project = require('../../models/Project');
const backgroundJobs = require('../../utils/backgroundJobs');
const { createUser, createAdmin, authHeader } = require('../helpers/auth');

const GITHUB = 'https://github.com/user/personal-repo';
const PROJECT_GITHUB = 'https://github.com/user/project-repo';

// Projet en base ; `owner` est le créateur
const makeProject = (owner, overrides = {}) =>
  Project.create({
    name: 'Mon projet',
    description: 'Une description',
    objectives: 'Des objectifs',
    technologies: ['Node.js'],
    studentCount: 1,
    links: { github: GITHUB, projectGithub: PROJECT_GITHUB },
    members: [{ email: owner.email, userId: owner._id, isCreator: true }],
    submittedBy: { userId: owner._id, name: owner.name, email: owner.email },
    ...overrides,
  });

const validBody = (overrides = {}) => ({
  name: 'Projet modifié',
  description: 'Nouvelle description',
  objectives: 'Nouveaux objectifs',
  technologies: ['Node.js', 'React'],
  studentCount: 1,
  links: { github: GITHUB, projectGithub: PROJECT_GITHUB },
  ...overrides,
});

const unknownId = () => new mongoose.Types.ObjectId().toString();

beforeEach(() => {
  backgroundJobs.addJob.mockClear();
  axios.get.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────
// GET /api/projects/validate-github
// ─────────────────────────────────────────────
describe('GET /api/projects/validate-github', () => {
  const check = (student, url) =>
    request(app).get('/api/projects/validate-github').query({ url }).set(authHeader(student));

  it('answers 400 without a url or with a url that is not a GitHub repository', async () => {
    const student = await createUser();

    const missing = await request(app).get('/api/projects/validate-github').set(authHeader(student));
    const invalid = await check(student, 'https://gitlab.com/org/repo');

    expect(missing.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect(axios.get).not.toHaveBeenCalled();
  });

  it('confirms a public repository and caches the answer', async () => {
    const student = await createUser();
    axios.get.mockResolvedValue({ status: 200 });
    const url = 'https://github.com/org/public-repo';

    const first = await check(student, url);
    const second = await check(student, url);

    expect(first.body).toEqual({ success: true, valid: true });
    expect(second.body).toEqual({ success: true, valid: true });
    expect(axios.get).toHaveBeenCalledTimes(1);
    expect(axios.get.mock.calls[0][0]).toBe('https://api.github.com/repos/org/public-repo');
  });

  it('reports a missing or private repository as invalid, also cached', async () => {
    const student = await createUser();
    axios.get.mockResolvedValue({ status: 404 });
    const url = 'https://github.com/org/private-repo';

    const first = await check(student, url);
    await check(student, url);

    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ success: true, valid: false });
    expect(first.body.message).toMatch(/existe pas ou est privé/);
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  it.each([403, 429])('answers 503 when GitHub rate-limits us (%i) and does not cache it', async (status) => {
    const student = await createUser();
    axios.get.mockResolvedValue({ status });
    const url = `https://github.com/org/limited-${status}`;

    const first = await check(student, url);
    await check(student, url);

    expect(first.status).toBe(503);
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it('answers 502 on any other GitHub error', async () => {
    const student = await createUser();
    axios.get.mockResolvedValue({ status: 500 });

    const res = await check(student, 'https://github.com/org/broken');

    expect(res.status).toBe(502);
  });

  it('sends the GitHub token when one is configured', async () => {
    const student = await createUser();
    axios.get.mockResolvedValue({ status: 200 });
    process.env.GITHUB_TOKEN = 'ghp_test_token';

    try {
      await check(student, 'https://github.com/org/with-token');
    } finally {
      delete process.env.GITHUB_TOKEN;
    }

    expect(axios.get.mock.calls[0][1].headers.Authorization).toBe('Bearer ghp_test_token');
  });
});

// ─────────────────────────────────────────────
// POST /api/projects : cas non couverts par projects.test.js
// ─────────────────────────────────────────────
describe('POST /api/projects (limits and members)', () => {
  it('refuses a sixth pending project → 429', async () => {
    const student = await createUser();
    for (let i = 0; i < 5; i += 1) await makeProject(student, { name: `P${i}` });

    const res = await request(app).post('/api/projects').set(authHeader(student)).send(validBody());

    expect(res.status).toBe(429);
    expect(await Project.countDocuments()).toBe(5);
  });

  it('counts pending_changes projects in the limit but not the processed ones', async () => {
    const student = await createUser();
    for (let i = 0; i < 4; i += 1) await makeProject(student, { name: `Traité${i}`, status: 'approved' });
    await makeProject(student, { status: 'pending_changes' });
    await makeProject(student, { status: 'rejected' });

    const res = await request(app).post('/api/projects').set(authHeader(student)).send(validBody());

    expect(res.status).toBe(201);
  });

  it('links the other members to their account when they have one', async () => {
    const creator = await createUser();
    const known = await createUser({ email: 'known@epitech.eu' });

    const res = await request(app)
      .post('/api/projects')
      .set(authHeader(creator))
      .send(validBody({ studentCount: 3, studentEmails: ['known@epitech.eu', 'unknown@epitech.eu'] }));

    expect(res.status).toBe(201);
    const [main, a, b] = res.body.data.members;
    expect(main).toMatchObject({ email: creator.email, isCreator: true });
    expect(a).toMatchObject({ email: 'known@epitech.eu', userId: String(known._id), isCreator: false });
    expect(b).toMatchObject({ email: 'unknown@epitech.eu', userId: null, isCreator: false });
  });

  it.each([
    ['a non-Epitech email', { studentEmails: ['someone@gmail.com'] }],
    ['an invalid email', { studentEmails: ['pas-un-email'] }],
    ['more than 9 extra members', { studentEmails: Array.from({ length: 10 }, (_, i) => `s${i}@epitech.eu`) }],
    ['more than 20 technologies', { technologies: Array.from({ length: 21 }, (_, i) => `T${i}`) }],
    ['a name over 100 characters', { name: 'x'.repeat(101) }],
    ['a student count of 0', { studentCount: 0 }],
    ['a missing project repository link', { links: { github: GITHUB } }],
  ])('rejects %s → 400', async (_label, overrides) => {
    const student = await createUser();

    const res = await request(app).post('/api/projects').set(authHeader(student)).send(validBody(overrides));

    expect(res.status).toBe(400);
    expect(await Project.countDocuments()).toBe(0);
  });
});

// ─────────────────────────────────────────────
// GET /api/projects : liste admin, recherche et filtres
// ─────────────────────────────────────────────
describe('GET /api/projects (search, school year, pagination)', () => {
  it('searches in the project name, the submitter and the members, ignoring the case', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ name: 'Alice Martin', email: 'alice@epitech.eu' });
    const bob = await createUser({ name: 'Bob Durand', email: 'bob@epitech.eu' });
    await makeProject(alice, { name: 'Générateur de rapports' });
    await makeProject(bob, {
      name: 'Autre chose',
      members: [
        { email: bob.email, userId: bob._id, isCreator: true },
        { email: 'zoe.coequipiere@epitech.eu', userId: null, isCreator: false },
      ],
    });

    const byName = await request(app).get('/api/projects?search=RAPPORTS').set(authHeader(admin));
    const bySubmitter = await request(app).get('/api/projects?search=alice martin').set(authHeader(admin));
    const byMember = await request(app).get('/api/projects?search=zoe.coequipiere').set(authHeader(admin));

    expect(byName.body.data.map((p) => p.name)).toEqual(['Générateur de rapports']);
    expect(bySubmitter.body.data.map((p) => p.name)).toEqual(['Générateur de rapports']);
    expect(byMember.body.data.map((p) => p.name)).toEqual(['Autre chose']);
  });

  it('treats the search as plain text, not as a regular expression', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await makeProject(student, { name: 'axb' });
    await makeProject(student, { name: 'a.b' });

    const res = await request(app).get('/api/projects?search=a.b').set(authHeader(admin));

    expect(res.body.data.map((p) => p.name)).toEqual(['a.b']);
  });

  it('returns every match without pagination when searching', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    for (let i = 0; i < 3; i += 1) await makeProject(student, { name: `Projet ${i}` });

    const res = await request(app).get('/api/projects?search=Projet&limit=1').set(authHeader(admin));

    expect(res.body).toMatchObject({ count: 3, total: 3, page: 1, totalPages: 1 });
  });

  it('paginates the plain list, newest first', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    for (let i = 1; i <= 3; i += 1) await makeProject(student, { name: `P${i}`, createdAt: new Date(`2025-0${i}-10`) });

    const page1 = await request(app).get('/api/projects?limit=2&page=1').set(authHeader(admin));
    const page2 = await request(app).get('/api/projects?limit=2&page=2').set(authHeader(admin));

    expect(page1.body.data.map((p) => p.name)).toEqual(['P3', 'P2']);
    expect(page2.body.data.map((p) => p.name)).toEqual(['P1']);
    expect(page2.body).toMatchObject({ total: 3, page: 2, totalPages: 2 });
  });

  it('filters by school year (1 September to 31 August)', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await makeProject(student, { name: 'Année 2024-2025', createdAt: new Date(2024, 9, 15) });
    await makeProject(student, { name: 'Année 2025-2026', createdAt: new Date(2025, 9, 15) });

    const res = await request(app).get('/api/projects?schoolYear=2025-2026').set(authHeader(admin));

    expect(res.body.data.map((p) => p.name)).toEqual(['Année 2025-2026']);
  });
});

// ─────────────────────────────────────────────
// PATCH /api/projects/:id/additional-info
// ─────────────────────────────────────────────
describe('PATCH /api/projects/:id/additional-info', () => {
  const body = { personalGithub: 'https://github.com/me', projectGithub: 'https://github.com/me/repo', documents: ['https://docs.example.com/a'] };

  it('lets the owner of an approved project add the links and documents', async () => {
    const owner = await createUser();
    const project = await makeProject(owner, { status: 'approved' });

    const res = await request(app).patch(`/api/projects/${project._id}/additional-info`).set(authHeader(owner)).send(body);

    expect(res.status).toBe(200);
    expect((await Project.findById(project._id)).additionalInfo).toMatchObject(body);
  });

  it.each([
    ['a personal link that is not https', { personalGithub: 'http://github.com/me' }],
    ['a project link that is not https', { projectGithub: 'ftp://github.com/me/repo' }],
    ['documents that are not an array', { documents: 'https://docs.example.com/a' }],
    ['a document that is not https', { documents: ['https://docs.example.com/a', 'javascript:alert(1)'] }],
  ])('rejects %s → 400', async (_label, payload) => {
    const owner = await createUser();
    const project = await makeProject(owner, { status: 'approved' });

    const res = await request(app).patch(`/api/projects/${project._id}/additional-info`).set(authHeader(owner)).send(payload);

    expect(res.status).toBe(400);
    const { additionalInfo } = await Project.findById(project._id);
    expect(additionalInfo.personalGithub).toBeUndefined();
    expect(additionalInfo.projectGithub).toBeUndefined();
    expect(additionalInfo.documents).toHaveLength(0);
  });

  it('refuses someone who is not the owner → 403, and a project that is not approved → 400', async () => {
    const owner = await createUser();
    const other = await createUser();
    const approved = await makeProject(owner, { status: 'approved' });
    const pending = await makeProject(owner);

    const notOwner = await request(app).patch(`/api/projects/${approved._id}/additional-info`).set(authHeader(other)).send(body);
    const notApproved = await request(app).patch(`/api/projects/${pending._id}/additional-info`).set(authHeader(owner)).send(body);

    expect(notOwner.status).toBe(403);
    expect(notApproved.status).toBe(400);
  });

  it('answers 404 for an unknown project', async () => {
    const owner = await createUser();

    const res = await request(app).patch(`/api/projects/${unknownId()}/additional-info`).set(authHeader(owner)).send(body);

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PATCH /api/projects/:id/complete (compléments à projectComplete.test.js)
// ─────────────────────────────────────────────
describe('PATCH /api/projects/:id/complete (history, email, guards)', () => {
  const defense = { defenseDate: '2026-06-12T10:00:00.000Z' };

  it('records the comment as reviewer note and history, and queues the email', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser(), { status: 'approved' });

    const res = await request(app)
      .patch(`/api/projects/${project._id}/complete`)
      .set(authHeader(admin))
      .send({ ...defense, comments: 'Belle soutenance' });

    expect(res.status).toBe(200);
    const saved = await Project.findById(project._id);
    expect(saved.reviewedBy).toMatchObject({ name: admin.name, comments: 'Belle soutenance' });
    expect(saved.changeHistory.at(-1)).toMatchObject({ status: 'completed', comments: 'Belle soutenance' });
    expect(backgroundJobs.addJob).toHaveBeenCalledWith('sendStatusEmail', expect.objectContaining({ status: 'completed' }));
  });

  it('uses a default history comment and keeps the previous reviewer note without a comment', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser(), {
      status: 'approved',
      reviewedBy: { userId: admin._id, name: admin.name, comments: 'Validé' },
    });

    await request(app).patch(`/api/projects/${project._id}/complete`).set(authHeader(admin)).send(defense);

    const saved = await Project.findById(project._id);
    expect(saved.reviewedBy.comments).toBe('Validé');
    expect(saved.changeHistory.at(-1).comments).toBe('Projet marqué comme terminé');
  });

  it.each(['pending', 'pending_changes', 'rejected', 'completed'])('refuses a project that is %s → 400', async (status) => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser(), { status });

    const res = await request(app).patch(`/api/projects/${project._id}/complete`).set(authHeader(admin)).send(defense);

    expect(res.status).toBe(400);
    expect((await Project.findById(project._id)).status).toBe(status);
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown project and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(student, { status: 'approved' });

    const unknown = await request(app).patch(`/api/projects/${unknownId()}/complete`).set(authHeader(admin)).send(defense);
    const forbidden = await request(app).patch(`/api/projects/${project._id}/complete`).set(authHeader(student)).send(defense);

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// PATCH /api/projects/:id/review (compléments)
// ─────────────────────────────────────────────
describe('PATCH /api/projects/:id/review (credits, history, email)', () => {
  it('requires credits to approve', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser());

    const missing = await request(app).patch(`/api/projects/${project._id}/review`).set(authHeader(admin)).send({ status: 'approved' });
    const nullCredits = await request(app).patch(`/api/projects/${project._id}/review`).set(authHeader(admin)).send({ status: 'approved', credits: null });

    expect(missing.status).toBe(400);
    expect(nullCredits.status).toBe(400);
    expect((await Project.findById(project._id)).status).toBe('pending');
  });

  it('accepts zero credits and stores the credits, reviewer and history entry', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser());

    const res = await request(app)
      .patch(`/api/projects/${project._id}/review`)
      .set(authHeader(admin))
      .send({ status: 'approved', credits: 0, comments: 'Hors cursus' });

    expect(res.status).toBe(200);
    const saved = await Project.findById(project._id);
    expect(saved).toMatchObject({ status: 'approved', credits: 0 });
    expect(saved.reviewedBy).toMatchObject({ name: admin.name, comments: 'Hors cursus' });
    expect(saved.changeHistory).toHaveLength(1);
  });

  it('queues an email when the status changes, none when it stays the same', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser());

    await request(app).patch(`/api/projects/${project._id}/review`).set(authHeader(admin)).send({ status: 'rejected', comments: 'Hors sujet' });
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(1);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith('sendStatusEmail', expect.objectContaining({ status: 'rejected' }));

    backgroundJobs.addJob.mockClear();
    await request(app).patch(`/api/projects/${project._id}/review`).set(authHeader(admin)).send({ status: 'rejected', comments: 'Précision' });
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown project', async () => {
    const admin = await createAdmin();

    const res = await request(app).patch(`/api/projects/${unknownId()}/review`).set(authHeader(admin)).send({ status: 'rejected' });

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PUT /api/projects/:id : modification par le créateur
// ─────────────────────────────────────────────
describe('PUT /api/projects/:id', () => {
  it('updates a pending project and rebuilds the member list', async () => {
    const owner = await createUser();
    const known = await createUser({ email: 'known@epitech.eu' });
    const project = await makeProject(owner);

    const res = await request(app)
      .put(`/api/projects/${project._id}`)
      .set(authHeader(owner))
      .send(validBody({ studentCount: 3, studentEmails: ['known@epitech.eu', 'new@epitech.eu'] }));

    expect(res.status).toBe(200);
    const saved = await Project.findById(project._id);
    expect(saved).toMatchObject({ name: 'Projet modifié', studentCount: 3, status: 'pending' });
    expect(saved.members.map((m) => [m.email, m.isCreator])).toEqual([
      [owner.email, true],
      ['known@epitech.eu', false],
      ['new@epitech.eu', false],
    ]);
    expect(String(saved.members[1].userId)).toBe(String(known._id));
    expect(saved.members[2].userId).toBeNull();
  });

  it('clears the extra emails when none are sent', async () => {
    const owner = await createUser();
    const project = await makeProject(owner, { studentEmails: ['old@epitech.eu'] });

    await request(app).put(`/api/projects/${project._id}`).set(authHeader(owner)).send(validBody());

    const saved = await Project.findById(project._id);
    expect(saved.studentEmails).toEqual([]);
    expect(saved.members).toHaveLength(1);
  });

  it('puts a project back to pending after the requested changes, with a note and a history entry', async () => {
    const owner = await createUser();
    const admin = await createAdmin();
    const project = await makeProject(owner, {
      status: 'pending_changes',
      reviewedBy: { userId: admin._id, name: admin.name, comments: 'Précisez les objectifs' },
    });

    const res = await request(app).put(`/api/projects/${project._id}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(200);
    const saved = await Project.findById(project._id);
    expect(saved.status).toBe('pending');
    expect(saved.reviewedBy.comments).toMatch(/^Précisez les objectifs\n\n\[Modifications effectuées par l'étudiant le /);
    expect(saved.changeHistory).toHaveLength(1);
    expect(saved.changeHistory[0]).toMatchObject({ status: 'pending', comments: "Modifications effectuées par l'étudiant" });
  });

  it.each(['approved', 'rejected', 'completed'])('refuses to edit a %s project → 400', async (status) => {
    const owner = await createUser();
    const project = await makeProject(owner, { status });

    const res = await request(app).put(`/api/projects/${project._id}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(400);
    expect((await Project.findById(project._id)).name).toBe('Mon projet');
  });

  it('refuses someone who is not the creator, even an admin → 403', async () => {
    const owner = await createUser();
    const project = await makeProject(owner);

    const other = await request(app).put(`/api/projects/${project._id}`).set(authHeader(await createUser())).send(validBody());
    const admin = await request(app).put(`/api/projects/${project._id}`).set(authHeader(await createAdmin())).send(validBody());

    expect(other.status).toBe(403);
    expect(admin.status).toBe(403);
    expect((await Project.findById(project._id)).name).toBe('Mon projet');
  });

  it('applies the creation validation rules → 400', async () => {
    const owner = await createUser();
    const project = await makeProject(owner);

    const res = await request(app)
      .put(`/api/projects/${project._id}`)
      .set(authHeader(owner))
      .send(validBody({ links: { github: 'https://example.com/x', projectGithub: PROJECT_GITHUB } }));

    expect(res.status).toBe(400);
  });

  it('answers 404 for an unknown project', async () => {
    const owner = await createUser();

    const res = await request(app).put(`/api/projects/${unknownId()}`).set(authHeader(owner)).send(validBody());

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// PATCH /api/projects/:id/request-changes
// ─────────────────────────────────────────────
describe('PATCH /api/projects/:id/request-changes', () => {
  it('moves the project to pending_changes with the admin comment, or a default one', async () => {
    const admin = await createAdmin();
    const withComment = await makeProject(await createUser());
    const withoutComment = await makeProject(await createUser());

    await request(app).patch(`/api/projects/${withComment._id}/request-changes`).set(authHeader(admin)).send({ comments: 'Ajoutez un schéma' });
    await request(app).patch(`/api/projects/${withoutComment._id}/request-changes`).set(authHeader(admin)).send({});

    const a = await Project.findById(withComment._id);
    const b = await Project.findById(withoutComment._id);
    expect(a.status).toBe('pending_changes');
    expect(a.reviewedBy.comments).toBe('Ajoutez un schéma');
    expect(b.reviewedBy.comments).toBe('Des modifications sont requises.');
  });

  it('answers 404 for an unknown project and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(student);

    const unknown = await request(app).patch(`/api/projects/${unknownId()}/request-changes`).set(authHeader(admin)).send({});
    const forbidden = await request(app).patch(`/api/projects/${project._id}/request-changes`).set(authHeader(student)).send({});

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect((await Project.findById(project._id)).status).toBe('pending');
  });
});

// ─────────────────────────────────────────────
// POST /api/projects/:id/leave
// ─────────────────────────────────────────────
describe('POST /api/projects/:id/leave', () => {
  const withTeammate = async () => {
    const owner = await createUser();
    const mate = await createUser({ email: 'mate@epitech.eu', name: 'Camille' });
    const project = await makeProject(owner, {
      studentCount: 2,
      studentEmails: ['mate@epitech.eu'],
      members: [
        { email: owner.email, userId: owner._id, isCreator: true },
        { email: 'mate@epitech.eu', userId: mate._id, isCreator: false },
      ],
    });
    return { owner, mate, project };
  };

  it('removes a member from the project, updates the count and logs it', async () => {
    const { mate, project } = await withTeammate();

    const res = await request(app).post(`/api/projects/${project._id}/leave`).set(authHeader(mate));

    expect(res.status).toBe(200);
    const saved = await Project.findById(project._id);
    expect(saved.members.map((m) => m.email)).not.toContain('mate@epitech.eu');
    expect(saved.studentEmails).toEqual([]);
    expect(saved.studentCount).toBe(1);
    expect(saved.changeHistory.at(-1).comments).toContain('mate@epitech.eu');
  });

  it('refuses the creator → 400, and someone who is not a member → 400', async () => {
    const { owner, project } = await withTeammate();
    const stranger = await createUser();

    const creator = await request(app).post(`/api/projects/${project._id}/leave`).set(authHeader(owner));
    const outsider = await request(app).post(`/api/projects/${project._id}/leave`).set(authHeader(stranger));

    expect(creator.status).toBe(400);
    expect(outsider.status).toBe(400);
    expect((await Project.findById(project._id)).members).toHaveLength(2);
  });

  it('answers 404 for an unknown project', async () => {
    const student = await createUser();

    const res = await request(app).post(`/api/projects/${unknownId()}/leave`).set(authHeader(student));

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// DELETE /api/projects/:id
// ─────────────────────────────────────────────
describe('DELETE /api/projects/:id', () => {
  it.each(['pending', 'pending_changes'])('lets the creator delete a %s project', async (status) => {
    const owner = await createUser();
    const project = await makeProject(owner, { status });

    const res = await request(app).delete(`/api/projects/${project._id}`).set(authHeader(owner));

    expect(res.status).toBe(200);
    expect(await Project.findById(project._id)).toBeNull();
  });

  it.each(['approved', 'rejected', 'completed'])('does not let the creator delete a %s project → 400', async (status) => {
    const owner = await createUser();
    const project = await makeProject(owner, { status });

    const res = await request(app).delete(`/api/projects/${project._id}`).set(authHeader(owner));

    expect(res.status).toBe(400);
    expect(await Project.findById(project._id)).not.toBeNull();
  });

  it('lets an admin delete any project', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser(), { status: 'completed' });

    const res = await request(app).delete(`/api/projects/${project._id}`).set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(await Project.findById(project._id)).toBeNull();
  });

  it('refuses another student → 403 and answers 404 for an unknown or malformed id', async () => {
    const project = await makeProject(await createUser());
    const stranger = await createUser();

    const forbidden = await request(app).delete(`/api/projects/${project._id}`).set(authHeader(stranger));
    const unknown = await request(app).delete(`/api/projects/${unknownId()}`).set(authHeader(stranger));
    const malformed = await request(app).delete('/api/projects/pas-un-id').set(authHeader(stranger));

    expect(forbidden.status).toBe(403);
    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(await Project.findById(project._id)).not.toBeNull();
  });
});

// ─────────────────────────────────────────────
// GET /api/projects/stats (compléments)
// ─────────────────────────────────────────────
describe('GET /api/projects/stats (counts)', () => {
  it('counts the projects per status and restricts to a school year', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await makeProject(student, { createdAt: new Date(2025, 9, 1) });
    await makeProject(student, { createdAt: new Date(2025, 9, 2) });
    await makeProject(student, { status: 'approved', createdAt: new Date(2025, 9, 3) });
    await makeProject(student, { status: 'completed', createdAt: new Date(2024, 9, 3) });

    const all = await request(app).get('/api/projects/stats').set(authHeader(admin));
    const year = await request(app).get('/api/projects/stats?schoolYear=2025-2026').set(authHeader(admin));

    expect(all.body.data).toEqual({ pending: 2, pending_changes: 0, approved: 1, rejected: 0, completed: 1, total: 4 });
    expect(year.body.data).toEqual({ pending: 2, pending_changes: 0, approved: 1, rejected: 0, completed: 0, total: 3 });
  });
});

// ─────────────────────────────────────────────
// GET /api/projects/export/completed-csv
// ─────────────────────────────────────────────
describe('GET /api/projects/export/completed-csv', () => {
  const completed = (student, overrides = {}) =>
    makeProject(student, { status: 'completed', credits: 2, updatedAt: new Date('2026-03-10T12:00:00Z'), ...overrides });

  it('downloads the completed projects as a CSV with a BOM and a named file', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ email: 'alice@epitech.eu' });
    await completed(alice);
    await makeProject(alice, { status: 'approved' });

    const res = await request(app).get('/api/projects/export/completed-csv').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toContain('completed_projects_all_to_all.csv');
    expect(res.text).toBe('﻿login;grade;credits;number project\nalice@epitech.eu;Acquis;2;1');
  });

  it('filters by update date, the whole end day included', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ email: 'alice@epitech.eu' });
    const bob = await createUser({ email: 'bob@epitech.eu' });
    await completed(alice, { updatedAt: new Date(2026, 2, 10, 23, 30) });
    await completed(bob, { updatedAt: new Date(2026, 4, 1, 9, 0) });

    const res = await request(app)
      .get('/api/projects/export/completed-csv?startDate=2026-03-10&endDate=2026-03-10')
      .set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.text).toContain('alice@epitech.eu');
    expect(res.text).not.toContain('bob@epitech.eu');
    expect(res.headers['content-disposition']).toContain('completed_projects_2026-03-10_to_2026-03-10.csv');
  });

  it('answers 404 when no completed project matches the period', async () => {
    const admin = await createAdmin();
    await completed(await createUser());

    const res = await request(app)
      .get('/api/projects/export/completed-csv?startDate=2030-01-01')
      .set(authHeader(admin));

    expect(res.status).toBe(404);
  });

  it('refuses a student → 403', async () => {
    const student = await createUser();

    const res = await request(app).get('/api/projects/export/completed-csv').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// Relances : notify-pending-changes et resend-notification
// ─────────────────────────────────────────────
describe('reminders for projects awaiting changes', () => {
  it('POST /notify-pending-changes queues one email per pending_changes project', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await makeProject(student, { status: 'pending_changes' });
    await makeProject(student, { status: 'pending_changes' });
    await makeProject(student, { status: 'pending' });
    await makeProject(student, { status: 'approved' });

    const res = await request(app).post('/api/projects/notify-pending-changes').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(2);
    expect(backgroundJobs.addJob).toHaveBeenCalledWith('sendStatusEmail', expect.objectContaining({ status: 'pending_changes' }));
  });

  it('POST /notify-pending-changes sends nothing when there is nobody to remind', async () => {
    const admin = await createAdmin();
    await makeProject(await createUser());

    const res = await request(app).post('/api/projects/notify-pending-changes').set(authHeader(admin));

    expect(res.body.total).toBe(0);
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });

  it('POST /:id/resend-notification queues one email for a project awaiting changes', async () => {
    const admin = await createAdmin();
    const project = await makeProject(await createUser(), { status: 'pending_changes' });

    const res = await request(app).post(`/api/projects/${project._id}/resend-notification`).set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(backgroundJobs.addJob).toHaveBeenCalledTimes(1);
  });

  it('POST /:id/resend-notification refuses another status → 400, an unknown project → 404, a student → 403', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const project = await makeProject(student, { status: 'approved' });

    const wrongStatus = await request(app).post(`/api/projects/${project._id}/resend-notification`).set(authHeader(admin));
    const unknown = await request(app).post(`/api/projects/${unknownId()}/resend-notification`).set(authHeader(admin));
    const forbidden = await request(app).post(`/api/projects/${project._id}/resend-notification`).set(authHeader(student));

    expect(wrongStatus.status).toBe(400);
    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect(backgroundJobs.addJob).not.toHaveBeenCalled();
  });
});
