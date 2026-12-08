module.exports = {
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.js'],
  setupFilesAfterEnv: ['<rootDir>/src/tests/setup.js'],
  testTimeout: 30000,
  verbose: true,
  // Ne pas collecter la couverture par défaut (activer avec --coverage)
  collectCoverageFrom: [
    'src/**/*.js',
    '!src/index.js',
    '!src/config/**',
    '!src/tests/**',
  ],
  // Plancher global, appliqué quand la couverture est collectée (npm run test:coverage, utilisé par la CI).
  // Mesuré le 2026-12-08 : lignes 98,0 %, instructions 97,0 %, fonctions 98,0 %, branches 90,9 %.
  // Les seuils restent environ 2 points en dessous : à relever quand la couverture monte, jamais à baisser
  // pour faire passer une PR.
  coverageThreshold: {
    global: { statements: 95, branches: 88, functions: 96, lines: 96 },
  },
};
