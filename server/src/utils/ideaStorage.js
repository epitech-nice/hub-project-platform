// server/src/utils/ideaStorage.js
// Accès disque aux fichiers des idées (logo, deck). Les chemins sont toujours reconstruits depuis
// l'_id de l'idée : un nom stocké altéré en base ne doit jamais sortir du dossier de l'idée.
const fs = require('fs');
const path = require('path');
const { storageDirFor } = require('./fileSignature');

// Chemin absolu d'un fichier stocké, ou null si le nom stocké sortirait du dossier de l'idée
// (séparateur de chemin, `..`, chemin absolu)
const resolveStoredPath = (ideaId, storedName) => {
  const dir = path.resolve(storageDirFor(ideaId));
  const full = path.resolve(dir, String(storedName));
  return full.startsWith(dir + path.sep) ? full : null;
};

// Supprime un fichier sans rien signaler s'il est déjà absent
const removeFileQuietly = (filePath) => {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch (e) {
    // fichier déjà absent
  }
};

module.exports = { resolveStoredPath, removeFileQuietly };
