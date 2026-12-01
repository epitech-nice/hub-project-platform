// server/src/controllers/ideation/serializers.js
// Formes JSON exposées par l'API d'idéation : ce qu'un étudiant, un membre ou le staff a le droit de voir.
const { isAcceptedMember, isCreator, sameUser } = require('../../middleware/ideaAccess');

// Carte du catalogue / de "mes idées" : aucun email
const toCard = (idea) => ({
  _id: idea._id,
  title: idea.title,
  description: idea.description,
  hashtags: idea.hashtags,
  hasLogo: Boolean(idea.logo && idea.logo.versions && idea.logo.versions.length > 0),
  memberCount: idea.acceptedCount(),
  incomplete: idea.isIncomplete(),
  createdAt: idea.createdAt,
});

// Version de fichier exposée : jamais le nom stocké sur disque
const toFileInfo = (idea, kind) => {
  const versions = (idea[kind] && idea[kind].versions) || [];
  const current = idea.currentVersion(kind);
  const pick = (v) => ({
    number: v.number,
    originalName: v.originalName,
    size: v.size,
    author: { name: v.author && v.author.name },
    createdAt: v.createdAt,
  });
  return {
    current: current ? pick(current) : null,
    versions: versions.map(pick).sort((a, b) => b.number - a.number),
  };
};

// Rôle de l'utilisateur sur l'idée
const roleOf = (idea, user) => {
  if (isCreator(idea, user)) return 'creator';
  if (isAcceptedMember(idea, user)) return 'member';
  if (idea.members.some((m) => m.status === 'pending' && sameUser(m.userId, user._id))) {
    return 'pending';
  }
  return null;
};

// Détail d'une idée ; emails réservés aux admins. Les invités en attente et les userId
// ne sont montrés qu'au créateur, aux admins et (entrée propre) à l'intéressé.
const toDetail = (idea, user) => {
  const admin = user.role === 'admin';
  const creator = isCreator(idea, user);
  const privileged = admin || creator;
  const isMe = (id) => sameUser(id, user._id);
  const withEmail = (obj, email) => (admin ? { ...obj, email } : obj);

  const members = idea.members
    .filter((m) => privileged || m.status === 'accepted' || isMe(m.userId))
    .map((m) => {
      const base = { name: m.name, status: m.status, invitedAt: m.invitedAt };
      if (privileged || isMe(m.userId)) base.userId = m.userId;
      return withEmail(base, m.email);
    });

  const creatorInfo = { name: idea.creator.name };
  if (privileged) creatorInfo.userId = idea.creator.userId;

  return {
    _id: idea._id,
    title: idea.title,
    description: idea.description,
    hashtags: idea.hashtags,
    creator: withEmail(creatorInfo, idea.creator.email),
    members,
    memberCount: idea.acceptedCount(),
    incomplete: idea.isIncomplete(),
    logo: toFileInfo(idea, 'logo'),
    deck: toFileInfo(idea, 'deck'),
    day2Links: idea.day2Links.map((l) => ({
      _id: l._id,
      label: l.label,
      url: l.url,
      author: { name: l.author && l.author.name },
      createdAt: l.createdAt,
    })),
    hidden: idea.hidden,
    // Déblocage staff : l'interface rouvre l'édition de cette idée après la date limite
    unlockedUntil: idea.unlockedUntil || null,
    // Le rôle de groupe prime : un admin créateur ou membre doit pouvoir modifier son idée
    myRole: roleOf(idea, user) || (admin ? 'admin' : null),
    createdAt: idea.createdAt,
    updatedAt: idea.updatedAt,
  };
};

module.exports = { toCard, toDetail };
