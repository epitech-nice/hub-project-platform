// Ajoute à la revue de l'admin la note « modifications effectuées » datée, sans jamais écrire
// « undefined » quand l'admin n'avait laissé aucun commentaire.
const appendChangesDoneNote = (reviewedBy, who) => {
  const date = new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  const note = `[Modifications effectuées par ${who} le ${date}]`;
  const previous = reviewedBy && reviewedBy.comments ? `${reviewedBy.comments}\n\n` : '';
  return {
    userId: reviewedBy && reviewedBy.userId,
    name: reviewedBy && reviewedBy.name,
    comments: previous + note,
  };
};

module.exports = { appendChangesDoneNote };
