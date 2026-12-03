jest.mock('../../../utils/backgroundJobs');

const request = require('supertest');
const app = require('../../../app');
const SimulatedEnrollment = require('../../../models/SimulatedEnrollment');
const { createUser, createAdmin, authHeader } = require('../../helpers/auth');

// totalCredits est le cumul de toutes les défenses : un cycle relancé garde les crédits des cycles précédents.
const makeEnrollment = async (student, overrides = {}) =>
  SimulatedEnrollment.create({
    student: { userId: student._id, name: student.name, email: student.email },
    simulatedProject: { projectId: student._id, title: 'Projet' },
    cycleNumber: 2,
    phase: 2,
    status: 'approved',
    phase1Credits: 1,
    credits: 1,
    totalCredits: 5,
    ...overrides,
  });

describe('totalCredits stays a running sum when the admin edits credits', () => {
  it('update-credits adds the difference instead of recomputing from the current cycle', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const enrollment = await makeEnrollment(student); // 3 crédits d'un cycle précédent + 1 + 1

    const res = await request(app).patch(`/api/simulated/enrollments/${enrollment._id}/update-credits`).set(authHeader(admin)).send({ credits: 1.5 });

    expect(res.status).toBe(200);
    expect(res.body.data.credits).toBe(1.5);
    expect(res.body.data.totalCredits).toBe(5.5);
  });

  it('update-credits lowers the total by the difference too', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const enrollment = await makeEnrollment(student);

    const res = await request(app).patch(`/api/simulated/enrollments/${enrollment._id}/update-credits`).set(authHeader(admin)).send({ credits: 0 });

    expect(res.body.data.totalCredits).toBe(4);
  });

  it('update-credits counts the whole value when no credits were set yet', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const enrollment = await makeEnrollment(student, { credits: null, totalCredits: 1 });

    const res = await request(app).patch(`/api/simulated/enrollments/${enrollment._id}/update-credits`).set(authHeader(admin)).send({ credits: 1 });

    expect(res.body.data.totalCredits).toBe(2);
  });

  it('toggle-double-cycle removes from the total the credits it has to reset', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    // Double cycle avec 3,5 crédits : invalide en cycle normal, donc remis à null
    const enrollment = await makeEnrollment(student, { isDoubleCycle: true, credits: 3.5, totalCredits: 4.5 });

    const res = await request(app).patch(`/api/simulated/enrollments/${enrollment._id}/toggle-double-cycle`).set(authHeader(admin));

    expect(res.body.data.credits).toBeNull();
    expect(res.body.data.totalCredits).toBe(1);
  });

  it('toggle-double-cycle keeps the total when the credits stay valid', async () => {
    const admin = await createAdmin();
    const student = await createUser();
    const enrollment = await makeEnrollment(student, { credits: 1, totalCredits: 5 });

    const res = await request(app).patch(`/api/simulated/enrollments/${enrollment._id}/toggle-double-cycle`).set(authHeader(admin));

    expect(res.body.data.credits).toBe(1);
    expect(res.body.data.totalCredits).toBe(5);
  });
});
