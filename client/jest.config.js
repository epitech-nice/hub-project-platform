// Jest configuré par Next : transforme le JSX et les imports comme le build, ignore CSS et images.
const nextJest = require('next/jest');

const createJestConfig = nextJest({ dir: './' });

module.exports = createJestConfig({
  testEnvironment: 'jest-environment-jsdom',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: ['<rootDir>/src/**/*.test.js'],
  // Périmètre testé en unitaire : logique pure, hooks, contexte et composants partagés.
  // Les pages (src/pages) ne sont pas testées en unitaire et sont exclues de la mesure.
  collectCoverageFrom: [
    'src/lib/**/*.js',
    'src/hooks/**/*.js',
    'src/context/**/*.js',
    'src/components/ui/**/*.js',
    '!src/**/*.test.js',
  ],
});
