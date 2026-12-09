const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../../app');
const Tool = require('../../models/Tool');
const Loan = require('../../models/Loan');
const ToolReport = require('../../models/ToolReport');
const { createAdmin, createUser, authHeader } = require('../helpers/auth');

const makeTool = (overrides = {}) => Tool.create({ name: 'Multimètre', quantity: 1, ...overrides });

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('GET /api/tools : paramètres de liste', () => {
  it.each([
    ['tags as an object', 'tags[$ne]=x'],
    ['search as an object', 'search[a]=x'],
    ['status as an object', 'status[a]=x'],
    ['tags holding a non-string', 'tags[0][a]=x'],
  ])('answers 400, not 500, for %s', async (_label, qs) => {
    const student = await createUser();

    const res = await request(app).get(`/api/tools?${qs}`).set(authHeader(student));

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('still accepts tags given twice or as a comma list', async () => {
    const student = await createUser();
    await makeTool({ name: 'A', tags: ['arduino'] });
    await makeTool({ name: 'B', tags: ['reseau'] });
    await makeTool({ name: 'C', tags: ['autre'] });

    const twice = await request(app).get('/api/tools?tags=arduino&tags=reseau').set(authHeader(student));
    const list = await request(app).get('/api/tools?tags=arduino,reseau').set(authHeader(student));

    expect(twice.body.data.map((t) => t.name).sort()).toEqual(['A', 'B']);
    expect(list.body.data.map((t) => t.name).sort()).toEqual(['A', 'B']);
  });

  it.each([
    ['page=abc', 'page=abc'],
    ['limit=abc', 'limit=abc'],
    ['limit=0', 'limit=0'],
    ['limit=-5', 'limit=-5'],
    ['page=-3', 'page=-3'],
  ])('falls back to sane values for %s', async (_label, qs) => {
    const student = await createUser();
    await makeTool({ name: 'A' });

    const res = await request(app).get(`/api/tools?${qs}`).set(authHeader(student));

    expect(res.status).toBe(200);
    expect(res.body.page).toBeGreaterThanOrEqual(1);
    expect(res.body.data).toHaveLength(1);
  });

  it('caps the page size at 200', async () => {
    const student = await createUser();
    await Tool.insertMany(Array.from({ length: 205 }, (_, i) => ({ name: `Outil ${String(i).padStart(3, '0')}`, quantity: 1 })));

    const res = await request(app).get('/api/tools?limit=100000').set(authHeader(student));

    expect(res.body.count).toBe(200);
    expect(res.body.total).toBe(205);
    expect(res.body.totalPages).toBe(2);
  });
});

describe('GET /api/tools/loans/history : paramètres', () => {
  it('answers 400 for a status that is not a string and ignores a bad limit', async () => {
    const admin = await createAdmin();

    const bad = await request(app).get('/api/tools/loans/history?status[a]=x').set(authHeader(admin));
    const limit = await request(app).get('/api/tools/loans/history?limit=abc').set(authHeader(admin));

    expect(bad.status).toBe(400);
    expect(limit.status).toBe(200);
  });
});

describe('DELETE /api/tools/:id : prêts en cours', () => {
  it('refuses to delete a tool that is currently borrowed, and keeps everything', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const tool = await makeTool({ quantity: 2, borrowedCount: 1 });
    await Loan.create({ tool: tool._id, user: student._id, quantity: 1 });

    const res = await request(app).delete(`/api/tools/${tool._id}`).set(authHeader(admin));

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/emprunt/i);
    expect(await Tool.countDocuments()).toBe(1);
    expect(await Loan.countDocuments()).toBe(1);
  });

  it('deletes a tool with no active loan, with its reports, and keeps the returned loans as history', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const tool = await makeTool();
    await Loan.create({ tool: tool._id, user: student._id, quantity: 1, status: 'returned' });
    await ToolReport.create({ tool: tool._id, student: { userId: student._id, name: 'A', email: 'a@epitech.eu' }, category: 'broken' });

    const res = await request(app).delete(`/api/tools/${tool._id}`).set(authHeader(admin));

    expect(res.status).toBe(200);
    expect(await Tool.countDocuments()).toBe(0);
    expect(await ToolReport.countDocuments()).toBe(0);
    expect(await Loan.countDocuments()).toBe(1);
  });
});

describe('GET /api/tools/export/csv : neutralisation des formules', () => {
  const exportCsv = async () => {
    const admin = await createAdmin();
    const res = await request(app).get('/api/tools/export/csv').set(authHeader(admin)).buffer(true).parse((r, cb) => {
      let data = '';
      r.setEncoding('utf8');
      r.on('data', (c) => (data += c));
      r.on('end', () => cb(null, data));
    });
    return res.body.replace(/^﻿/, '').split('\n');
  };

  it('neutralizes every free-text column, not only the name and description', async () => {
    await Tool.create({ name: '=SOMME(A1)', description: '+cmd', tags: ['@tag', 'ok'], rfid: '-123', quantity: 1 });

    const [, row] = await exportCsv();
    const cells = row.split(';');

    expect(cells[0]).toBe("'=SOMME(A1)");
    expect(cells[1]).toBe("'+cmd");
    expect(cells[2]).toBe("'@tag, ok");
    expect(cells[3]).toBe("'-123");
  });

  it.each([['\t=1+1'], ['\r=1+1']])('neutralizes a value hidden behind a control character (%j)', async (name) => {
    await Tool.create({ name, quantity: 1 });

    const [, row] = await exportCsv();

    expect(row.split(';')[0].startsWith("'")).toBe(true);
  });

  it('keeps a row on one line and in the right columns whatever the text holds', async () => {
    await Tool.create({ name: 'Scie; à métaux', description: 'ligne 1\nligne 2', tags: ['a;b'], quantity: 3 });

    const lines = await exportCsv();

    expect(lines).toHaveLength(2);
    const cells = lines[1].split(';');
    expect(cells).toHaveLength(9);
    expect(cells[0]).toBe('Scie, à métaux');
    expect(cells[1]).toBe('ligne 1 ligne 2');
    expect(cells[2]).toBe('a,b');
  });
});
