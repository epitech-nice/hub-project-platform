// server/src/utils/ideationInput.js
// Lecture et validation des entrées de l'API d'idéation (query et body), partagées par les contrôleurs.
const ErrorResponse = require('./errorResponse');
const { countWords } = require('./ideation');

const TITLE_MAX = 80;
const LABEL_MAX = 80;
const DESCRIPTION_MAX_WORDS = 50;
const MAX_PAGE = 10000;

// Valeur de query/body : chaîne uniquement (objets et tableaux refusés, jamais transmis à Mongo)
const queryString = (value, name) => {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new ErrorResponse(`Paramètre invalide : ${name}`, 400);
  return value;
};

// 'true' / 'false' uniquement
const queryBool = (value, name) => {
  const v = queryString(value, name);
  if (v === undefined) return undefined;
  if (v !== 'true' && v !== 'false') throw new ErrorResponse(`Paramètre invalide : ${name}`, 400);
  return v === 'true';
};

// limit et page de la query, bornés ; une valeur absente ou non numérique donne la valeur par défaut
const parsePagination = (query, { defaultLimit, maxLimit }) => {
  const limitParam = parseInt(queryString(query.limit, 'limit'), 10);
  const pageParam = parseInt(queryString(query.page, 'page'), 10);
  return {
    limit: Number.isNaN(limitParam) ? defaultLimit : Math.min(Math.max(limitParam, 1), maxLimit),
    page: Number.isNaN(pageParam) ? 1 : Math.min(Math.max(pageParam, 1), MAX_PAGE),
  };
};

// Titre d'idée : requis, 80 caractères visibles au plus ; renvoie le titre sans espaces autour
const parseTitle = (title) => {
  if (typeof title !== 'string' || !title.trim()) {
    throw new ErrorResponse('Le titre est requis', 400);
  }
  const clean = title.trim();
  if ([...clean].length > TITLE_MAX) {
    throw new ErrorResponse(`Le titre ne doit pas dépasser ${TITLE_MAX} caractères`, 400);
  }
  return clean;
};

// Description d'idée : requise, 50 mots au plus
const parseDescription = (description) => {
  if (typeof description !== 'string' || !description.trim()) {
    throw new ErrorResponse('La description est requise', 400);
  }
  if (countWords(description) > DESCRIPTION_MAX_WORDS) {
    throw new ErrorResponse(`La description ne doit pas dépasser ${DESCRIPTION_MAX_WORDS} mots`, 400);
  }
  return description.trim();
};

// Libellé d'un lien : requis, 80 caractères visibles au plus
const parseLabel = (label) => {
  if (typeof label !== 'string' || !label.trim()) {
    throw new ErrorResponse('Le libellé est requis', 400);
  }
  const clean = label.trim();
  if ([...clean].length > LABEL_MAX) {
    throw new ErrorResponse(`Le libellé ne doit pas dépasser ${LABEL_MAX} caractères`, 400);
  }
  return clean;
};

module.exports = {
  queryString,
  queryBool,
  parsePagination,
  parseTitle,
  parseDescription,
  parseLabel,
};
