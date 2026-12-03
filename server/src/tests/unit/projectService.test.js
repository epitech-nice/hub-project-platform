const { formatCompletedProjectsForCSV } = require('../../services/projectService');

const HEADER = 'login;grade;credits;number project\n';

const solo = (email, credits) => ({ studentCount: 1, submittedBy: { email }, credits });
const team = (emails, credits) => ({ studentCount: emails.length, studentEmails: emails, credits });

// Les lignes de données, sans l'en-tête
const rows = (csv) => csv.slice(HEADER.length).split('\n').filter(Boolean);

describe('formatCompletedProjectsForCSV', () => {
  it('returns only the header when there is no project', () => {
    expect(formatCompletedProjectsForCSV([])).toBe(HEADER);
  });

  it('uses the submitter email for a solo project', () => {
    const csv = formatCompletedProjectsForCSV([solo('alice@epitech.eu', 2)]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;Acquis;2;1']);
  });

  it('uses the student emails for a team project, one line per student', () => {
    const csv = formatCompletedProjectsForCSV([team(['alice@epitech.eu', 'bob@epitech.eu'], 1.5)]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;Acquis;1.5;1', 'bob@epitech.eu;Acquis;1.5;1']);
  });

  it('adds up the credits and counts the projects of a student across projects', () => {
    const csv = formatCompletedProjectsForCSV([
      solo('alice@epitech.eu', 2),
      team(['alice@epitech.eu', 'bob@epitech.eu'], 1),
      solo('alice@epitech.eu', 0.5),
    ]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;Acquis;3.5;3', 'bob@epitech.eu;Acquis;1;1']);
  });

  it('merges emails that differ only by case or spaces, keeping the first spelling', () => {
    const csv = formatCompletedProjectsForCSV([
      solo('Alice@Epitech.eu', 1),
      { studentCount: 2, studentEmails: ['  alice@epitech.eu '], credits: 1 },
    ]);

    expect(rows(csv)).toEqual(['Alice@Epitech.eu;Acquis;2;2']);
  });

  it('gives "-" and a zero count to a student whose projects earned no credit', () => {
    const csv = formatCompletedProjectsForCSV([solo('alice@epitech.eu', 0), solo('bob@epitech.eu', undefined)]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;-;0;0', 'bob@epitech.eu;-;0;0']);
  });

  it('counts only the projects that earned credits', () => {
    const csv = formatCompletedProjectsForCSV([solo('alice@epitech.eu', 1), solo('alice@epitech.eu', 0)]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;Acquis;1;1']);
  });

  it('ignores empty or blank emails and a solo project without a submitter email', () => {
    const csv = formatCompletedProjectsForCSV([
      team(['', '   ', null, 'bob@epitech.eu'], 1),
      { studentCount: 1, submittedBy: {}, credits: 3 },
      { studentCount: 1, credits: 3 },
      { studentCount: 2, credits: 3 }, // pas de studentEmails
    ]);

    expect(rows(csv)).toEqual(['bob@epitech.eu;Acquis;1;1']);
  });

  it('does not read the submitter email of a team project', () => {
    const csv = formatCompletedProjectsForCSV([
      { studentCount: 2, submittedBy: { email: 'submitter@epitech.eu' }, studentEmails: ['alice@epitech.eu'], credits: 1 },
    ]);

    expect(rows(csv)).toEqual(['alice@epitech.eu;Acquis;1;1']);
  });
});
