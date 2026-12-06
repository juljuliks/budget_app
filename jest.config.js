// The tests live beside the code they check (ARCHITECTURE.md «Тесты»), two projects by the extension:
// logic — `*.test.ts` in Node with ts-jest (the database, parsers, plans, the screens' pure functions);
// ui — `*.test.tsx` with React Native Testing Library on an in-memory database: the kit's components on their own and
// the scenarios (`*.screen.test.tsx`: the whole app, what the user sees and does, without an emulator).
// The shared helpers, seeds and fixtures stay in tests/ (`@tests/…`).
const TESTS = { '^@tests/(.*)$': '<rootDir>/tests/$1' };

module.exports = {
  // npm run coverage: the thresholds are the coverage at the start of the refactor, rounded down (REFACTOR_PLAN.md E2)
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.test.{ts,tsx}'],
  coverageReporters: ['text-summary', 'json-summary'],
  coverageThreshold: { global: { statements: 90, branches: 76, functions: 88, lines: 91 } },
  projects: [
    {
      displayName: 'logic',
      preset: 'ts-jest',
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/eslint-rules/**/*.test.ts'],
      moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1', ...TESTS },
    },
    {
      displayName: 'ui',
      preset: '@react-native/jest-preset',
      testMatch: ['<rootDir>/src/**/*.test.tsx'],
      setupFiles: ['<rootDir>/tests/app/setup.ts'],
      setupFilesAfterEnv: ['<rootDir>/tests/app/afterEnv.ts'],
      transformIgnorePatterns: [
        'node_modules/(?!((jest-)?react-native|@react-native|@react-navigation|react-native-.*|@notifee)/)',
      ],
      // the Node SQLite driver instead of the device's one (the preset would pick driver.native.ts)
      moduleNameMapper: {
        '^(\\.{1,2}/)+((src/)?db/)?driver$': '<rootDir>/src/db/driver.ts',
        '^@/db/driver$': '<rootDir>/src/db/driver.ts',
        '^@/(.*)$': '<rootDir>/src/$1',
        ...TESTS,
      },
    },
  ],
};
