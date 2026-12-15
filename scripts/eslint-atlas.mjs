// Browser scripts share one page scope. The companion entry check also
// parses all scripts together to catch collisions across separate files.
export default [{
  files: ['public/atlas/**/*.js'],
  languageOptions: { ecmaVersion: 'latest', sourceType: 'script' },
  rules: {
    'no-const-assign': 'error',
    'no-dupe-args': 'error',
    'no-dupe-class-members': 'error',
    'no-duplicate-case': 'error',
    'no-func-assign': 'error',
    'no-import-assign': 'error',
    'no-new-native-nonconstructor': 'error',
    'no-obj-calls': 'error',
    'no-setter-return': 'error',
    'no-this-before-super': 'error',
    'no-unexpected-multiline': 'error',
    'no-unreachable': 'error',
    'valid-typeof': 'error',
  },
}];
