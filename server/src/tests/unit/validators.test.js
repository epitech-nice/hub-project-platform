const express = require('express');
const request = require('supertest');
const v = require('../../middleware/validators');
const { TOOL_STATUS } = require('../../utils/constants');

// Monte une règle de validation sur une route qui répond 200 si tout est accepté
const appWith = (rules) => {
  const app = express();
  app.use(express.json());
  app.post('/', rules(), v.validate, (_req, res) => res.json({ ok: true }));
  return app;
};

const accepts = async (rules, body) => {
  const res = await request(appWith(rules)).post('/').send(body);
  expect(res.body.message).toBeUndefined();
  expect(res.status).toBe(200);
};

const rejects = async (rules, body, message) => {
  const res = await request(appWith(rules)).post('/').send(body);
  expect(res.status).toBe(400);
  expect(res.body.success).toBe(false);
  expect(res.body.message).toContain(message);
};

const project = (overrides = {}) => ({
  name: 'Mon projet',
  description: 'Une description',
  objectives: 'Des objectifs',
  links: { github: 'https://github.com/alice/repo', projectGithub: 'https://github.com/alice/project' },
  ...overrides,
});

describe('validate (réponse d\'erreur)', () => {
  it('joins every message and lists each error', async () => {
    const res = await request(appWith(v.projectValidationRules)).post('/').send({});

    expect(res.status).toBe(400);
    expect(res.body.message).toContain('Le nom du projet est requis');
    expect(res.body.message).toContain('La description est requise');
    expect(res.body.message.split(' | ').length).toBeGreaterThanOrEqual(3);
    expect(res.body.errors.length).toBe(res.body.message.split(' | ').length);
    expect(res.body.errors[0]).toHaveProperty('message');
  });

  it('lets a valid request through to the handler', async () => {
    await accepts(v.projectValidationRules, project());
  });
});

describe('projectValidationRules', () => {
  it('trims the name and refuses a blank one', async () => {
    await rejects(v.projectValidationRules, project({ name: '   ' }), 'Le nom du projet est requis');
  });

  it('accepts a name of 100 characters and refuses 101', async () => {
    await accepts(v.projectValidationRules, project({ name: 'a'.repeat(100) }));
    await rejects(v.projectValidationRules, project({ name: 'a'.repeat(101) }), '100 caractères');
  });

  it('requires a description and objectives', async () => {
    await rejects(v.projectValidationRules, project({ description: '' }), 'La description est requise');
    await rejects(v.projectValidationRules, project({ objectives: ' ' }), 'Les objectifs sont requis');
  });

  it.each([
    ['links.github', 'Le lien GitHub personnel'],
    ['links.projectGithub', 'Le lien GitHub project'],
  ])('refuses a %s that is not a GitHub https URL', async (field, message) => {
    const key = field.split('.')[1];
    for (const bad of ['http://github.com/a/b', 'https://gitlab.com/a/b', 'https://github.com/seul', 'https://evil.test/https://github.com/a/b', '']) {
      await rejects(v.projectValidationRules, project({ links: { github: 'https://github.com/a/b', projectGithub: 'https://github.com/a/b', [key]: bad } }), message);
    }
  });

  it('refuses a project without any link', async () => {
    await rejects(v.projectValidationRules, project({ links: undefined }), 'GitHub');
  });

  it('requires at least one student when studentCount is given', async () => {
    await accepts(v.projectValidationRules, project({ studentCount: 1 }));
    await rejects(v.projectValidationRules, project({ studentCount: 0 }), "au moins 1");
  });

  describe('studentEmails', () => {
    it('accepts up to 9 extra Epitech emails', async () => {
      const emails = Array.from({ length: 9 }, (_, i) => `etu${i}@epitech.eu`);
      await accepts(v.projectValidationRules, project({ studentEmails: emails }));
    });

    it('refuses a tenth member', async () => {
      const emails = Array.from({ length: 10 }, (_, i) => `etu${i}@epitech.eu`);
      await rejects(v.projectValidationRules, project({ studentEmails: emails }), '9 membres');
    });

    it('refuses a malformed email and names it', async () => {
      await rejects(v.projectValidationRules, project({ studentEmails: ['pas-un-email'] }), "L'email pas-un-email est invalide");
    });

    it('refuses an email outside the Epitech domain', async () => {
      await rejects(v.projectValidationRules, project({ studentEmails: ['alice@gmail.com'] }), '@epitech.eu');
    });

    it('refuses a lookalike domain', async () => {
      await rejects(v.projectValidationRules, project({ studentEmails: ['alice@epitech.eu.evil.test'] }), '@epitech.eu');
    });
  });

  it('caps the technologies at 20', async () => {
    await accepts(v.projectValidationRules, project({ technologies: Array(20).fill('js') }));
    await rejects(v.projectValidationRules, project({ technologies: Array(21).fill('js') }), '20');
  });
});

describe('workshopValidationRules', () => {
  const workshop = (overrides = {}) => ({
    title: 'Découverte de LaTeX',
    details: 'Un atelier pour apprendre LaTeX',
    instructorCount: 1,
    instructorEmails: [],
    links: { github: 'https://github.com/alice/repo', presentation: 'https://slides.example.test/deck', other: [] },
    ...overrides,
  });

  it('accepts a complete workshop', async () => {
    await accepts(v.workshopValidationRules, workshop());
  });

  it('requires a title, within 100 characters', async () => {
    await rejects(v.workshopValidationRules, workshop({ title: '  ' }), 'titre du workshop est requis');
    await rejects(v.workshopValidationRules, workshop({ title: 'a'.repeat(101) }), '100 caractères');
    await accepts(v.workshopValidationRules, workshop({ title: 'a'.repeat(100) }));
  });

  it('requires the details', async () => {
    await rejects(v.workshopValidationRules, workshop({ details: ' ' }), 'description du workshop est requise');
    await rejects(v.workshopValidationRules, workshop({ details: undefined }), 'description du workshop est requise');
  });

  it.each([[0], [-1], ['beaucoup'], [1.5]])('refuses an instructor count of %j', async (instructorCount) => {
    await rejects(v.workshopValidationRules, workshop({ instructorCount }), "nombre d'intervenants");
  });

  it('accepts the instructor count as a number or a numeric string (form input)', async () => {
    await accepts(v.workshopValidationRules, workshop({ instructorCount: 3 }));
    await accepts(v.workshopValidationRules, workshop({ instructorCount: '3' }));
  });

  describe('instructorEmails', () => {
    it('accepts valid emails of any domain (instructors can be external)', async () => {
      await accepts(v.workshopValidationRules, workshop({ instructorCount: 2, instructorEmails: ['bob@epitech.eu', 'externe@entreprise.fr'] }));
    });

    it('refuses an email that is malformed, empty, or not an array', async () => {
      await rejects(v.workshopValidationRules, workshop({ instructorEmails: ['pas-un-email'] }), 'pas-un-email');
      await rejects(v.workshopValidationRules, workshop({ instructorEmails: [''] }), 'invalide');
      await rejects(v.workshopValidationRules, workshop({ instructorEmails: 'bob@epitech.eu' }), 'tableau');
    });

    it('caps the list at 9 emails', async () => {
      const emails = Array.from({ length: 10 }, (_, i) => `i${i}@epitech.eu`);
      await rejects(v.workshopValidationRules, workshop({ instructorEmails: emails }), '9');
    });
  });

  describe('links', () => {
    it('requires a GitHub repository URL over https', async () => {
      for (const bad of ['', 'http://github.com/a/b', 'https://gitlab.com/a/b', 'https://github.com/seul']) {
        await rejects(v.workshopValidationRules, workshop({ links: { github: bad, presentation: 'https://slides.example.test/deck' } }), 'GitHub');
      }
      await rejects(v.workshopValidationRules, workshop({ links: undefined }), 'GitHub');
    });

    it('requires a presentation URL over http or https, and nothing else', async () => {
      for (const bad of ['', 'pas une url', 'javascript:alert(1)', 'ftp://files.example.test/deck']) {
        await rejects(v.workshopValidationRules, workshop({ links: { github: 'https://github.com/a/b', presentation: bad } }), 'présentation');
      }
      await accepts(v.workshopValidationRules, workshop({ links: { github: 'https://github.com/a/b', presentation: 'http://slides.example.test/deck' } }));
    });
  });
});

describe('toolValidationRules', () => {
  const tool = (overrides = {}) => ({ name: 'Perceuse', ...overrides });

  it('requires a name, within 100 characters', async () => {
    await rejects(v.toolValidationRules, tool({ name: '  ' }), "Le nom de l'outil est requis");
    await rejects(v.toolValidationRules, tool({ name: 'a'.repeat(101) }), '100 caractères');
    await accepts(v.toolValidationRules, tool({ name: 'a'.repeat(100) }));
  });

  it('caps the description at 500 characters', async () => {
    await accepts(v.toolValidationRules, tool({ description: 'a'.repeat(500) }));
    await rejects(v.toolValidationRules, tool({ description: 'a'.repeat(501) }), '500 caractères');
  });

  it('wants tags as an array of non-empty strings', async () => {
    await accepts(v.toolValidationRules, tool({ tags: ['a', 'b'] }));
    await rejects(v.toolValidationRules, tool({ tags: 'a' }), 'tableau');
    await rejects(v.toolValidationRules, tool({ tags: ['a', ''] }), 'non vide');
    await rejects(v.toolValidationRules, tool({ tags: ['a', 3] }), 'non vide');
  });

  it('limits the RFID to letters, digits, dashes and underscores', async () => {
    await accepts(v.toolValidationRules, tool({ rfid: 'AB-12_cd' }));
    await rejects(v.toolValidationRules, tool({ rfid: 'AB 12' }), 'RFID');
    await rejects(v.toolValidationRules, tool({ rfid: 'AB;12' }), 'RFID');
  });

  it('accepts a quantity of 0 but not a negative or fractional one', async () => {
    await accepts(v.toolValidationRules, tool({ quantity: 0, borrowedCount: 0 }));
    await rejects(v.toolValidationRules, tool({ quantity: -1 }), 'quantité');
    await rejects(v.toolValidationRules, tool({ quantity: 1.5 }), 'quantité');
    await rejects(v.toolValidationRules, tool({ borrowedCount: -1 }), 'empruntée');
  });

  it('accepts only the known statuses', async () => {
    for (const status of Object.values(TOOL_STATUS)) await accepts(v.toolValidationRules, tool({ status }));
    await rejects(v.toolValidationRules, tool({ status: 'perdu' }), 'Statut invalide');
  });
});

describe.each([
  ['bulkImportValidationRules', () => v.bulkImportValidationRules],
  ['verifyInventoryValidationRules', () => v.verifyInventoryValidationRules],
])('%s', (_name, rulesOf) => {
  it('wants a non-empty array of RFID strings', async () => {
    const rules = rulesOf();
    await accepts(rules, { rfids: ['A1', 'B2'] });
    await rejects(rules, {}, 'tableau de codes RFID');
    await rejects(rules, { rfids: [] }, 'tableau de codes RFID');
    await rejects(rules, { rfids: 'A1' }, 'tableau de codes RFID');
    await rejects(rules, { rfids: ['A1', '  '] }, 'chaîne non vide');
    await rejects(rules, { rfids: ['A1', 42] }, 'chaîne non vide');
  });
});

describe('verifyInventoryValidationRules : tags', () => {
  it('wants tags as an array when given', async () => {
    await accepts(v.verifyInventoryValidationRules, { rfids: ['A1'], tags: ['a'] });
    await rejects(v.verifyInventoryValidationRules, { rfids: ['A1'], tags: 'a' }, 'tableau de chaînes');
  });
});

describe('simulatedEnrollValidationRules', () => {
  const enroll = (overrides = {}) => ({ projectId: 'abc', githubProjectLink: 'https://github.com/alice/project', ...overrides });

  it('requires the project and a GitHub link', async () => {
    await accepts(v.simulatedEnrollValidationRules, enroll());
    await rejects(v.simulatedEnrollValidationRules, enroll({ projectId: ' ' }), 'projectId est requis');
    await rejects(v.simulatedEnrollValidationRules, enroll({ githubProjectLink: '' }), 'lien GitHub Project est requis');
  });

  it('accepts a project board or a repository, never another host or http', async () => {
    await accepts(v.simulatedEnrollValidationRules, enroll({ githubProjectLink: 'https://github.com/users/alice/projects/3' }));
    await rejects(v.simulatedEnrollValidationRules, enroll({ githubProjectLink: 'http://github.com/a/b' }), 'URL GitHub valide');
    await rejects(v.simulatedEnrollValidationRules, enroll({ githubProjectLink: 'https://gitlab.com/a/b' }), 'URL GitHub valide');
  });
});

describe('toolReportValidationRules', () => {
  it('accepts the five categories only', async () => {
    for (const category of ['broken', 'missing', 'incomplete', 'defective', 'other']) {
      await accepts(v.toolReportValidationRules, { category });
    }
    await rejects(v.toolReportValidationRules, { category: 'volé' }, 'Catégorie invalide');
    await rejects(v.toolReportValidationRules, {}, 'La catégorie est requise');
  });

  it('caps the message at 100 characters and wants a string', async () => {
    await accepts(v.toolReportValidationRules, { category: 'broken', message: 'a'.repeat(100) });
    await rejects(v.toolReportValidationRules, { category: 'broken', message: 'a'.repeat(101) }, '100 caractères');
    await rejects(v.toolReportValidationRules, { category: 'broken', message: 12 }, 'chaîne');
  });
});

describe('resolveReportValidationRules', () => {
  it('caps the resolution comment at 500 characters and wants a string', async () => {
    await accepts(v.resolveReportValidationRules, {});
    await accepts(v.resolveReportValidationRules, { resolveMessage: 'a'.repeat(500) });
    await rejects(v.resolveReportValidationRules, { resolveMessage: 'a'.repeat(501) }, '500 caractères');
    await rejects(v.resolveReportValidationRules, { resolveMessage: 12 }, 'chaîne');
  });
});
