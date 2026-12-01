const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveStoredPath, removeFileQuietly } = require('../../utils/ideaStorage');
const { storageDirFor } = require('../../utils/fileSignature');

const IDEA_ID = 'a'.repeat(24);

describe('resolveStoredPath', () => {
  const dir = path.resolve(storageDirFor(IDEA_ID));

  it('renvoie le chemin absolu d\'un nom stocké ordinaire', () => {
    expect(resolveStoredPath(IDEA_ID, 'deck-1.pdf')).toBe(path.join(dir, 'deck-1.pdf'));
  });

  it('refuse un nom qui sortirait du dossier de l\'idée', () => {
    expect(resolveStoredPath(IDEA_ID, '../autre/deck.pdf')).toBeNull();
    expect(resolveStoredPath(IDEA_ID, 'a/../../b.pdf')).toBeNull();
    expect(resolveStoredPath(IDEA_ID, '..')).toBeNull();
  });

  it('refuse un chemin absolu et le dossier lui-même', () => {
    expect(resolveStoredPath(IDEA_ID, '/etc/passwd')).toBeNull();
    expect(resolveStoredPath(IDEA_ID, '')).toBeNull();
    expect(resolveStoredPath(IDEA_ID, '.')).toBeNull();
  });

  it('refuse un identifiant d\'idée qui n\'est pas un ObjectId', () => {
    expect(() => resolveStoredPath('../x', 'deck.pdf')).toThrow("Identifiant d'idée invalide");
  });
});

describe('removeFileQuietly', () => {
  it('supprime un fichier existant, ignore un fichier absent ou un chemin vide', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'idea-storage-')), 'f.txt');
    fs.writeFileSync(file, 'x');
    removeFileQuietly(file);
    expect(fs.existsSync(file)).toBe(false);
    expect(() => removeFileQuietly(file)).not.toThrow();
    expect(() => removeFileQuietly(undefined)).not.toThrow();
  });
});
