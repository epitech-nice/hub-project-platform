import {
  normalizeHashtag, countWords, charLength, checkFile, FILE_RULES,
  validateLinkUrl, safeHttpsHref, linkDomain, knownService,
  deadlineCutoff, isDeadlinePassed, isIdeaUnlocked, isIdeaLocked, formatDeadline, formatDate, formatBytes,
  errorText, withCreatorFlag,
} from './ideation';

describe('normalizeHashtag', () => {
  it.each([
    ['Tech', 'tech'],
    ['#IA', 'ia'],
    ['  #Dév-Ops  ', 'dév-ops'],
    ['snake_case', 'snake_case'],
    ['日本語', '日本語'],
    ['a'.repeat(30), 'a'.repeat(30)],
  ])('keeps %p as %p', (raw, expected) => {
    expect(normalizeHashtag(raw)).toBe(expected);
  });

  it.each([[''], ['   '], ['#'], ['deux mots'], ['a'.repeat(31)], ['a/b'], ['<b>'], [42], [null], [undefined]])('rejects %p', (raw) => {
    expect(normalizeHashtag(raw)).toBeNull();
  });
});

describe('countWords / charLength', () => {
  it('counts words split on any whitespace', () => {
    expect(countWords('un deux   trois\nquatre\t cinq')).toBe(5);
    expect(countWords('  ')).toBe(0);
    expect(countWords('')).toBe(0);
    expect(countWords(null)).toBe(0);
    expect(countWords(12)).toBe(0);
  });

  it('counts visible characters, an emoji being one', () => {
    expect(charLength('abc')).toBe(3);
    expect(charLength('a😀b')).toBe(3);
    expect(charLength(null)).toBe(0);
    expect(charLength(undefined)).toBe(0);
  });
});

describe('checkFile', () => {
  const file = (name, size = 10) => ({ name, size });

  it('accepts the allowed extensions, whatever their case', () => {
    expect(checkFile(file('logo.PNG'), 'logo')).toBeNull();
    expect(checkFile(file('logo.svg'), 'logo')).toBeNull();
    expect(checkFile(file('Deck.PDF'), 'deck')).toBeNull();
    expect(checkFile(file('deck.pptx'), 'deck')).toBeNull();
  });

  it('refuses another extension, a double extension ending badly, or no extension, naming the allowed formats', () => {
    for (const name of ['logo.gif', 'deck.docx', 'archive.pdf.exe', 'noext']) {
      expect(checkFile(file(name), name.startsWith('logo') ? 'logo' : 'deck')).toMatch(/Format non accepté/);
    }
    expect(checkFile(file('x.gif'), 'logo')).toContain(FILE_RULES.logo.label);
  });

  it('accepts a file exactly at the size limit and refuses one byte more', () => {
    expect(checkFile(file('l.png', FILE_RULES.logo.maxSize), 'logo')).toBeNull();
    expect(checkFile(file('l.png', FILE_RULES.logo.maxSize + 1), 'logo')).toBe('Fichier trop volumineux (2 Mo maximum).');
    expect(checkFile(file('d.pdf', FILE_RULES.deck.maxSize + 1), 'deck')).toBe('Fichier trop volumineux (20 Mo maximum).');
  });

  it('does not judge without a file or with an unknown kind', () => {
    expect(checkFile(null, 'logo')).toBeNull();
    expect(checkFile(file('x.exe'), 'inconnu')).toBeNull();
  });
});

describe('validateLinkUrl', () => {
  it('accepts a public https link and returns the normalized URL', () => {
    expect(validateLinkUrl('  https://docs.google.com/presentation/d/1  ')).toEqual({ ok: true, url: 'https://docs.google.com/presentation/d/1' });
  });

  it.each([
    ['empty', '', 'Lien invalide'],
    ['blank', '   ', 'Lien invalide'],
    ['not a string', 42, 'Lien invalide'],
    ['not a URL', 'pas une url', 'Lien invalide'],
    ['too long', `https://example.com/${'a'.repeat(2048)}`, 'Lien trop long'],
    ['http', 'http://example.com', 'https://'],
    ['javascript', 'javascript:alert(1)', 'https://'],
    ['credentials', 'https://user:pass@example.com', 'identifiants'],
    ['an IPv4 host', 'https://192.168.1.10/x', 'non autorisé'],
    ['an IPv6 host', 'https://[::1]/x', 'non autorisé'],
    ['localhost', 'https://localhost/x', 'non autorisé'],
    ['a host without a dot', 'https://intranet/x', 'non autorisé'],
  ])('refuses %s', (_label, raw, errorPart) => {
    const result = validateLinkUrl(raw);
    expect(result.ok).toBe(false);
    expect(result.error).toContain(errorPart);
  });
});

describe('safeHttpsHref / linkDomain / knownService', () => {
  it('only renders an https URL it can parse', () => {
    expect(safeHttpsHref('https://example.com/a b')).toBe('https://example.com/a%20b');
    for (const bad of ['http://example.com', 'javascript:alert(1)', 'https://', '', null, 42, 'HTTPS://example.com']) {
      expect(safeHttpsHref(bad)).toBeNull();
    }
  });

  it('extracts the domain without www, or null', () => {
    expect(linkDomain('https://www.canva.com/design/x')).toBe('canva.com');
    expect(linkDomain('https://sub.example.com')).toBe('sub.example.com');
    expect(linkDomain('pas une url')).toBeNull();
  });

  it.each([
    ['drive.google.com', 'Drive'],
    ['docs.google.com', 'Drive'],
    ['1drv.ms', 'OneDrive'],
    ['contoso.sharepoint.com', 'OneDrive'],
    ['www.canva.com', 'Canva'],
    ['notion.so', 'Notion'],
    ['team.notion.site', 'Notion'],
    ['figma.com', 'Figma'],
    ['github.com', 'GitHub'],
    ['example.com', null],
    ['notgithub.com', null],
    ['github.com.evil.test', null],
    [null, null],
  ])('labels %p as %p', (domain, label) => {
    expect(knownService(domain)).toBe(label);
  });
});

describe('deadlines (calendar day in Europe/Paris, cutoff = next midnight)', () => {
  it.each([
    ['winter (UTC+1)', '2026-12-10', '2026-12-10T23:00:00.000Z'],
    ['summer (UTC+2)', '2026-07-14', '2026-07-14T22:00:00.000Z'],
    ['the eve of the spring change', '2026-03-28', '2026-03-28T23:00:00.000Z'],
    ['the day of the spring change', '2026-03-29', '2026-03-29T22:00:00.000Z'],
    ['the eve of the autumn change', '2026-10-24', '2026-10-24T22:00:00.000Z'],
    ['the day of the autumn change', '2026-10-25', '2026-10-25T23:00:00.000Z'],
    ['the end of a year', '2026-12-31', '2026-12-31T23:00:00.000Z'],
  ])('cutoff for %s', (_label, day, expected) => {
    expect(deadlineCutoff(day).toISOString()).toBe(expected);
  });

  it.each([[null], [undefined], [''], ['2026-1-5'], ['10/12/2026'], [20261210], ['2026-12-10T00:00']])('has no cutoff for %p', (value) => {
    expect(deadlineCutoff(value)).toBeNull();
  });

  it('is open until the stroke of midnight in Paris, then passed', () => {
    expect(isDeadlinePassed('2026-12-10', new Date('2026-12-10T22:59:59.999Z'))).toBe(false);
    expect(isDeadlinePassed('2026-12-10', new Date('2026-12-10T23:00:00.000Z'))).toBe(true);
    expect(isDeadlinePassed('2026-07-14', new Date('2026-07-14T21:59:59.999Z'))).toBe(false);
    expect(isDeadlinePassed('2026-07-14', new Date('2026-07-14T22:00:00.000Z'))).toBe(true);
  });

  it('never passes without a valid deadline', () => {
    expect(isDeadlinePassed(null, new Date('2030-01-01'))).toBe(false);
    expect(isDeadlinePassed('nope', new Date('2030-01-01'))).toBe(false);
  });
});

describe('unlock and lock', () => {
  const now = new Date('2026-12-11T10:00:00.000Z');
  const passed = '2026-12-01';
  const open = '2026-12-31';

  it('unlocks while unlockedUntil is in the future only', () => {
    expect(isIdeaUnlocked({ unlockedUntil: '2026-12-11T10:00:01.000Z' }, now)).toBe(true);
    expect(isIdeaUnlocked({ unlockedUntil: '2026-12-11T10:00:00.000Z' }, now)).toBe(false);
    expect(isIdeaUnlocked({ unlockedUntil: null }, now)).toBe(false);
    expect(isIdeaUnlocked({}, now)).toBe(false);
    expect(isIdeaUnlocked(null, now)).toBe(false);
  });

  it('locks editing only after the deadline and without a staff unlock', () => {
    expect(isIdeaLocked(passed, {}, now)).toBe(true);
    expect(isIdeaLocked(passed, { unlockedUntil: '2026-12-12T00:00:00.000Z' }, now)).toBe(false);
    expect(isIdeaLocked(open, {}, now)).toBe(false);
    expect(isIdeaLocked(null, {}, now)).toBe(false);
  });
});

describe('formatting', () => {
  it('writes a deadline as a French calendar date with no time zone shift', () => {
    expect(formatDeadline('2027-03-12')).toBe('vendredi 12 mars 2027');
    expect(formatDeadline('2026-12-31')).toBe('jeudi 31 décembre 2026');
    expect(formatDeadline('12/03/2027')).toBeNull();
    expect(formatDeadline(null)).toBeNull();
  });

  it('formats a date in the local time of the user, optionally with the time, and returns an empty string when it cannot', () => {
    // Midi local : le jour affiché est le même dans tous les fuseaux
    const noon = new Date(2026, 11, 10, 12, 30);

    expect(formatDate(noon)).toMatch(/10 déc\.? 2026/);
    expect(formatDate(noon, true)).toMatch(/12:30/);
    expect(formatDate(noon)).not.toMatch(/\d{2}:\d{2}/);
    for (const bad of [null, undefined, '', 'pas une date']) expect(formatDate(bad)).toBe('');
  });

  it.each([
    [0, '0 o'],
    [1023, '1023 o'],
    [1024, '1 Ko'],
    [1536, '2 Ko'],
    [1024 * 1024 - 1, '1024 Ko'],
    [1024 * 1024, '1,0 Mo'],
    [5.5 * 1024 * 1024, '5,5 Mo'],
    [-1, ''],
    ['12', ''],
    [null, ''],
  ])('formats %p bytes as %p', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected);
  });
});

describe('errorText', () => {
  it('uses the fallback without an error and the message when there are no details', () => {
    expect(errorText(null)).toBe('Une erreur est survenue');
    expect(errorText(undefined, 'Oups')).toBe('Oups');
    expect(errorText({})).toBe('Une erreur est survenue');
    expect(errorText(new Error('Titre requis'))).toBe('Titre requis');
  });

  it('appends the validation details whatever their shape, ignoring unreadable ones', () => {
    const err = {
      message: 'Données invalides',
      errors: ['Titre requis', { msg: 'Lien invalide' }, { message: 'Trop long' }, { champ: 'Valeur interdite' }, 42, null],
    };

    expect(errorText(err)).toBe('Données invalides : Titre requis, Lien invalide, Trop long, Valeur interdite');
  });

  it('ignores an errors field that is not an array', () => {
    expect(errorText({ message: 'Erreur', errors: 'x' })).toBe('Erreur');
  });
});

describe('withCreatorFlag', () => {
  const members = [
    { userId: 'u3', name: 'Cara', status: 'pending' },
    { userId: 'u2', name: 'Bob', status: 'accepted' },
    { userId: 'u1', name: 'Alice', status: 'accepted' },
  ];

  it('puts the creator first (found by userId), then the accepted, then the pending', () => {
    const result = withCreatorFlag({ creator: { userId: 'u1', name: 'Alice' }, members });

    expect(result.map((m) => m.name)).toEqual(['Alice', 'Bob', 'Cara']);
    expect(result.map((m) => m.isCreator)).toEqual([true, false, false]);
  });

  it('compares user ids as strings', () => {
    const result = withCreatorFlag({ creator: { userId: 1 }, members: [{ userId: '1', name: 'A', status: 'accepted' }] });

    expect(result[0].isCreator).toBe(true);
  });

  it('falls back to the creator name for an accepted member when the ids are hidden', () => {
    const hidden = [
      { name: 'Cara', status: 'pending' },
      { name: 'Alice', status: 'pending' },
      { name: 'Alice', status: 'accepted' },
      { name: 'Bob', status: 'accepted' },
    ];

    const result = withCreatorFlag({ creator: { name: 'Alice' }, members: hidden });

    expect(result.filter((m) => m.isCreator).map((m) => `${m.name}/${m.status}`)).toEqual(['Alice/accepted']);
    expect(result[0].name).toBe('Alice');
  });

  it('does not mutate the members and tolerates a missing idea or members', () => {
    const before = JSON.stringify(members);

    withCreatorFlag({ creator: { userId: 'u1' }, members });

    expect(JSON.stringify(members)).toBe(before);
    expect(withCreatorFlag(null)).toEqual([]);
    expect(withCreatorFlag({})).toEqual([]);
  });
});
