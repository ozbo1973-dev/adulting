import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

const webFiles = ["apps/web/**/*.{js,jsx,mjs,ts,tsx}"];

// Colours come from semantic theme tokens (apps/web/src/app/globals.css), never from components.
const palette =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const rawColour = String.raw`/(\b[a-z]+-(${palette})-\d{2,3}\b|\b[a-z]+-(white|black)\b|#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab)\()/`;
const rawColourMessage = "Use semantic theme token utilities (e.g. bg-primary), not raw palette values.";

// Intl throws "Invalid option" at run time when dateStyle/timeStyle meet a single field such as timeZoneName.
const dateField = "weekday|era|year|month|day|dayPeriod|hour|minute|second|fractionalSecondDigits|timeZoneName";
const styleWithFieldMessage =
  "dateStyle/timeStyle can't be combined with single fields (e.g. timeZoneName): Intl throws. Spell out the fields, or use formatInstantIn from @adulting/shared.";
const dateFormatOptions = `ObjectExpression:has(> Property[key.name=/^(dateStyle|timeStyle)$/]):has(> Property[key.name=/^(${dateField})$/])`;
const intlRules = [
  {
    selector: `NewExpression[callee.object.name="Intl"][callee.property.name="DateTimeFormat"] > ${dateFormatOptions}`,
    message: styleWithFieldMessage,
  },
  {
    selector: `CallExpression[callee.object.name="Intl"][callee.property.name="DateTimeFormat"] > ${dateFormatOptions}`,
    message: styleWithFieldMessage,
  },
  {
    selector: `CallExpression[callee.property.name=/^toLocale(Date|Time)?String$/] > ${dateFormatOptions}`,
    message: styleWithFieldMessage,
  },
];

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
      // The browser's popup looks out of place beside the app's own dialogs.
      "no-restricted-globals": [
        "error",
        { name: "confirm", message: "Use useConfirm (components/forms/use-confirm.tsx)." },
      ],
      "no-restricted-properties": [
        "error",
        { object: "window", property: "confirm", message: "Use useConfirm (components/forms/use-confirm.tsx)." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=${rawColour}]`, message: rawColourMessage },
        { selector: `TemplateElement[value.raw=${rawColour}]`, message: rawColourMessage },
        ...intlRules,
      ],
    },
  },
  {
    files: ["packages/**/*.ts"],
    // import/no-cycle parses every module it reaches; parsing dependencies' type declarations took
    // 90% of its time. Workspace packages resolve to their source, outside node_modules, so are still followed.
    settings: { "import/ignore": ["node_modules"] },
    rules: {
      // A module that imports one that imports it back can read the other's exports before they exist.
      "import/no-cycle": "error",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            'CallExpression[callee.property.name="orderBy"] > *.arguments MemberExpression[property.name="createdAt"]',
          message: "Order by `seq` (creation order); created_at can tie.",
        },
        {
          // GLOSSARY.md: the person is an Administrator, never an Admin. "admin area" is the place, so `adminArea…` is fine.
          selector: String.raw`Identifier[name=/^admin(?!Area)[A-Z_]|Admin(?!Area)(?=[A-Z_]|$)/]`,
          message:
            'GLOSSARY.md avoids "Admin": name the person Administrator (e.g. administratorId), or the place adminArea.',
        },
        ...intlRules,
      ],
    },
  },
  {
    files: ["packages/**/{admin-*,*-admin}.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program",
          message:
            'GLOSSARY.md avoids "Admin": name the file administrator-* (the person) or household-administration-style (the work).',
        },
      ],
    },
  },
]);
