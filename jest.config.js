/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  passWithNoTests: true,
  setupFiles: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '^~/(.*)$': '<rootDir>/src/$1' },
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/scripts/'],
}
