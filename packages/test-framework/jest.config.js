module.exports = {
    displayName: 'test-framework',
    preset: '../../jest.preset.js',
    testEnvironment: 'jest-fixed-jsdom',
    transform: {
        '^.+\\.tsx?$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json', diagnostics: false }],
        '^.+\\.m?js$': ['babel-jest', {
            presets: [['@babel/preset-env', { targets: { node: 'current' } }]],
        }],
    },
    setupFilesAfterEnv: ['../../jest-setup.ts'],
    coverageDirectory: '../../coverage/packages/test-framework',
};
