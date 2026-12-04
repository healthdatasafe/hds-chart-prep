import neostandard from 'neostandard';

const DOM = ['document', 'window', 'createImageBitmap', 'OffscreenCanvas', 'self'];

const PAGE = ['Worker', 'OffscreenCanvas', 'ImageData', 'createImageBitmap', 'isSecureContext', 'location'];

export default [
  // src/core is copied code: not a token of it may move
  { ignores: ['js/**', 'dist/**', 'node_modules/**', 'src/core/**'] },
  ...neostandard({ semi: true, ts: true }),
  {
    files: ['src/**/*.ts'],
    ignores: ['src/browser/*.ts', 'src/worker.ts', 'src/client.ts'],
    rules: { 'no-restricted-globals': ['error', ...DOM] }
  },
  { files: ['smoke/**/*.js'], languageOptions: { globals: Object.fromEntries(PAGE.map((g) => [g, 'readonly'])) } },
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        paths: ['./core/grid.ts', '../core/grid.ts'].map((name) => ({ name, importNames: ['COLS', 'ROWS', 'TEMPLATE'], message: 'Sizes come from the Template and the Grid.' }))
      }]
    }
  }
];
