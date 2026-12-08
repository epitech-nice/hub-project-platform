// Variables préfixées "mock" : Jest les autorise dans les factories jest.mock (hoisting exception)
const mockSend = jest.fn().mockResolvedValue({ data: { id: 'mock-email-id' }, error: null });

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: { send: mockSend },
  })),
}));

const { sendStatusChangeEmail } = require('../../services/emailService');

beforeEach(() => {
  mockSend.mockClear();
  mockSend.mockResolvedValue({ data: { id: 'mock-email-id' }, error: null });
});

// ─── Helpers ───────────────────────────────────────────────────────────────

const makeProject = (overrides = {}) => ({
  _id: 'proj-1',
  name: 'Mon Projet',
  description: 'Description',
  objectives: 'Objectifs',
  technologies: ['Node.js', 'React'],
  studentCount: 2,
  credits: 1.5,
  members: [{ email: 'alice@epitech.eu' }],
  studentEmails: [],
  submittedBy: { email: 'alice@epitech.eu', name: 'Alice' },
  reviewedBy: { comments: '' },
  links: { github: 'https://github.com/user/repo', projectGithub: 'https://github.com/user/proj' },
  ...overrides,
});

const makeWorkshop = (overrides = {}) => ({
  _id: 'ws-1',
  title: 'Mon Workshop',
  details: 'Détails du workshop',
  instructorCount: 1,
  instructors: [{ email: 'bob@epitech.eu' }],
  instructorEmails: [],
  submittedBy: { email: 'bob@epitech.eu', name: 'Bob' },
  reviewedBy: { comments: '' },
  links: { github: 'https://github.com/user/repo', presentation: 'https://slides.com/deck' },
  ...overrides,
});

const makeEnrollment = (overrides = {}) => ({
  _id: 'enr-1',
  student: { userId: 'u1', name: 'Charlie', email: 'charlie@epitech.eu' },
  simulatedProject: { projectId: 'sp-1', title: 'Projet Simulé' },
  cycleNumber: 1,
  phase: 1,
  isDoubleCycle: false,
  githubProjectLink: 'https://github.com/user/project',
  credits: null,
  defenseDate: null,
  reviewedBy: { comments: '' },
  ...overrides,
});

// ─── Tests ─────────────────────────────────────────────────────────────────

describe('emailService.sendStatusChangeEmail', () => {
  describe('recipients — project', () => {
    it('sends to members and submitter (deduplicated)', async () => {
      const project = makeProject({
        members: [{ email: 'alice@epitech.eu' }, { email: 'bob@epitech.eu' }],
        submittedBy: { email: 'alice@epitech.eu' },
      });
      await sendStatusChangeEmail(project, 'approved');
      const call = mockSend.mock.calls[0][0];
      expect(call.to).toEqual(expect.arrayContaining(['alice@epitech.eu', 'bob@epitech.eu']));
      expect(call.to).toHaveLength(2); // alice n'est pas dupliquée
    });

    it('returns early without sending if no recipients', async () => {
      const project = makeProject({ members: [], studentEmails: [], submittedBy: {} });
      const result = await sendStatusChangeEmail(project, 'approved');
      expect(result).toMatchObject({ success: false, reason: 'No recipients' });
      expect(mockSend).not.toHaveBeenCalled();
    });
  });

  describe('recipients — workshop', () => {
    it('sends to instructors and submitter', async () => {
      const workshop = makeWorkshop({
        instructors: [{ email: 'bob@epitech.eu' }],
        submittedBy: { email: 'carol@epitech.eu' },
      });
      await sendStatusChangeEmail(workshop, 'approved', true);
      const call = mockSend.mock.calls[0][0];
      expect(call.to).toContain('bob@epitech.eu');
      expect(call.to).toContain('carol@epitech.eu');
    });
  });

  describe('recipients — simulated enrollment', () => {
    it('sends only to the student', async () => {
      await sendStatusChangeEmail(makeEnrollment(), 'approved', false, true);
      const call = mockSend.mock.calls[0][0];
      expect(call.to).toEqual(['charlie@epitech.eu']);
    });
  });

  describe('email subject — correct emoji per status', () => {
    it.each([
      ['approved',        '✅'],
      ['rejected',        '⛔'],
      ['pending_changes', '🔄'],
      ['completed',       '🏆'],
    ])('status "%s" uses emoji %s', async (status, emoji) => {
      await sendStatusChangeEmail(makeProject(), status);
      const call = mockSend.mock.calls[0][0];
      expect(call.subject).toContain(emoji);
    });
  });

  describe('email subject — correct type label', () => {
    it('uses "Projet" for a project', async () => {
      await sendStatusChangeEmail(makeProject(), 'approved');
      expect(mockSend.mock.calls[0][0].subject).toContain('Projet');
    });

    it('uses "Workshop" for a workshop', async () => {
      await sendStatusChangeEmail(makeWorkshop(), 'approved', true);
      expect(mockSend.mock.calls[0][0].subject).toContain('Workshop');
    });

    it('uses "Cycle Simulated" for an enrollment', async () => {
      await sendStatusChangeEmail(makeEnrollment(), 'approved', false, true);
      expect(mockSend.mock.calls[0][0].subject).toContain('Cycle Simulated');
    });
  });

  describe('Resend error handling', () => {
    it('throws if Resend returns an error object', async () => {
      mockSend.mockResolvedValueOnce({ data: null, error: { message: 'API error' } });
      await expect(sendStatusChangeEmail(makeProject(), 'approved')).rejects.toMatchObject({
        message: 'API error',
      });
    });
  });
});

// ─── Compléments : contenu, destinataires, cas limites ─────────────────────

const { sendToolReportEmail } = require('../../services/emailService');

describe('emailService.sendStatusChangeEmail : destinataires', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it('adds the separately stored student emails of a project and drops blanks and duplicates', async () => {
    const project = makeProject({
      members: [{ email: 'alice@epitech.eu' }],
      studentEmails: ['bob@epitech.eu', 'alice@epitech.eu', '', '   '],
      submittedBy: { email: 'carol@epitech.eu' },
    });

    await sendStatusChangeEmail(project, 'approved');

    expect(mockSend.mock.calls[0][0].to.sort()).toEqual(['alice@epitech.eu', 'bob@epitech.eu', 'carol@epitech.eu']);
  });

  it('adds the separately stored instructor emails of a workshop', async () => {
    const workshop = makeWorkshop({ instructors: [], instructorEmails: ['dan@epitech.eu', 'eve@epitech.eu'], submittedBy: { email: 'dan@epitech.eu' } });

    await sendStatusChangeEmail(workshop, 'approved', true);

    expect(mockSend.mock.calls[0][0].to).toEqual(['dan@epitech.eu', 'eve@epitech.eu']);
  });

  it('does not send anything for an enrollment whose student has no email', async () => {
    const result = await sendStatusChangeEmail(makeEnrollment({ student: { name: 'Sans mail' } }), 'approved', false, true);

    expect(result).toMatchObject({ success: false, reason: 'No recipients' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('does not mix the project recipients into an enrollment', async () => {
    const enrollment = makeEnrollment({ members: [{ email: 'intrus@epitech.eu' }], submittedBy: { email: 'intrus2@epitech.eu' } });

    await sendStatusChangeEmail(enrollment, 'approved', false, true);

    expect(mockSend.mock.calls[0][0].to).toEqual(['charlie@epitech.eu']);
  });
});

describe('emailService.sendStatusChangeEmail : contenu', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  const sent = () => mockSend.mock.calls[0][0];

  it('quotes the project name in the subject and shows the project details in both versions', async () => {
    await sendStatusChangeEmail(makeProject(), 'approved');

    expect(sent().subject).toBe('✅ Projet approuvé : Mon Projet');
    expect(sent().html).toContain('Node.js, React');
    expect(sent().html).toContain('Nombre de crédits');
    expect(sent().text).toContain('- Technologies: Node.js, React');
    expect(sent().text).toContain('- Nombre de crédit(s) : 1.5');
  });

  it('says the credits are not defined when the project has none', async () => {
    await sendStatusChangeEmail(makeProject({ credits: 0 }), 'approved');

    expect(sent().html).toContain('Non défini');
    expect(sent().text).toContain('Non défini');
  });

  it('shows the evaluator comments, with line breaks, only when there are some', async () => {
    await sendStatusChangeEmail(makeProject({ reviewedBy: { comments: 'Ligne 1\nLigne 2' } }), 'pending_changes');
    const withComment = sent();
    mockSend.mockClear();
    await sendStatusChangeEmail(makeProject(), 'pending_changes');
    const without = sent();

    expect(withComment.html).toContain('Commentaires de l\'évaluateur :');
    expect(withComment.html).toContain('Ligne 1<br>Ligne 2');
    expect(withComment.text).toContain('Ligne 1\nLigne 2');
    expect(without.html).not.toContain('Commentaires de l\'évaluateur :');
    expect(without.text).not.toContain('Commentaires de l\'évaluateur :');
  });

  it.each([
    ['approved', 'Approuvé', '#4CAF50'],
    ['rejected', 'Non retenu', '#ab1409'],
    ['pending_changes', 'Modifications requises', '#FF9800'],
    ['completed', 'Mis à jour', '#9C27B0'],
    ['autre', 'Mis à jour', '#2196F3'],
  ])('status %s shows the label "%s" with its colour', async (status, label, colour) => {
    await sendStatusChangeEmail(makeProject(), status);

    expect(sent().html).toContain(label);
    expect(sent().html).toContain(colour);
    expect(sent().text).toContain(`Statut: ${label}`);
  });

  it('uses a generic "Mise à jour" subject for an unknown status', async () => {
    await sendStatusChangeEmail(makeProject(), 'autre');

    expect(sent().subject).toBe('📝 Mise à jour : Mon Projet');
  });

  it('labels a completed workshop as a workshop', async () => {
    await sendStatusChangeEmail(makeWorkshop(), 'completed', true);

    expect(sent().subject).toBe('🏆 Workshop terminé : Mon Workshop');
  });

  it('describes a workshop with its instructors and links, not with project fields', async () => {
    await sendStatusChangeEmail(makeWorkshop({ instructorCount: 3 }), 'approved', true);

    expect(sent().html).toContain('Nombre d\'intervenants');
    expect(sent().html).toContain('https://slides.com/deck');
    expect(sent().html).toContain('https://github.com/user/repo');
    expect(sent().html).not.toContain('Technologies');
    expect(sent().text).toContain('- Nombre d\'intervenants: 3');
    expect(sent().tags).toContainEqual({ name: 'category', value: 'workshop_notification' });
  });

  it('omits the workshop links that are absent', async () => {
    await sendStatusChangeEmail(makeWorkshop({ links: {} }), 'approved', true);

    expect(sent().html).not.toContain('Présentation :');
  });

  it('describes an enrollment with its project, cycle and credits when approved', async () => {
    await sendStatusChangeEmail(makeEnrollment({ credits: 1.5, cycleNumber: 2 }), 'approved', false, true);

    expect(sent().subject).toBe('✅ Cycle Simulated approuvé : Projet Simulé — Cycle n°2');
    expect(sent().html).toContain('Crédits obtenus');
    expect(sent().html).toContain('1.5');
    expect(sent().text).toContain('- Crédits obtenus: 1.5');
    expect(sent().tags).toContainEqual({ name: 'category', value: 'simulated_notification' });
  });

  it('does not announce credits before the cycle is approved, nor when none were given', async () => {
    await sendStatusChangeEmail(makeEnrollment({ credits: 1.5 }), 'pending_changes', false, true);
    const pending = sent();
    mockSend.mockClear();
    await sendStatusChangeEmail(makeEnrollment({ credits: null }), 'approved', false, true);

    expect(pending.html).not.toContain('Crédits obtenus');
    expect(sent().html).not.toContain('Crédits obtenus');
  });

  it('mentions the double cycle, the defense date and a missing GitHub link', async () => {
    const enrollment = makeEnrollment({ isDoubleCycle: true, defenseDate: new Date('2026-12-18T09:00:00Z'), githubProjectLink: '' });

    await sendStatusChangeEmail(enrollment, 'approved', false, true);

    expect(sent().html).toContain('(double cycle)');
    expect(sent().html).toContain('Non renseigné');
    expect(sent().html).toContain('Date de présentation');
    expect(sent().html).toContain('18/12/2026');
    expect(sent().text).toContain('(double cycle)');
  });

  it('points the text version to the simulated page, a workshop to its dashboard', async () => {
    process.env.FRONTEND_URL = 'https://hub.example.test';
    await sendStatusChangeEmail(makeEnrollment(), 'approved', false, true);
    const simulated = sent().text;
    mockSend.mockClear();
    await sendStatusChangeEmail(makeWorkshop(), 'approved', true);
    const workshop = sent().text;
    mockSend.mockClear();
    await sendStatusChangeEmail(makeProject(), 'approved');
    const project = sent().text;
    delete process.env.FRONTEND_URL;

    expect(simulated).toContain('https://hub.example.test/simulated');
    expect(workshop).toContain('https://hub.example.test/workshops/dashboard');
    expect(project).toContain('https://hub.example.test/dashboard');
  });

  it('falls back to localhost and the placeholder sender when nothing is configured', async () => {
    const saved = { ...process.env };
    delete process.env.FRONTEND_URL;
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_DOMAIN;

    await sendStatusChangeEmail(makeProject(), 'approved');
    process.env = saved;

    expect(sent().from).toBe('Hub Projets <notifications@votredomaine.com>');
    expect(sent().html).toContain('http://localhost:3000/dashboard');
    expect(sent().headers['List-Unsubscribe']).toContain('unsubscribe@votredomaine.com');
  });

  it('uses the configured sender and unsubscribe domain', async () => {
    process.env.EMAIL_FROM = 'Hub <hub@nice-tek.eu>';
    process.env.EMAIL_DOMAIN = 'nice-tek.eu';

    await sendStatusChangeEmail(makeProject(), 'approved');
    delete process.env.EMAIL_FROM;
    delete process.env.EMAIL_DOMAIN;

    expect(sent().from).toBe('Hub <hub@nice-tek.eu>');
    expect(sent().headers).toMatchObject({ Precedence: 'bulk' });
    expect(sent().headers['List-Unsubscribe']).toContain('unsubscribe@nice-tek.eu');
  });

  it('tags the message with its status and category', async () => {
    await sendStatusChangeEmail(makeProject(), 'rejected');

    expect(sent().tags).toEqual([
      { name: 'category', value: 'project_notification' },
      { name: 'status', value: 'rejected' },
    ]);
  });

  it('returns the provider message id on success', async () => {
    const result = await sendStatusChangeEmail(makeProject(), 'approved');

    expect(result).toEqual({ success: true, messageId: 'mock-email-id' });
  });

  it('rethrows a transport failure so the job can be retried', async () => {
    mockSend.mockRejectedValueOnce(new Error('réseau coupé'));

    await expect(sendStatusChangeEmail(makeProject(), 'approved')).rejects.toThrow('réseau coupé');
  });

  it('fails loudly on a project without technologies (the workshop flag was forgotten)', async () => {
    const workshopAsProject = makeWorkshop();

    await expect(sendStatusChangeEmail(workshopAsProject, 'approved')).rejects.toThrow();
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('emailService.sendToolReportEmail', () => {
  const tool = { name: 'Oscilloscope' };
  const student = { name: 'Alice', email: 'alice@epitech.eu' };

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([[undefined], [null], [[]]])('sends nothing without admin recipients (%j)', async (admins) => {
    const result = await sendToolReportEmail(tool, { category: 'broken' }, student, admins);

    expect(result).toMatchObject({ success: false, reason: 'No recipients' });
    expect(mockSend).not.toHaveBeenCalled();
  });

  it('sends the report to every admin with the tool, student and category', async () => {
    const result = await sendToolReportEmail(tool, { category: 'broken', message: 'Écran fissuré' }, student, ['a@epitech.eu', 'b@epitech.eu']);

    const call = mockSend.mock.calls[0][0];
    expect(result).toEqual({ success: true, messageId: 'mock-email-id' });
    expect(call.to).toEqual(['a@epitech.eu', 'b@epitech.eu']);
    expect(call.subject).toBe('Signalement inventaire : Oscilloscope');
    expect(call.html).toContain('Cassé / Endommagé');
    expect(call.html).toContain('Alice (alice@epitech.eu)');
    expect(call.html).toContain('Écran fissuré');
    expect(call.text).toBe(
      ['Signalement de problème — Oscilloscope', 'Catégorie : Cassé / Endommagé', 'Étudiant : Alice (alice@epitech.eu)', 'Message : Écran fissuré', "Voir l'inventaire : http://localhost:3000/admin/inventory"].join('\n')
    );
  });

  it('leaves out the message row when the student wrote nothing', async () => {
    await sendToolReportEmail(tool, { category: 'missing' }, student, ['a@epitech.eu']);

    const call = mockSend.mock.calls[0][0];
    expect(call.html).not.toContain('>Message<');
    expect(call.text).not.toContain('Message :');
  });

  it('prints an unknown category as is', async () => {
    await sendToolReportEmail(tool, { category: 'inconnue' }, student, ['a@epitech.eu']);

    expect(mockSend.mock.calls[0][0].html).toContain('inconnue');
  });

  it('links to the admin inventory of the configured front', async () => {
    process.env.FRONTEND_URL = 'https://hub.example.test';

    await sendToolReportEmail(tool, { category: 'other' }, student, ['a@epitech.eu']);
    delete process.env.FRONTEND_URL;

    expect(mockSend.mock.calls[0][0].html).toContain('https://hub.example.test/admin/inventory');
  });

  it('throws the provider error', async () => {
    mockSend.mockResolvedValueOnce({ data: null, error: { message: 'quota dépassé' } });

    await expect(sendToolReportEmail(tool, { category: 'broken' }, student, ['a@epitech.eu'])).rejects.toMatchObject({ message: 'quota dépassé' });
  });

  it('rethrows a transport failure', async () => {
    mockSend.mockRejectedValueOnce(new Error('réseau coupé'));

    await expect(sendToolReportEmail(tool, { category: 'broken' }, student, ['a@epitech.eu'])).rejects.toThrow('réseau coupé');
  });
});

describe('emailService : lien « Voir les détails »', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    process.env.FRONTEND_URL = 'https://hub.example.test';
  });
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.FRONTEND_URL;
  });

  it.each([
    ['project', () => sendStatusChangeEmail(makeProject(), 'approved'), 'https://hub.example.test/dashboard'],
    ['workshop', () => sendStatusChangeEmail(makeWorkshop(), 'approved', true), 'https://hub.example.test/workshops/dashboard'],
    ['simulated cycle', () => sendStatusChangeEmail(makeEnrollment(), 'approved', false, true), 'https://hub.example.test/simulated'],
  ])('sends the %s html and text versions to the same page', async (_label, send, url) => {
    await send();

    const call = mockSend.mock.calls[0][0];
    expect(call.html).toContain(`href="${url}"`);
    expect(call.text).toContain(url);
  });
});
