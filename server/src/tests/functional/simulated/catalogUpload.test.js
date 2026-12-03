jest.mock('../../../utils/backgroundJobs');

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../../../app');
const SimulatedProject = require('../../../models/SimulatedProject');
const { createUser, createAdmin, authHeader } = require('../../helpers/auth');

// Dossier réel de stockage des PDF des sujets (le middleware n'est pas paramétrable)
const SUBJECTS_DIR = path.join(__dirname, '../../../../uploads/simulated-subjects');
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1024, 0x20)]);

const filesNow = () => (fs.existsSync(SUBJECTS_DIR) ? fs.readdirSync(SUBJECTS_DIR) : []);

// Jest exécute les fichiers de test en parallèle dans le même dossier réel : chaque fichier ne touche
// qu'aux PDF dont le nom contient son identifiant, jamais à ceux d'un autre fichier de test.
const RUN = `t${crypto.randomBytes(4).toString('hex')}`;
const mine = () => filesNow().filter((f) => f.includes(RUN));

describe('POST /api/simulated/catalog : dépôt du PDF du sujet (multer)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  // Ne jamais laisser de fichier de test dans le dossier de stockage
  afterEach(() => {
    jest.restoreAllMocks();
    for (const f of mine()) fs.rmSync(path.join(SUBJECTS_DIR, f), { force: true });
  });

  it('un admin dépose un PDF : projet créé, fichier stocké sous un nom sans caractère spécial', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .post('/api/simulated/catalog')
      .set(authHeader(admin))
      .field('title', 'Sujet avec PDF')
      .attach('subjectFile', PDF, { filename: `${RUN} Éclair (v2).pdf`, contentType: 'application/pdf' });

    expect(res.status).toBe(201);
    expect(res.body.data.subjectFile).toMatch(new RegExp(`^simulated-subjects/\\d+-${RUN}_+clair_+v2_\\.pdf$`));
    const stored = path.join(SUBJECTS_DIR, path.basename(res.body.data.subjectFile));
    expect(fs.readFileSync(stored).equals(PDF)).toBe(true);
  });

  it('refuse un fichier qui n\'est pas un PDF et ne stocke rien', async () => {
    const admin = await createAdmin();
    const res = await request(app)
      .post('/api/simulated/catalog')
      .set(authHeader(admin))
      .field('title', 'Mauvais type')
      .attach('subjectFile', Buffer.from('juste du texte'), { filename: `${RUN}-notes.txt`, contentType: 'text/plain' });

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.success).toBe(false);
    expect(mine()).toEqual([]);
    expect(await SimulatedProject.countDocuments({ title: 'Mauvais type' })).toBe(0);
  });

  it('refuse un PDF de plus de 10 Mo et ne stocke aucun fichier partiel', async () => {
    const admin = await createAdmin();
    const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(10 * 1024 * 1024 + 1, 0x20)]);
    const res = await request(app)
      .post('/api/simulated/catalog')
      .set(authHeader(admin))
      .field('title', 'Trop gros')
      .attach('subjectFile', big, { filename: `${RUN}-gros.pdf`, contentType: 'application/pdf' });

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.body.success).toBe(false);
    expect(mine()).toEqual([]);
    expect(await SimulatedProject.countDocuments({ title: 'Trop gros' })).toBe(0);
  });

  it('un étudiant ne peut pas déposer (403) et rien n\'est stocké', async () => {
    const student = await createUser();
    const res = await request(app)
      .post('/api/simulated/catalog')
      .set(authHeader(student))
      .field('title', 'Interdit')
      .attach('subjectFile', PDF, { filename: `${RUN}-a.pdf`, contentType: 'application/pdf' });

    expect(res.status).toBe(403);
    expect(mine()).toEqual([]);
  });
});
