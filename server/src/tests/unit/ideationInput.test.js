const {
  queryString,
  queryBool,
  parsePagination,
  parseTitle,
  parseDescription,
  parseLabel,
} = require('../../utils/ideationInput');

const messageOf = (fn) => {
  try {
    fn();
  } catch (err) {
    return { message: err.message, status: err.statusCode };
  }
  return null;
};

describe('queryString / queryBool', () => {
  it('queryString laisse passer une chaîne ou undefined, refuse le reste', () => {
    expect(queryString('abc', 'q')).toBe('abc');
    expect(queryString(undefined, 'q')).toBeUndefined();
    expect(messageOf(() => queryString(['a'], 'q'))).toEqual({ message: 'Paramètre invalide : q', status: 400 });
    expect(messageOf(() => queryString({ $gt: '' }, 'q'))).toEqual({ message: 'Paramètre invalide : q', status: 400 });
  });

  it('queryBool accepte seulement "true" et "false"', () => {
    expect(queryBool('true', 'hasDeck')).toBe(true);
    expect(queryBool('false', 'hasDeck')).toBe(false);
    expect(queryBool(undefined, 'hasDeck')).toBeUndefined();
    expect(messageOf(() => queryBool('1', 'hasDeck'))).toEqual({ message: 'Paramètre invalide : hasDeck', status: 400 });
  });
});

describe('parsePagination', () => {
  const opts = { defaultLimit: 24, maxLimit: 50 };

  it('valeurs par défaut quand limit et page sont absents ou non numériques', () => {
    expect(parsePagination({}, opts)).toEqual({ limit: 24, page: 1 });
    expect(parsePagination({ limit: 'abc', page: 'x' }, opts)).toEqual({ limit: 24, page: 1 });
  });

  it('borne limit entre 1 et le maximum, et page entre 1 et 10000', () => {
    expect(parsePagination({ limit: '0', page: '0' }, opts)).toEqual({ limit: 1, page: 1 });
    expect(parsePagination({ limit: '-5', page: '-5' }, opts)).toEqual({ limit: 1, page: 1 });
    expect(parsePagination({ limit: '999', page: '99999' }, opts)).toEqual({ limit: 50, page: 10000 });
    expect(parsePagination({ limit: '10', page: '3' }, opts)).toEqual({ limit: 10, page: 3 });
  });

  it('refuse un limit ou un page qui n\'est pas une chaîne', () => {
    expect(messageOf(() => parsePagination({ limit: ['1'] }, opts))).toEqual({ message: 'Paramètre invalide : limit', status: 400 });
    expect(messageOf(() => parsePagination({ page: { a: 1 } }, opts))).toEqual({ message: 'Paramètre invalide : page', status: 400 });
  });
});

describe('parseTitle', () => {
  it('renvoie le titre sans espaces autour', () => {
    expect(parseTitle('  Mon idée  ')).toBe('Mon idée');
  });

  it('refuse un titre absent, vide ou qui n\'est pas une chaîne', () => {
    for (const bad of [undefined, null, '', '   ', 42, ['a']]) {
      expect(messageOf(() => parseTitle(bad))).toEqual({ message: 'Le titre est requis', status: 400 });
    }
  });

  it('compte les caractères visibles : 80 emoji passent, 81 non', () => {
    expect(parseTitle('😀'.repeat(80))).toBe('😀'.repeat(80));
    expect(messageOf(() => parseTitle('😀'.repeat(81)))).toEqual({
      message: 'Le titre ne doit pas dépasser 80 caractères',
      status: 400,
    });
  });
});

describe('parseDescription', () => {
  it('renvoie la description sans espaces autour, 50 mots au plus', () => {
    const fifty = Array(50).fill('mot').join(' ');
    expect(parseDescription(`  ${fifty}  `)).toBe(fifty);
    expect(messageOf(() => parseDescription(`${fifty} mot`))).toEqual({
      message: 'La description ne doit pas dépasser 50 mots',
      status: 400,
    });
  });

  it('refuse une description absente, vide ou qui n\'est pas une chaîne', () => {
    for (const bad of [undefined, null, '', '  ', 7]) {
      expect(messageOf(() => parseDescription(bad))).toEqual({ message: 'La description est requise', status: 400 });
    }
  });
});

describe('parseLabel', () => {
  it('renvoie le libellé sans espaces autour, 80 caractères au plus', () => {
    expect(parseLabel('  Maquette  ')).toBe('Maquette');
    expect(parseLabel('a'.repeat(80))).toBe('a'.repeat(80));
    expect(messageOf(() => parseLabel('a'.repeat(81)))).toEqual({
      message: 'Le libellé ne doit pas dépasser 80 caractères',
      status: 400,
    });
  });

  it('refuse un libellé absent, vide ou qui n\'est pas une chaîne', () => {
    for (const bad of [undefined, '', '   ', 3]) {
      expect(messageOf(() => parseLabel(bad))).toEqual({ message: 'Le libellé est requis', status: 400 });
    }
  });
});
