import js from '@eslint/js'
import ts from '@typescript-eslint/eslint-plugin'
import svelte from 'eslint-plugin-svelte'
import prettier from 'eslint-config-prettier'
import globals from 'globals'
import svelteConfig from './svelte.config.js'

export default [
	{ ignores: ['build/', '.svelte-kit/', '.vercel/', 'archive/', 'node_modules/'] },
	js.configs.recommended,
	...ts.configs['flat/recommended'],
	...svelte.configs['flat/recommended'],
	prettier,
	...svelte.configs['flat/prettier'],
	{ languageOptions: { globals: { ...globals.browser, ...globals.node } } },
	{
		rules: {
			// Only external links on this site; resolve() is for internal routes.
			'svelte/no-navigation-without-resolve': 'off',
			// `{' · '}` is how we keep spaces Svelte would otherwise trim.
			'svelte/no-useless-mustaches': 'off'
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: {
			parserOptions: { parser: ts.configs['flat/base'].languageOptions?.parser, svelteConfig }
		}
	}
]
