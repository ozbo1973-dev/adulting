import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

const webFiles = ["apps/web/**/*.{js,jsx,mjs,ts,tsx}"];

// Colours come from semantic theme tokens (apps/web/src/app/globals.css), never from components.
const palette =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const rawColour = String.raw`/(\b[a-z]+-(${palette})-\d{2,3}\b|\b[a-z]+-(white|black)\b|#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\()/`;
const rawColourMessage = "Use semantic theme token utilities (e.g. bg-primary), not raw palette values.";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "**/.next/**",
    "**/dist/**",
    "**/next-env.d.ts",
    // Agent worktrees: full repo copies, linted in their own checkout.
    ".claude/worktrees/**",
  ]),
  ...nextVitals.map((config) => ({ ...config, files: config.files ?? webFiles })),
  ...nextTs,
  {
    settings: { next: { rootDir: "apps/web/" } },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=${rawColour}]`, message: rawColourMessage },
        { selector: `TemplateElement[value.raw=${rawColour}]`, message: rawColourMessage },
      ],
    },
  },
  {
    files: ["packages/**/*.ts"],
    rules: {
      // A module that imports one that imports it back can read the other's exports before they exist.
      "import/no-cycle": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector: 'CallExpression[callee.property.name="orderBy"] > *.arguments MemberExpression[property.name="createdAt"]',
          message: "Order by `seq` (creation order); created_at can tie.",
        },
      ],
    },
  },
]);
