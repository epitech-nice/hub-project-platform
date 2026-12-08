const { check, validationResult } = require('express-validator');
const { TOOL_STATUS } = require('../utils/constants');

// Validateur pour la création et la mise à jour des projets
exports.projectValidationRules = () => {
  return [
    check('name')
      .trim()
      .notEmpty().withMessage('Le nom du projet est requis')
      .isLength({ max: 100 }).withMessage('Le nom du projet ne doit pas dépasser 100 caractères'),

    check('description')
      .trim()
      .notEmpty().withMessage('La description est requise'),

    check('objectives')
      .trim()
      .notEmpty().withMessage('Les objectifs sont requis'),

    // validation basique des URLs GitHub
    check('links.github')
      .matches(/^https:\/\/github\.com\/[\w-]+\/[\w-]+.*$/)
      .withMessage('Le lien GitHub personnel doit être une URL GitHub valide'),

    check('links.projectGithub')
      .matches(/^https:\/\/github\.com\/[\w-]+\/[\w-]+.*$/)
      .withMessage('Le lien GitHub project doit être une URL GitHub valide'),

    check('studentCount')
      .optional()
      .isInt({ min: 1 }).withMessage('Le nombre d\'étudiants doit être au moins 1'),

    // Si des emails étudiants sont fournis, vérifier qu'ils sont valides et du bon domaine
    check('studentEmails')
      .optional()
      .isArray({ max: 9 }).withMessage('Le groupe ne peut pas dépasser 9 membres supplémentaires')
      .custom((emails) => {
        if (!emails) return true;
        for (const email of emails) {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error(`L'email ${email} est invalide`);
          }
          if (!email.endsWith('@epitech.eu')) {
            throw new Error(`L'email ${email} doit être un email Epitech (@epitech.eu)`);
          }
        }
        return true;
      }),

    check('technologies')
      .optional()
      .isArray({ max: 20 }).withMessage('Le nombre de technologies ne peut pas dépasser 20'),
  ];
};

// Middleware de validation générique pour intercepter les erreurs
exports.validate = (req, res, next) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return next();
  }

  const extractedErrors = errors.array().map(err => ({
    field: err.path,
    message: err.msg
  }));

  // Message lisible résumant toutes les erreurs de validation
  const readableMessage = extractedErrors
    .map(e => e.message)
    .join(' | ');

  return res.status(400).json({
    success: false,
    message: readableMessage,
    errors: extractedErrors
  });
};

// Validateur pour la création et la mise à jour des Workshops (même corps complet dans les deux cas)
exports.workshopValidationRules = () => {
  return [
    check('title')
      .trim()
      .notEmpty().withMessage('Le titre du workshop est requis')
      .isLength({ max: 100 }).withMessage('Le titre ne doit pas dépasser 100 caractères'),

    check('details')
      .trim()
      .notEmpty().withMessage('La description du workshop est requise'),

    check('instructorCount')
      .isInt({ min: 1 }).withMessage("Le nombre d'intervenants doit être un entier d'au moins 1"),

    // Les intervenants peuvent être extérieurs à l'école : on vérifie le format, pas le domaine
    check('instructorEmails')
      .optional()
      .isArray({ max: 9 }).withMessage("Le workshop ne peut pas avoir plus de 9 intervenants supplémentaires (tableau d'e-mails attendu)")
      .custom((emails) => {
        for (const email of emails) {
          if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw new Error(`L'email ${email} est invalide`);
          }
        }
        return true;
      }),

    check('links.github')
      .matches(/^https:\/\/github\.com\/[\w-]+\/[\w-]+\/?$/)
      .withMessage('Le lien GitHub doit être au format https://github.com/username/repo'),

    check('links.presentation')
      .isURL({ protocols: ['http', 'https'], require_protocol: true })
      .withMessage('Le lien de la présentation doit être une URL http ou https valide'),
  ];
};

// Validateur pour la création et la mise à jour des outils (inventaire)
exports.toolValidationRules = () => {
  return [
    check('name')
      .trim()
      .notEmpty().withMessage("Le nom de l'outil est requis")
      .isLength({ max: 100 }).withMessage('Le nom ne peut pas dépasser 100 caractères'),

    check('description')
      .optional({ nullable: true, checkFalsy: true })
      .trim()
      .isLength({ max: 500 }).withMessage('La description ne peut pas dépasser 500 caractères'),

    check('tags')
      .optional()
      .isArray().withMessage('Les tags doivent être un tableau')
      .custom((tags) => {
        if (!Array.isArray(tags)) return true;
        for (const tag of tags) {
          if (typeof tag !== 'string' || !tag.trim()) {
            throw new Error('Chaque tag doit être une chaîne de caractères non vide');
          }
        }
        return true;
      }),

    check('rfid')
      .optional({ nullable: true, checkFalsy: true })
      .trim()
      .matches(/^[A-Za-z0-9\-_]+$/).withMessage('Le code RFID ne doit contenir que des caractères alphanumériques, tirets ou underscores'),

    check('quantity')
      .optional({ nullable: true, checkFalsy: true })
      .isInt({ min: 0 }).withMessage('La quantité doit être un entier positif ou nul'),

    check('borrowedCount')
      .optional({ nullable: true, checkFalsy: true })
      .isInt({ min: 0 }).withMessage('La quantité empruntée doit être un entier positif ou nul'),

    check('status')
      .optional({ nullable: true, checkFalsy: true })
      .isIn(Object.values(TOOL_STATUS))
      .withMessage(`Statut invalide. Valeurs acceptées : ${Object.values(TOOL_STATUS).join(', ')}`),
  ];
};

// Validateur pour l'import RFID en lot
exports.bulkImportValidationRules = () => {
  return [
    check('rfids')
      .isArray({ min: 1 }).withMessage('Un tableau de codes RFID est requis')
      .custom((rfids) => {
        if (!Array.isArray(rfids)) return true;
        for (const rfid of rfids) {
          if (typeof rfid !== 'string' || !rfid.trim()) {
            throw new Error('Chaque code RFID doit être une chaîne non vide');
          }
        }
        return true;
      }),
  ];
};

// Validateur pour la vérification d'inventaire
exports.verifyInventoryValidationRules = () => [
  check('rfids')
    .isArray({ min: 1 }).withMessage('Un tableau de codes RFID est requis')
    .custom((rfids) => {
      if (!Array.isArray(rfids)) return true;
      for (const rfid of rfids) {
        if (typeof rfid !== 'string' || !rfid.trim()) {
          throw new Error('Chaque code RFID doit être une chaîne non vide');
        }
      }
      return true;
    }),
  check('tags')
    .optional()
    .isArray().withMessage('tags doit être un tableau de chaînes'),
];

// Validateur pour les Enrollments Simulated
exports.simulatedEnrollValidationRules = () => {
  return [
    check('projectId')
      .trim()
      .notEmpty().withMessage('Le projectId est requis'),

    check('githubProjectLink')
      .trim()
      .notEmpty().withMessage('Le lien GitHub Project est requis')
      .matches(/^https:\/\/github\.com\/.*$/)
      .withMessage('Le lien GitHub doit être une URL GitHub valide (projet ou repository)')
  ];
};

// Validateur pour la création d'un signalement
exports.toolReportValidationRules = () => [
  check('category')
    .notEmpty().withMessage('La catégorie est requise')
    .isIn(['broken', 'missing', 'incomplete', 'defective', 'other'])
    .withMessage('Catégorie invalide'),
  check('message')
    .optional()
    .isString().withMessage('Le message doit être une chaîne')
    .isLength({ max: 100 }).withMessage('Le message ne peut pas dépasser 100 caractères'),
];

// Validateur pour la résolution d'un signalement
exports.resolveReportValidationRules = () => [
  check('resolveMessage')
    .optional()
    .isString().withMessage('Le commentaire doit être une chaîne')
    .isLength({ max: 500 }).withMessage('Le commentaire ne peut pas dépasser 500 caractères'),
];
