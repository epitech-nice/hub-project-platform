// server/src/controllers/ideation/adminController.js
// Tableau de suivi staff, modération, déblocage et date limite (export et purge : fichiers voisins).
const fs = require('fs');
const asyncHandler = require('../../middleware/asyncHandler');
const ErrorResponse = require('../../utils/errorResponse');
const Idea = require('../../models/Idea');
const IdeationSettings = require('../../models/IdeationSettings');
const { escapeRegex } = require('../../utils/ideation');
const {
  queryString,
  queryBool,
  parsePagination,
  parseTitle,
  parseDescription,
  parseLabel,
} = require('../../utils/ideationInput');
const { storageDirFor } = require('../../utils/fileSignature');
const { resolveStoredPath } = require('../../utils/ideaStorage');
const { toDetail } = require('./serializers');

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// Un id d'idée ou de lien doit être un ObjectId canonique (24 hex), sinon 404
const OBJECT_ID = /^[a-f0-9]{24}$/i;
const assertId = (value, message) => {
  if (typeof value !== 'string' || !OBJECT_ID.test(value)) throw new ErrorResponse(message, 404);
};
const ideaNotFound = () => new ErrorResponse('Idée introuvable', 404);

// Hôtes des liens (URL déjà normalisées à l'écriture), sans doublon
const domainsOf = (links) => {
  const out = [];
  for (const l of links) {
    try {
      const host = new URL(l.url).hostname;
      if (host && !out.includes(host)) out.push(host);
    } catch (e) {
      // URL illisible en base : ignorée
    }
  }
  return out;
};

const toRow = (idea) => ({
  _id: idea._id,
  title: idea.title,
  creator: { name: idea.creator.name, email: idea.creator.email },
  memberCount: idea.acceptedCount(),
  incomplete: idea.isIncomplete(),
  hasDeck: idea.deck.versions.length > 0,
  linkCount: idea.day2Links.length,
  linkDomains: domainsOf(idea.day2Links),
  hidden: Boolean(idea.hidden),
  lastActivityAt: idea.lastActivityAt || idea.updatedAt || idea.createdAt,
});

// Supprime les fichiers listés. Chemin reconstruit depuis l'_id de l'idée ; un nom stocké
// qui sortirait du dossier est ignoré, un fichier absent aussi.
const removeStoredFiles = async (ideaId, versions) => {
  for (const v of versions || []) {
    const full = resolveStoredPath(ideaId, v.storedName);
    if (!full) continue;
    try {
      await fs.promises.unlink(full);
    } catch (e) {
      // déjà absent
    }
  }
};

// GET /api/ideas/admin : tableau de suivi
exports.listAdmin = asyncHandler(async (req, res) => {
  const q = queryString(req.query.q, 'q');
  const hasDeck = queryBool(req.query.hasDeck, 'hasDeck');
  const hasLinks = queryBool(req.query.hasLinks, 'hasLinks');
  const { limit, page } = parsePagination(req.query, { defaultLimit: DEFAULT_LIMIT, maxLimit: MAX_LIMIT });

  const filter = {};
  if (hasDeck !== undefined) filter['deck.versions.0'] = { $exists: hasDeck };
  if (hasLinks !== undefined) filter['day2Links.0'] = { $exists: hasLinks };
  if (q && q.trim()) {
    const rx = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [{ title: rx }, { 'members.name': rx }, { 'members.email': rx }];
  }

  const [ideas, total] = await Promise.all([
    Idea.find(filter)
      .sort({ lastActivityAt: -1, updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Idea.countDocuments(filter),
  ]);

  res.json({ success: true, data: ideas.map(toRow), total, page, limit });
});

// PUT /api/ideas/admin/deadline : { deadlineDate: 'YYYY-MM-DD' | null }
exports.setDeadline = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const { deadlineDate } = body;
  if (deadlineDate !== null && typeof deadlineDate !== 'string') {
    throw new ErrorResponse('Date limite invalide (YYYY-MM-DD ou null)', 400);
  }

  await IdeationSettings.getSingleton();
  let settings;
  try {
    // Le validateur du modèle (date calendaire réelle) s'applique
    settings = await IdeationSettings.findOneAndUpdate(
      { key: 'singleton' },
      { $set: { deadlineDate } },
      { new: true, runValidators: true }
    );
  } catch (err) {
    if (err.name === 'ValidationError') {
      throw new ErrorResponse('Date limite invalide (YYYY-MM-DD, date réelle)', 400);
    }
    throw err;
  }
  res.json({ success: true, data: { deadlineDate: settings.deadlineDate || null } });
});

// PATCH /api/ideas/admin/:id/hide : { hidden: boolean }
exports.hideIdea = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  const { hidden } = req.body || {};
  if (typeof hidden !== 'boolean') throw new ErrorResponse('hidden doit être un booléen', 400);

  const updated = await Idea.findOneAndUpdate({ _id: req.params.id }, { $set: { hidden } }, { new: true });
  if (!updated) throw ideaNotFound();
  res.json({ success: true, data: toDetail(updated, req.user) });
});

// PATCH /api/ideas/admin/:id/unlock : { until: date ISO | null }
exports.unlockIdea = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  const { until } = req.body || {};

  let update;
  if (until === null) {
    update = { $unset: { unlockedUntil: 1 } };
  } else {
    if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(until)) {
      throw new ErrorResponse('Date de déblocage invalide', 400);
    }
    const date = new Date(until);
    if (Number.isNaN(date.getTime())) throw new ErrorResponse('Date de déblocage invalide', 400);
    if (date <= new Date()) throw new ErrorResponse('La date de déblocage doit être dans le futur', 400);
    update = { $set: { unlockedUntil: date } };
  }

  const updated = await Idea.findOneAndUpdate({ _id: req.params.id }, update, { new: true });
  if (!updated) throw ideaNotFound();
  res.json({ success: true, data: toDetail(updated, req.user) });
});

// DELETE /api/ideas/admin/:id : document puis dossier de stockage
exports.deleteIdea = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  const idea = await Idea.findOneAndDelete({ _id: req.params.id });
  if (!idea) throw ideaNotFound();

  // Dossier reconstruit depuis l'_id du document, jamais depuis l'URL
  await fs.promises.rm(storageDirFor(idea._id.toString()), { recursive: true, force: true });
  res.json({ success: true });
});

// PUT /api/ideas/admin/:id : titre et/ou description (mêmes règles que côté étudiant)
exports.moderateIdea = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  const { title, description } = req.body || {};
  const set = {};

  if (title === undefined && description === undefined) {
    throw new ErrorResponse('Titre ou description requis', 400);
  }
  if (title !== undefined) set.title = parseTitle(title);
  if (description !== undefined) set.description = parseDescription(description);
  set.lastActivityAt = new Date();

  let updated;
  try {
    updated = await Idea.findOneAndUpdate({ _id: req.params.id }, { $set: set }, { new: true, runValidators: true });
  } catch (err) {
    // Le plafond du modèle compte en unités UTF-16 : plus strict que la règle en caractères
    if (err.name === 'ValidationError') throw new ErrorResponse('Titre ou description invalide', 400);
    throw err;
  }
  if (!updated) throw ideaNotFound();
  res.json({ success: true, data: toDetail(updated, req.user) });
});

// DELETE /api/ideas/admin/:id/(logo|deck) : retire toutes les versions et leurs fichiers
const clearFiles = (kind) =>
  asyncHandler(async (req, res) => {
    assertId(req.params.id, 'Idée introuvable');
    // new: false renvoie l'état précédent, d'où l'on tire les fichiers à effacer
    const before = await Idea.findOneAndUpdate(
      { _id: req.params.id },
      { $set: { [`${kind}.versions`]: [], lastActivityAt: new Date() } },
      { new: false }
    );
    if (!before) throw ideaNotFound();

    await removeStoredFiles(before._id.toString(), before[kind].versions);

    const fresh = await Idea.findById(before._id);
    res.json({ success: true, data: toDetail(fresh || before, req.user) });
  });

exports.clearLogo = clearFiles('logo');
exports.clearDeck = clearFiles('deck');

// DELETE /api/ideas/admin/:id/links/:linkId
exports.removeLink = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  assertId(req.params.linkId, 'Lien introuvable');

  const updated = await Idea.findOneAndUpdate(
    { _id: req.params.id, 'day2Links._id': req.params.linkId },
    { $pull: { day2Links: { _id: req.params.linkId } }, $set: { lastActivityAt: new Date() } },
    { new: true }
  );
  if (!updated) throw new ErrorResponse('Lien introuvable', 404);
  res.json({ success: true, data: toDetail(updated, req.user) });
});

// PUT /api/ideas/admin/:id/links/:linkId : libellé uniquement
exports.updateLink = asyncHandler(async (req, res) => {
  assertId(req.params.id, 'Idée introuvable');
  assertId(req.params.linkId, 'Lien introuvable');

  const clean = parseLabel((req.body || {}).label);

  const updated = await Idea.findOneAndUpdate(
    { _id: req.params.id, 'day2Links._id': req.params.linkId },
    { $set: { 'day2Links.$.label': clean, lastActivityAt: new Date() } },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ErrorResponse('Lien introuvable', 404);
  res.json({ success: true, data: toDetail(updated, req.user) });
});
