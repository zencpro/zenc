const js = require("@eslint/js");
const globals = require("globals");
const tseslint = require("typescript-eslint");

module.exports = tseslint.config(
  {
    ignores: [
      ".claude/**",
      ".e2e-dist/**",
      ".expo/**",
      ".wrangler/**",
      "coverage/**",
      "dist/**",
      "node_modules/**",
      "supabase/.temp/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx}"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.jest,
        ...globals.node,
      },
    },
    rules: {
      "no-console": "off",
    },
  },
  {
    files: ["*.config.js", "eslint.config.js", "metro.config.js"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    // jest.setup.ts's jest.mock() factories and Jest manual mock files
    // (__mocks__/**) must use require() inside the factory body — Jest
    // hoists jest.mock() calls above top-level imports in the same file,
    // so an imported binding referenced inside the factory would be used
    // before initialization.
    files: ["jest.setup.ts", "__mocks__/**/*.js"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    // Secret scanning (GitGuardian) reads a literal next to a password key as a leaked password, and a pushed commit cannot be taken back.
    // A named constant, without "password" in its name, is not flagged. Error keys ("auth.…") are not passwords.
    files: ["tests/**/*.{js,mjs,ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error", {
        message: "Use a named constant (without \"password\" in its name) instead of a literal: secret scanning flags it.",
        selector: "Property:matches([key.name=/password$/i], [key.value=/password$/i]) > Literal.value[value=/^(?!auth\\.)./]",
      }],
    },
  },
);
