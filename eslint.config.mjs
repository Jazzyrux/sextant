// ESLint flat config. Prettier owns formatting, so every purely stylistic
// template rule is off; what remains catches real defects: unused bindings,
// undefined variables, broken Vue template semantics, missing keys in v-for.
import js from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import globals from 'globals';

export default [
  {
    // Build output, generated data and vendored assets are not source.
    ignores: [
      'dist/**',
      'artifacts/**',
      'qa-artifacts/**',
      '.gev/**',
      'node_modules/**',
      'site/**',
      'deploy/**',
      'public/**',
      'cesium/**',
    ],
  },
  js.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.{js,mjs,vue}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node, ...globals.es2024 },
    },
    rules: {
      // Prettier decides spacing, quoting and wrapping.
      'vue/html-indent': 'off',
      'vue/html-self-closing': 'off',
      'vue/html-quotes': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-closing-bracket-newline': 'off',
      'vue/html-closing-bracket-spacing': 'off',
      'vue/mustache-interpolation-spacing': 'off',
      'vue/attributes-order': 'off',
      'vue/first-attribute-linebreak': 'off',
      // Component files here are named after their view, not multi-word.
      'vue/multi-word-component-names': 'off',
      // This codebase deliberately uses short conditional templates.
      'vue/no-v-html': 'off',
      // Unused arguments are often the Vue/Node callback signature.
      'no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
];
