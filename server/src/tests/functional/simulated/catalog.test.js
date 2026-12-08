jest.mock('../../../utils/backgroundJobs');

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../../app');
const SimulatedProject = require('../../../models/SimulatedProject');
const SimulatedEnrollment = require('../../../models/SimulatedEnrollment');
const { createUser, createAdmin, authHeader } = require('../../helpers/auth');

// Dossier réel de stockage des PDF (le middleware d'upload n'est pas paramétrable)
const SUBJECTS_DIR = path.join(__dirname, '../../../../uploads/simulated-subjects');
const UPLOADS_DIR = path.join(__dirname, '../../../../uploads');
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(512, 0x20)]);

const filesNow = () => (fs.existsSync(SUBJECTS_DIR) ? fs.readdirSync(SUBJECTS_DIR) : []);

// Jest exécute les fichiers de test en parallèle dans le même dossier réel : chaque fichier ne touche
// qu'aux PDF dont le nom contient son identifiant, jamais à ceux d'un autre fichier de test.
const RUN = `t${crypto.randomBytes(4).toString('hex')}`;
const mine = () => filesNow().filter((f) => f.includes(RUN));
const unknownId = () => new mongoose.Types.ObjectId().toString();

const makeProject = (admin, overrides = {}) =>
  SimulatedProject.create({ title: 'Projet', isActive: true, createdBy: { userId: admin._id, name: admin.name }, ...overrides });

const uploadPdf = (admin, title, filename = `${RUN}-sujet.pdf`) =>
  request(app)
    .post('/api/simulated/catalog')
    .set(authHeader(admin))
    .field('title', title)
    .attach('subjectFile', PDF, { filename, contentType: 'application/pdf' });

describe('simulated catalog', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  // Ne jamais laisser de fichier de test dans le dossier de stockage
  afterEach(() => {
    jest.restoreAllMocks();
    for (const f of mine()) fs.rmSync(path.join(SUBJECTS_DIR, f), { force: true });
  });

  // ───────────────────────────────────────────
  // GET /api/simulated/catalog
  // ───────────────────────────────────────────
  describe('GET /api/simulated/catalog', () => {
    it('shows an admin every project, and a student only the active ones, newest first', async () => {
      const admin = await createAdmin();
      const student = await createUser();
      await makeProject(admin, { title: 'Ancien actif', createdAt: new Date('2026-01-01') });
      await makeProject(admin, { title: 'Récent actif', createdAt: new Date('2026-03-01') });
      await makeProject(admin, { title: 'Masqué', isActive: false, createdAt: new Date('2026-02-01') });

      const asAdmin = await request(app).get('/api/simulated/catalog').set(authHeader(admin));
      const asStudent = await request(app).get('/api/simulated/catalog').set(authHeader(student));

      expect(asAdmin.body.data.map((p) => p.title)).toEqual(['Récent actif', 'Masqué', 'Ancien actif']);
      expect(asStudent.body.data.map((p) => p.title)).toEqual(['Récent actif', 'Ancien actif']);
    });
  });

  // ───────────────────────────────────────────
  // GET /api/simulated/catalog/:id
  // ───────────────────────────────────────────
  describe('GET /api/simulated/catalog/:id', () => {
    it('shows an active project to a student and any project to an admin', async () => {
      const admin = await createAdmin();
      const student = await createUser();
      const active = await makeProject(admin, { title: 'Actif' });
      const hidden = await makeProject(admin, { title: 'Masqué', isActive: false });

      const studentActive = await request(app).get(`/api/simulated/catalog/${active._id}`).set(authHeader(student));
      const adminHidden = await request(app).get(`/api/simulated/catalog/${hidden._id}`).set(authHeader(admin));

      expect(studentActive.status).toBe(200);
      expect(studentActive.body.data.title).toBe('Actif');
      expect(adminHidden.status).toBe(200);
    });

    it('hides an inactive project from a student, unless they already have an enrollment on it', async () => {
      const admin = await createAdmin();
      const enrolled = await createUser();
      const stranger = await createUser();
      const hidden = await makeProject(admin, { title: 'Masqué', isActive: false });
      await SimulatedEnrollment.create({
        student: { userId: enrolled._id, name: enrolled.name, email: enrolled.email },
        simulatedProject: { projectId: hidden._id, title: hidden.title },
        cycleNumber: 1,
      });

      const asStranger = await request(app).get(`/api/simulated/catalog/${hidden._id}`).set(authHeader(stranger));
      const asEnrolled = await request(app).get(`/api/simulated/catalog/${hidden._id}`).set(authHeader(enrolled));

      expect(asStranger.status).toBe(404);
      expect(asEnrolled.status).toBe(200);
    });

    it('answers 404 for an unknown or malformed id', async () => {
      const student = await createUser();

      const unknown = await request(app).get(`/api/simulated/catalog/${unknownId()}`).set(authHeader(student));
      const malformed = await request(app).get('/api/simulated/catalog/pas-un-id').set(authHeader(student));

      expect(unknown.status).toBe(404);
      expect(malformed.status).toBe(404);
    });
  });

  // ───────────────────────────────────────────
  // POST /api/simulated/catalog
  // ───────────────────────────────────────────
  describe('POST /api/simulated/catalog', () => {
    it('creates an active project with its creator, trimming the title, without a PDF', async () => {
      const admin = await createAdmin();

      const res = await request(app).post('/api/simulated/catalog').set(authHeader(admin)).send({ title: '  Sujet seul  ' });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ title: 'Sujet seul', isActive: true, subjectFile: null });
      expect(res.body.data.createdBy.name).toBe(admin.name);
    });

    it('refuses a blank title and removes the PDF that came with it → 400', async () => {
      const admin = await createAdmin();

      const res = await uploadPdf(admin, '   ');

      expect(res.status).toBe(400);
      expect(await SimulatedProject.countDocuments()).toBe(0);
      expect(mine()).toEqual([]);
    });
  });

  // ───────────────────────────────────────────
  // PUT /api/simulated/catalog/:id
  // ───────────────────────────────────────────
  describe('PUT /api/simulated/catalog/:id', () => {
    it('renames and deactivates a project (booleans and strings are both understood)', async () => {
      const admin = await createAdmin();
      const project = await makeProject(admin, { title: 'Ancien' });

      await request(app).put(`/api/simulated/catalog/${project._id}`).set(authHeader(admin)).send({ title: '  Nouveau ', isActive: 'false' });
      expect(await SimulatedProject.findById(project._id)).toMatchObject({ title: 'Nouveau', isActive: false });

      await request(app).put(`/api/simulated/catalog/${project._id}`).set(authHeader(admin)).send({ isActive: true });
      expect(await SimulatedProject.findById(project._id)).toMatchObject({ title: 'Nouveau', isActive: true });
    });

    it('replaces the PDF and deletes the previous file', async () => {
      const admin = await createAdmin();
      const created = await uploadPdf(admin, 'Avec PDF', `${RUN}-premier.pdf`);
      const oldFile = path.join(UPLOADS_DIR, created.body.data.subjectFile);
      expect(fs.existsSync(oldFile)).toBe(true);

      const res = await request(app)
        .put(`/api/simulated/catalog/${created.body.data._id}`)
        .set(authHeader(admin))
        .attach('subjectFile', PDF, { filename: `${RUN}-second.pdf`, contentType: 'application/pdf' });

      expect(res.status).toBe(200);
      expect(res.body.data.subjectFile).toMatch(/-second\.pdf$/);
      expect(fs.existsSync(oldFile)).toBe(false);
      expect(fs.existsSync(path.join(UPLOADS_DIR, res.body.data.subjectFile))).toBe(true);
    });

    it('answers 404 for an unknown project (removing an uploaded PDF) and 403 for a student', async () => {
      const admin = await createAdmin();
      const student = await createUser();
      const project = await makeProject(admin);

      const unknown = await request(app)
        .put(`/api/simulated/catalog/${unknownId()}`)
        .set(authHeader(admin))
        .attach('subjectFile', PDF, { filename: `${RUN}-orphelin.pdf`, contentType: 'application/pdf' });
      const forbidden = await request(app).put(`/api/simulated/catalog/${project._id}`).set(authHeader(student)).send({ title: 'X' });

      expect(unknown.status).toBe(404);
      expect(forbidden.status).toBe(403);
      expect(mine()).toEqual([]);
    });
  });

  // ───────────────────────────────────────────
  // DELETE /api/simulated/catalog/:id
  // ───────────────────────────────────────────
  describe('DELETE /api/simulated/catalog/:id', () => {
    it('deletes the project and its PDF', async () => {
      const admin = await createAdmin();
      const created = await uploadPdf(admin, 'À supprimer');
      const file = path.join(UPLOADS_DIR, created.body.data.subjectFile);
      expect(fs.existsSync(file)).toBe(true);

      const res = await request(app).delete(`/api/simulated/catalog/${created.body.data._id}`).set(authHeader(admin));

      expect(res.status).toBe(200);
      expect(await SimulatedProject.countDocuments()).toBe(0);
      expect(fs.existsSync(file)).toBe(false);
    });

    it('still deletes a project whose PDF is already gone', async () => {
      const admin = await createAdmin();
      const project = await makeProject(admin, { subjectFile: 'simulated-subjects/disparu.pdf' });

      const res = await request(app).delete(`/api/simulated/catalog/${project._id}`).set(authHeader(admin));

      expect(res.status).toBe(200);
      expect(await SimulatedProject.countDocuments()).toBe(0);
    });

    it('answers 404 for an unknown project and 403 for a student, keeping the project', async () => {
      const admin = await createAdmin();
      const student = await createUser();
      const project = await makeProject(admin);

      const unknown = await request(app).delete(`/api/simulated/catalog/${unknownId()}`).set(authHeader(admin));
      const forbidden = await request(app).delete(`/api/simulated/catalog/${project._id}`).set(authHeader(student));

      expect(unknown.status).toBe(404);
      expect(forbidden.status).toBe(403);
      expect(await SimulatedProject.countDocuments()).toBe(1);
    });
  });
});
