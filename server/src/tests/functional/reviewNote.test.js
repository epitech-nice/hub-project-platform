jest.mock('../../utils/backgroundJobs');

const request = require('supertest');
const app = require('../../app');
const Project = require('../../models/Project');
const Workshop = require('../../models/Workshop');
const { createUser, createAdmin, authHeader } = require('../helpers/auth');

const GITHUB = 'https://github.com/alice/repo';

const makeProject = (owner, overrides = {}) =>
  Project.create({
    name: 'Mon projet',
    description: 'Une description',
    objectives: 'Des objectifs',
    technologies: ['Node.js'],
    studentCount: 1,
    links: { github: GITHUB, projectGithub: GITHUB },
    members: [{ email: owner.email, userId: owner._id, isCreator: true }],
    submittedBy: { userId: owner._id, name: owner.name, email: owner.email },
    ...overrides,
  });

const makeWorkshop = (owner, overrides = {}) =>
  Workshop.create({
    title: 'Découverte de LaTeX',
    details: 'Un atelier',
    instructorCount: 1,
    links: { github: GITHUB, presentation: 'https://slides.example.test/deck' },
    instructors: [{ email: owner.email, userId: owner._id, isMain: true }],
    submittedBy: { userId: owner._id, name: owner.name, email: owner.email },
    ...overrides,
  });

const projectBody = { name: 'Projet modifié', description: 'd', objectives: 'o', technologies: ['js'], studentCount: 1, links: { github: GITHUB, projectGithub: GITHUB } };
const workshopBody = { title: 'Atelier modifié', details: 'Des détails', instructorCount: 1, links: { github: GITHUB, presentation: 'https://slides.example.test/deck' }, instructors: [] };

const STUDENT_NOTE = /\[Modifications effectuées par l'étudiant le \d{2}\/\d{2}\/\d{4}\]$/;
const INSTRUCTOR_NOTE = /\[Modifications effectuées par l'intervenant le \d{2}\/\d{2}\/\d{4}\]$/;

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('note ajoutée quand les modifications demandées sont faites', () => {
  it('project: keeps the admin comment and appends a dated note', async () => {
    const owner = await createUser();
    const project = await makeProject(owner, { status: 'pending_changes', reviewedBy: { name: 'Admin', comments: 'Précisez les objectifs' } });

    const res = await request(app).put(`/api/projects/${project._id}`).set(authHeader(owner)).send(projectBody);

    expect(res.status).toBe(200);
    expect(res.body.data.reviewedBy.comments).toMatch(/^Précisez les objectifs\n\n/);
    expect(res.body.data.reviewedBy.comments).toMatch(STUDENT_NOTE);
    expect(res.body.data.reviewedBy.name).toBe('Admin');
  });

  it('project: never writes "undefined" when the admin left no comment', async () => {
    const owner = await createUser();
    const project = await makeProject(owner, { status: 'pending_changes', reviewedBy: { name: 'Admin' } });

    const res = await request(app).put(`/api/projects/${project._id}`).set(authHeader(owner)).send(projectBody);

    expect(res.body.data.reviewedBy.comments).not.toContain('undefined');
    expect(res.body.data.reviewedBy.comments).toMatch(STUDENT_NOTE);
  });

  it('workshop: keeps the admin comment and appends a dated note', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'pending_changes', reviewedBy: { name: 'Admin', comments: 'Ajoutez le lien' } });

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(admin)).send(workshopBody);

    expect(res.status).toBe(200);
    expect(res.body.data.reviewedBy.comments).toMatch(/^Ajoutez le lien\n\n/);
    expect(res.body.data.reviewedBy.comments).toMatch(INSTRUCTOR_NOTE);
  });

  it('workshop: never writes "undefined" when the admin left no comment', async () => {
    const admin = await createAdmin();
    const workshop = await makeWorkshop(admin, { status: 'pending_changes', reviewedBy: { name: 'Admin' } });

    const res = await request(app).put(`/api/workshops/${workshop._id}`).set(authHeader(admin)).send(workshopBody);

    expect(res.body.data.reviewedBy.comments).not.toContain('undefined');
    expect(res.body.data.reviewedBy.comments).toMatch(INSTRUCTOR_NOTE);
  });
});
