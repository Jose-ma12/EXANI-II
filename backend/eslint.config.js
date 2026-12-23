// ESLint (flat config): recommended JS and TypeScript rules; formatting is left to Prettier.
import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import prettier from 'eslint-config-prettier'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig(
  { ignores: ['dist/', 'node_modules/', 'uploads/', 'backups/', 'data/', 'coverage/'] },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      // Existing `any`s are visible as warnings without failing CI; new code should avoid them
      '@typescript-eslint/no-explicit-any': 'warn',
      // A leading underscore marks a value that is intentionally ignored (rest omission, unused handler args)
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_', ignoreRestSiblings: true,
      }],
      // `declare global { namespace Express { ... } }` is how Express request types are extended
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
    },
  },
  prettier,
)
