const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../app');
const Tool = require('../../models/Tool');
const Loan = require('../../models/Loan');
const ToolReport = require('../../models/ToolReport');
const { createAdmin, createUser, authHeader } = require('../helpers/auth');

const makeTool = (overrides = {}) => Tool.create({ name: 'Multimètre', quantity: 1, ...overrides });

const makeLoan = (tool, user, quantity = 1, overrides = {}) =>
  Loan.create({ tool: tool._id, user: user._id, quantity, ...overrides });

const makeReport = (tool, student, overrides = {}) =>
  ToolReport.create({
    tool: tool._id,
    student: { userId: student._id, name: student.name, email: student.email },
    category: 'broken',
    ...overrides,
  });

const unknownId = () => new mongoose.Types.ObjectId().toString();

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => jest.restoreAllMocks());

// ─────────────────────────────────────────────
// GET /api/tools
// ─────────────────────────────────────────────
describe('GET /api/tools', () => {
  it('lists the tools by name with the pagination info', async () => {
    const student = await createUser();
    await makeTool({ name: 'Tournevis' });
    await makeTool({ name: 'Arduino' });
    await makeTool({ name: 'Multimètre' });

    const res = await request(app).get('/api/tools').set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.data.map((t) => t.name)).toEqual(['Arduino', 'Multimètre', 'Tournevis']);
    expect(res.body).toMatchObject({ count: 3, total: 3, page: 1, totalPages: 1 });
  });

  it('paginates', async () => {
    const student = await createUser();
    for (const name of ['A', 'B', 'C']) await makeTool({ name });

    const res = await request(app).get('/api/tools?limit=2&page=2').set(authHeader(student));

    expect(res.body.data.map((t) => t.name)).toEqual(['C']);
    expect(res.body).toMatchObject({ count: 1, total: 3, page: 2, totalPages: 2 });
  });

  it('searches the name and the description, ignoring the case', async () => {
    const student = await createUser();
    await makeTool({ name: 'Casque VR', description: 'Réalité virtuelle' });
    await makeTool({ name: 'Arduino', description: 'Carte pour le CASQUE audio' });
    await makeTool({ name: 'Tournevis' });

    const res = await request(app).get('/api/tools?search=casque').set(authHeader(student));

    expect(res.body.data.map((t) => t.name)).toEqual(['Arduino', 'Casque VR']);
  });

  it('treats the search as plain text, not as a regular expression', async () => {
    const student = await createUser();
    await makeTool({ name: 'axb' });
    await makeTool({ name: 'a.b' });

    const res = await request(app).get('/api/tools?search=a.b').set(authHeader(student));

    expect(res.body.data.map((t) => t.name)).toEqual(['a.b']);
  });

  it('filters by tag (comma separated, any of them) and by status', async () => {
    const student = await createUser();
    await makeTool({ name: 'Casque', tags: ['vr', 'hardware'] });
    await makeTool({ name: 'Câble', tags: ['hardware'] });
    await makeTool({ name: 'Logiciel', tags: ['soft'] });
    await makeTool({ name: 'Cassé', tags: ['vr'], status: 'maintenance' });

    const byTags = await request(app).get('/api/tools?tags=vr,soft').set(authHeader(student));
    const byStatus = await request(app).get('/api/tools?status=maintenance').set(authHeader(student));

    expect(byTags.body.data.map((t) => t.name).sort()).toEqual(['Casque', 'Cassé', 'Logiciel']);
    expect(byStatus.body.data.map((t) => t.name)).toEqual(['Cassé']);
  });

  it('tells each user how many of the tool they have borrowed, counting only active loans', async () => {
    const me = await createUser();
    const other = await createUser();
    const tool = await makeTool({ name: 'Kit', quantity: 10 });
    await makeLoan(tool, me, 2);
    await makeLoan(tool, me, 1);
    await makeLoan(tool, me, 4, { status: 'returned', returnedAt: new Date() });
    await makeLoan(tool, other, 3);

    const res = await request(app).get('/api/tools').set(authHeader(me));

    expect(res.body.data[0].currentUserBorrowCount).toBe(3);
  });

  it('adds the open and resolved report counts of each tool', async () => {
    const student = await createUser();
    const tool = await makeTool({ name: 'Imprimante' });
    const quiet = await makeTool({ name: 'Quiet' });
    await makeReport(tool, student);
    await makeReport(tool, student);
    await makeReport(tool, student, { status: 'resolved' });

    const res = await request(app).get('/api/tools').set(authHeader(student));

    const byName = Object.fromEntries(res.body.data.map((t) => [t.name, t]));
    expect(byName.Imprimante).toMatchObject({ openReportCount: 2, resolvedReportCount: 1 });
    expect(byName.Quiet).toMatchObject({ openReportCount: 0, resolvedReportCount: 0 });
    expect(quiet).toBeDefined();
  });
});

// ─────────────────────────────────────────────
// GET /api/tools/tags
// ─────────────────────────────────────────────
describe('GET /api/tools/tags', () => {
  it('returns every distinct tag, sorted', async () => {
    const student = await createUser();
    await makeTool({ name: 'A', tags: ['vr', 'hardware'] });
    await makeTool({ name: 'B', tags: ['hardware', 'arduino'] });

    const res = await request(app).get('/api/tools/tags').set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(['arduino', 'hardware', 'vr']);
  });
});

// ─────────────────────────────────────────────
// GET /api/tools/:id
// ─────────────────────────────────────────────
describe('GET /api/tools/:id', () => {
  it('returns the tool with the borrow count of the current user', async () => {
    const me = await createUser();
    const tool = await makeTool({ name: 'Kit', quantity: 5 });
    await makeLoan(tool, me, 2);

    const res = await request(app).get(`/api/tools/${tool._id}`).set(authHeader(me));

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Kit', currentUserBorrowCount: 2 });
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const student = await createUser();

    const unknown = await request(app).get(`/api/tools/${unknownId()}`).set(authHeader(student));
    const malformed = await request(app).get('/api/tools/pas-un-id').set(authHeader(student));

    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// POST /api/tools
// ─────────────────────────────────────────────
describe('POST /api/tools', () => {
  it('creates a tool with sensible defaults', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/tools').set(authHeader(admin)).send({ name: 'Oscilloscope' });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      name: 'Oscilloscope',
      quantity: 1,
      borrowedCount: 0,
      maxBorrowPerUser: null,
      status: 'available',
      tags: [],
    });
  });

  it('stores the RFID code trimmed and in uppercase', async () => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/tools').set(authHeader(admin)).send({ name: 'Badge', rfid: '  e2003-abc_1 ' });

    expect(res.status).toBe(201);
    expect(res.body.data.rfid).toBe('E2003-ABC_1');
  });

  it('keeps the given quantity, borrow limit, tags and status', async () => {
    const admin = await createAdmin();

    const res = await request(app)
      .post('/api/tools')
      .set(authHeader(admin))
      .send({ name: 'Kit', quantity: 12, maxBorrowPerUser: 2, tags: ['vr'], status: 'maintenance' });

    expect(res.body.data).toMatchObject({ quantity: 12, maxBorrowPerUser: 2, tags: ['vr'], status: 'maintenance' });
  });

  it('refuses an RFID code already used by another tool → 400', async () => {
    const admin = await createAdmin();
    await makeTool({ rfid: 'AAAA0001' });

    const res = await request(app).post('/api/tools').set(authHeader(admin)).send({ name: 'Autre', rfid: 'aaaa0001' });

    expect(res.status).toBe(400);
    expect(await Tool.countDocuments()).toBe(1);
  });

  it.each([
    ['a missing name', { name: '   ' }],
    ['a name over 100 characters', { name: 'x'.repeat(101) }],
    ['a description over 500 characters', { name: 'Kit', description: 'x'.repeat(501) }],
    ['tags that are not an array', { name: 'Kit', tags: 'vr' }],
    ['an empty tag', { name: 'Kit', tags: ['vr', '  '] }],
    ['an RFID with forbidden characters', { name: 'Kit', rfid: 'AB CD!' }],
    ['a negative quantity', { name: 'Kit', quantity: -1 }],
    ['a quantity that is not an integer', { name: 'Kit', quantity: 1.5 }],
    ['an unknown status', { name: 'Kit', status: 'cassé' }],
    ['a borrow limit of 0', { name: 'Kit', maxBorrowPerUser: 0 }],
  ])('rejects %s → 400', async (_label, body) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/tools').set(authHeader(admin)).send(body);

    expect(res.status).toBe(400);
    expect(await Tool.countDocuments()).toBe(0);
  });

  it('a student cannot create a tool → 403', async () => {
    const student = await createUser();

    const res = await request(app).post('/api/tools').set(authHeader(student)).send({ name: 'Kit' });

    expect(res.status).toBe(403);
    expect(await Tool.countDocuments()).toBe(0);
  });
});

// ─────────────────────────────────────────────
// PUT /api/tools/:id
// ─────────────────────────────────────────────
describe('PUT /api/tools/:id', () => {
  it('updates the given fields and leaves the others alone', async () => {
    const admin = await createAdmin();
    const tool = await makeTool({ name: 'Ancien', description: 'Gardée', tags: ['a'], quantity: 3 });

    const res = await request(app)
      .put(`/api/tools/${tool._id}`)
      .set(authHeader(admin))
      .send({ name: 'Nouveau', quantity: 8, tags: ['b', 'c'], status: 'maintenance', maxBorrowPerUser: 2 });

    expect(res.status).toBe(200);
    const saved = await Tool.findById(tool._id);
    expect(saved).toMatchObject({ name: 'Nouveau', description: 'Gardée', quantity: 8, status: 'maintenance', maxBorrowPerUser: 2 });
    expect([...saved.tags]).toEqual(['b', 'c']);
  });

  it('normalizes a new RFID code, and removes it when sent empty', async () => {
    const admin = await createAdmin();
    const tool = await makeTool({ name: 'Badge' });

    await request(app).put(`/api/tools/${tool._id}`).set(authHeader(admin)).send({ name: 'Badge', rfid: ' ab-12 ' });
    expect((await Tool.findById(tool._id)).rfid).toBe('AB-12');

    await request(app).put(`/api/tools/${tool._id}`).set(authHeader(admin)).send({ name: 'Badge', rfid: '' });
    expect((await Tool.findById(tool._id)).rfid).toBeUndefined();
  });

  it('frees the RFID code once removed so another tool can take it', async () => {
    const admin = await createAdmin();
    const first = await makeTool({ name: 'Premier', rfid: 'REUSE-1' });
    const second = await makeTool({ name: 'Second' });

    await request(app).put(`/api/tools/${first._id}`).set(authHeader(admin)).send({ name: 'Premier', rfid: '' });
    const res = await request(app).put(`/api/tools/${second._id}`).set(authHeader(admin)).send({ name: 'Second', rfid: 'reuse-1' });

    expect(res.status).toBe(200);
    expect((await Tool.findById(second._id)).rfid).toBe('REUSE-1');
  });

  it('refuses an RFID code taken by another tool → 400', async () => {
    const admin = await createAdmin();
    await makeTool({ name: 'Premier', rfid: 'TAKEN-1' });
    const second = await makeTool({ name: 'Second' });

    const res = await request(app).put(`/api/tools/${second._id}`).set(authHeader(admin)).send({ name: 'Second', rfid: 'taken-1' });

    expect(res.status).toBe(400);
    expect((await Tool.findById(second._id)).rfid).toBeUndefined();
  });

  it('applies the validation rules and keeps the tool unchanged → 400', async () => {
    const admin = await createAdmin();
    const tool = await makeTool({ name: 'Stable' });

    const noName = await request(app).put(`/api/tools/${tool._id}`).set(authHeader(admin)).send({ quantity: 4 });
    const badStatus = await request(app).put(`/api/tools/${tool._id}`).set(authHeader(admin)).send({ name: 'Stable', status: 'nope' });

    expect(noName.status).toBe(400);
    expect(badStatus.status).toBe(400);
    expect(await Tool.findById(tool._id)).toMatchObject({ name: 'Stable', quantity: 1 });
  });

  it('answers 404 for an unknown tool and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const tool = await makeTool();

    const unknown = await request(app).put(`/api/tools/${unknownId()}`).set(authHeader(admin)).send({ name: 'X' });
    const forbidden = await request(app).put(`/api/tools/${tool._id}`).set(authHeader(student)).send({ name: 'X' });

    expect(unknown.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// DELETE /api/tools/:id
// ─────────────────────────────────────────────
describe('DELETE /api/tools/:id', () => {
  it('lets an admin delete a tool', async () => {
    const admin = await createAdmin();
    const tool = await makeTool();

    const res = await request(app).delete(`/api/tools/${tool._id}`).set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(await Tool.findById(tool._id)).toBeNull();
  });

  it('answers 404 for an unknown or malformed id and 403 for a student, keeping the tool', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const tool = await makeTool();

    const unknown = await request(app).delete(`/api/tools/${unknownId()}`).set(authHeader(admin));
    const malformed = await request(app).delete('/api/tools/pas-un-id').set(authHeader(admin));
    const forbidden = await request(app).delete(`/api/tools/${tool._id}`).set(authHeader(student));

    expect(unknown.status).toBe(404);
    expect(malformed.status).toBe(404);
    expect(forbidden.status).toBe(403);
    expect(await Tool.findById(tool._id)).not.toBeNull();
  });
});

// ─────────────────────────────────────────────
// GET /api/tools/export/csv
// ─────────────────────────────────────────────
describe('GET /api/tools/export/csv', () => {
  const HEADER = 'Nom;Description;Tags;RFID;Stock total;Empruntés;Disponibles;Statut;Créé le';

  it('downloads the inventory as a CSV with a BOM, the available stock and a French status', async () => {
    const admin = await createAdmin();
    await makeTool({ name: 'Casque VR', description: 'Réalité virtuelle', tags: ['vr', 'hardware'], rfid: 'RFID1', quantity: 5, borrowedCount: 2 });
    await makeTool({ name: 'Arduino', quantity: 3, status: 'maintenance' });

    const res = await request(app).get('/api/tools/export/csv').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/inventaire_hub_\d{4}-\d{2}-\d{2}\.csv/);
    const [header, arduino, casque] = res.text.replace('﻿', '').split('\n');
    expect(res.text.startsWith('﻿')).toBe(true);
    expect(header).toBe(HEADER);
    expect(arduino).toMatch(/^Arduino;;;;3;0;3;Maintenance;/);
    expect(casque).toMatch(/^Casque VR;Réalité virtuelle;vr, hardware;RFID1;5;2;3;Disponible;/);
  });

  it('never shows a negative available stock', async () => {
    const admin = await createAdmin();
    await makeTool({ name: 'Surbooké', quantity: 1, borrowedCount: 4 });

    const res = await request(app).get('/api/tools/export/csv').set(authHeader(admin));

    expect(res.text).toMatch(/Surbooké;;;;1;4;0;/);
  });

  it('neutralizes spreadsheet formulas and the column separator', async () => {
    const admin = await createAdmin();
    await makeTool({ name: '=SOMME(A1:A9)', description: 'a;b\nc' });

    const res = await request(app).get('/api/tools/export/csv').set(authHeader(admin));

    const line = res.text.replace('﻿', '').split('\n')[1];
    expect(line.startsWith("'=SOMME(A1:A9);")).toBe(true);
    expect(line).toContain(';a,b c;'); // point-virgule remplacé, saut de ligne aplati
  });

  it('applies the same filters as the list', async () => {
    const admin = await createAdmin();
    await makeTool({ name: 'Casque', tags: ['vr'] });
    await makeTool({ name: 'Câble', tags: ['hardware'] });

    const res = await request(app).get('/api/tools/export/csv?tags=vr').set(authHeader(admin));

    expect(res.text).toContain('Casque');
    expect(res.text).not.toContain('Câble');
  });

  it('answers 404 when nothing matches and 403 for a student', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    await makeTool({ name: 'Casque' });

    const empty = await request(app).get('/api/tools/export/csv?search=introuvable').set(authHeader(admin));
    const forbidden = await request(app).get('/api/tools/export/csv').set(authHeader(student));

    expect(empty.status).toBe(404);
    expect(forbidden.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// POST /api/tools/bulk-import
// ─────────────────────────────────────────────
describe('POST /api/tools/bulk-import', () => {
  it('separates the known tools from the unknown codes, once each and in uppercase', async () => {
    const admin = await createAdmin();
    await makeTool({ name: 'Casque', rfid: 'AAAA0001' });

    const res = await request(app)
      .post('/api/tools/bulk-import')
      .set(authHeader(admin))
      .send({ rfids: ['aaaa0001', ' AAAA0001 ', 'zzzz0009', 'zzzz0009'] });

    expect(res.status).toBe(200);
    expect(res.body.data.scannedCount).toBe(2);
    expect(res.body.data.known.map((t) => t.name)).toEqual(['Casque']);
    expect(res.body.data.unknownRfids).toEqual(['ZZZZ0009']);
  });

  it.each([
    ['no codes', {}],
    ['an empty list', { rfids: [] }],
    ['a list that is not an array', { rfids: 'AAAA0001' }],
    ['an entry that is not a string', { rfids: ['AAAA0001', 42] }],
    ['a blank entry', { rfids: ['AAAA0001', '  '] }],
  ])('rejects %s → 400', async (_label, body) => {
    const admin = await createAdmin();

    const res = await request(app).post('/api/tools/bulk-import').set(authHeader(admin)).send(body);

    expect(res.status).toBe(400);
  });

  it('a student cannot import → 403', async () => {
    const student = await createUser();

    const res = await request(app).post('/api/tools/bulk-import').set(authHeader(student)).send({ rfids: ['AAAA0001'] });

    expect(res.status).toBe(403);
  });
});

// ─────────────────────────────────────────────
// POST /api/tools/:id/borrow
// ─────────────────────────────────────────────
describe('POST /api/tools/:id/borrow', () => {
  it('records the loan and raises the borrowed count', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 3 });

    const res = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({ quantity: 2 });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ quantity: 2, status: 'borrowed' });
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(2);
    const loans = await Loan.find({ tool: tool._id });
    expect(loans).toHaveLength(1);
    expect(String(loans[0].user)).toBe(String(student._id));
  });

  it.each([
    ['no quantity', {}],
    ['a quantity of 0', { quantity: 0 }],
    ['a negative quantity', { quantity: -3 }],
    ['a quantity that is not a number', { quantity: 'beaucoup' }],
  ])('borrows one item when given %s', async (_label, body) => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 5 });

    const res = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send(body);

    expect(res.status).toBe(200);
    expect(res.body.data.quantity).toBe(1);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(1);
  });

  it('refuses more than the available stock → 400 and changes nothing', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 3, borrowedCount: 2 });

    const res = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({ quantity: 2 });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Stock insuffisant/);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(2);
    expect(await Loan.countDocuments()).toBe(0);
  });

  it('refuses a tool under maintenance → 400', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 3, status: 'maintenance' });

    const res = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({});

    expect(res.status).toBe(400);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(0);
  });

  it('enforces the per-student limit across loans, counting only active ones', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 10, maxBorrowPerUser: 2 });
    await makeLoan(tool, student, 5, { status: 'returned', returnedAt: new Date() }); // ne compte pas

    const first = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({ quantity: 1 });
    const second = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({ quantity: 1 });
    const third = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(student)).send({ quantity: 1 });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(400);
    expect(third.body.error).toMatch(/Limite atteinte.*2 exemplaire/);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(2);
  });

  it('applies the limit per student, not to everybody', async () => {
    const alice = await createUser();
    const bob = await createUser();
    const tool = await makeTool({ quantity: 10, maxBorrowPerUser: 1 });

    const a = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(alice)).send({});
    const b = await request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(bob)).send({});

    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
  });

  it('never lends the last item twice when two students ask at the same time', async () => {
    const alice = await createUser();
    const bob = await createUser();
    const tool = await makeTool({ quantity: 1 });

    const [a, b] = await Promise.all([
      request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(alice)).send({}),
      request(app).post(`/api/tools/${tool._id}/borrow`).set(authHeader(bob)).send({}),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 400]);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(1);
    expect(await Loan.countDocuments({ tool: tool._id })).toBe(1);
  });

  it('answers 404 for an unknown tool', async () => {
    const student = await createUser();

    const res = await request(app).post(`/api/tools/${unknownId()}/borrow`).set(authHeader(student)).send({});

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// POST /api/tools/:id/return
// ─────────────────────────────────────────────
describe('POST /api/tools/:id/return', () => {
  it('returns a whole loan: marks it returned and frees the stock', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 3, borrowedCount: 2 });
    const loan = await makeLoan(tool, student, 2);

    const res = await request(app).post(`/api/tools/${tool._id}/return`).set(authHeader(student)).send({ quantity: 2 });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/2 exemplaire/);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(0);
    const saved = await Loan.findById(loan._id);
    expect(saved.status).toBe('returned');
    expect(saved.returnedAt).toBeInstanceOf(Date);
  });

  it('splits a loan on a partial return and keeps an archive of what came back', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 5, borrowedCount: 3 });
    const loan = await makeLoan(tool, student, 3);

    const res = await request(app).post(`/api/tools/${tool._id}/return`).set(authHeader(student)).send({ quantity: 1 });

    expect(res.status).toBe(200);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(2);
    const active = await Loan.findById(loan._id);
    expect(active).toMatchObject({ quantity: 2, status: 'borrowed' });
    const archive = await Loan.findOne({ tool: tool._id, status: 'returned' });
    expect(archive).toMatchObject({ quantity: 1 });
    expect(archive.returnedAt).toBeInstanceOf(Date);
  });

  it('returns the oldest loans first when several are open', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 10, borrowedCount: 3 });
    const old = await makeLoan(tool, student, 1, { borrowedAt: new Date('2026-01-01') });
    const recent = await makeLoan(tool, student, 2, { borrowedAt: new Date('2026-02-01') });

    await request(app).post(`/api/tools/${tool._id}/return`).set(authHeader(student)).send({ quantity: 2 });

    expect((await Loan.findById(old._id)).status).toBe('returned');
    expect(await Loan.findById(recent._id)).toMatchObject({ quantity: 1, status: 'borrowed' });
  });

  it('refuses to return more than was borrowed → 400 and changes nothing', async () => {
    const student = await createUser();
    const tool = await makeTool({ quantity: 5, borrowedCount: 2 });
    const loan = await makeLoan(tool, student, 2);

    const res = await request(app).post(`/api/tools/${tool._id}/return`).set(authHeader(student)).send({ quantity: 3 });

    expect(res.status).toBe(400);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(2);
    expect((await Loan.findById(loan._id)).status).toBe('borrowed');
  });

  it("refuses a student who did not borrow the tool, even if someone else did → 400", async () => {
    const borrower = await createUser();
    const stranger = await createUser();
    const tool = await makeTool({ quantity: 5, borrowedCount: 1 });
    await makeLoan(tool, borrower, 1);

    const res = await request(app).post(`/api/tools/${tool._id}/return`).set(authHeader(stranger)).send({});

    expect(res.status).toBe(400);
    expect((await Tool.findById(tool._id)).borrowedCount).toBe(1);
  });

  it('answers 404 for an unknown tool', async () => {
    const student = await createUser();

    const res = await request(app).post(`/api/tools/${unknownId()}/return`).set(authHeader(student)).send({});

    expect(res.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// GET /api/tools/loans/history
// ─────────────────────────────────────────────
describe('GET /api/tools/loans/history', () => {
  it('lists the loans newest first with the tool and the borrower', async () => {
    const admin = await createAdmin();
    const alice = await createUser({ name: 'Alice', email: 'alice@epitech.eu' });
    const tool = await makeTool({ name: 'Casque', rfid: 'RFID1' });
    await makeLoan(tool, alice, 1, { createdAt: new Date('2026-01-01') });
    await makeLoan(tool, alice, 2, { createdAt: new Date('2026-02-01') });

    const res = await request(app).get('/api/tools/loans/history').set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);
    expect(res.body.data.map((l) => l.quantity)).toEqual([2, 1]);
    expect(res.body.data[0].tool).toMatchObject({ name: 'Casque', rfid: 'RFID1' });
    expect(res.body.data[0].user).toMatchObject({ name: 'Alice', email: 'alice@epitech.eu' });
  });

  it('filters by status and honours the limit', async () => {
    const admin = await createAdmin();
    const alice = await createUser();
    const tool = await makeTool({ quantity: 9 });
    await makeLoan(tool, alice, 1);
    await makeLoan(tool, alice, 1);
    await makeLoan(tool, alice, 1, { status: 'returned', returnedAt: new Date() });

    const returned = await request(app).get('/api/tools/loans/history?status=returned').set(authHeader(admin));
    const limited = await request(app).get('/api/tools/loans/history?limit=2').set(authHeader(admin));

    expect(returned.body.count).toBe(1);
    expect(limited.body.count).toBe(2);
  });

  it('a student cannot read the history → 403', async () => {
    const student = await createUser();

    const res = await request(app).get('/api/tools/loans/history').set(authHeader(student));

    expect(res.status).toBe(403);
  });
});
