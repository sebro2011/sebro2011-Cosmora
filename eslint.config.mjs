/**
 * ESLint — finally, a real linter.
 *
 * `npm run lint` used to be `tsc --noEmit`, which type-checks but cannot see a
 * stale-closure bug or a missing dependency array. Meanwhile nine
 * `// eslint-disable-next-line react-hooks/exhaustive-deps` comments sat in the
 * source, explaining a rule that nothing enforced.
 *
 * TypeScript 7 note: typescript-eslint rejects TS >= 7 at import time (it ships
 * for the TS 6 API), while this project builds with TypeScript 7. The shim below
 * registers the `typescript-compat` alias (`npm:typescript@6`) in the parser's
 * module cache, so parsing uses the TS 6 API while `tsc --noEmit` keeps using
 * TS 7. Remove the shim once typescript-eslint supports TS 7.
 */
import { createRequire } from 'node:module';
import js from '@eslint/js';
import globals from 'globals';

const require = createRequire(import.meta.url);
const rootTypescript = require.resolve('typescript');
if (!require.cache[rootTypescript]) {
  const compat = require('typescript-compat');
  require.cache[rootTypescript] = {
    id: rootTypescript,
    filename: rootTypescript,
    loaded: true,
    exports: compat,
    children: [],
    paths: [],
  };
}

const { default: tsParser } = await import('@typescript-eslint/parser');
const { default: tsPlugin } = await import('@typescript-eslint/eslint-plugin');
const { default: reactHooks } = await import('eslint-plugin-react-hooks');
const { default: jsxA11y } = await import('eslint-plugin-jsx-a11y');

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'coverage/**',
      'public/**',
      'api/index.js',
      'COSMORA_AI_v3/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs,ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
    },
    rules: {
      // The two rules this codebase actually needs: a stale closure or a
      // conditional hook is a render bug, and jsx-a11y catches the accessibility
      // regressions the DOM-string tests only notice later.
      ...reactHooks.configs.recommended.rules,
      'react-hooks/exhaustive-deps': 'error',
      ...jsxA11y.flatConfigs.recommended.rules,
      // jsx-a11y's label rule is left at its recommended setting: the custom
      // `controlComponents` form depends on minimatch@3, which this repository's
      // override (minimatch ^11, for the toolchain) does not provide.
      //
      // A modal dialog is where Escape/Tab are handled and where a backdrop click
      // closes the surface: that is the pattern, not a mistake.
      'jsx-a11y/no-noninteractive-element-interactions': [
        'error',
        {
          dialog: ['onClick', 'onClose', 'onKeyDown'],
          // `onLoad`/`onError` on an <img> are load fallbacks, not interaction;
          // every other handler keeps its default treatment.
          handlers: [
            'onClick',
            'onClickCapture',
            'onDoubleClick',
            'onMouseDown',
            'onMouseUp',
            'onMouseMove',
            'onMouseEnter',
            'onMouseLeave',
            'onKeyDown',
            'onKeyUp',
            'onKeyPress',
            'onFocus',
            'onBlur',
          ],
        },
      ],
      // Scrollable regions and panels must be reachable by keyboard (WCAG 2.1.1),
      // so a tab stop on `role="region"`/`tabpanel` is correct, not a mistake.
      'jsx-a11y/no-noninteractive-tabindex': [
        'error',
        { tags: [], roles: ['tabpanel', 'region'], allowExpressionValues: true },
      ],
      // Types are checked by tsc, with its own stricter settings.
      'no-undef': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-namespace': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-cond-assign': 'off',
      'no-useless-escape': 'off',
      'no-control-regex': 'off',
      'no-misleading-character-class': 'off',
      'no-sparse-arrays': 'off',
    },
  },
];
