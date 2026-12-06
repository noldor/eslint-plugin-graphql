# Migrate from 0.x to 1.x

The 1.x package requires GraphQL 17 and the official GraphQL ESLint 5 plugin.
Update them together with this package. The supported Node.js range is
`^22.18.0 || ^24.11.0 || >=26.0.0`. ESLint 10 and ESLint 9.39+ on the 9.x line
are both supported.

```sh
npm install --save-dev --strict-peer-deps --engine-strict --ignore-scripts \
  @noldor/eslint-plugin-graphql@^1 @graphql-eslint/eslint-plugin@^5 eslint@^10 graphql@^17
```

Commit the updated lockfile and replay it in CI with
`npm ci --strict-peer-deps --engine-strict --ignore-scripts`. If your npm audit
flags the `minimatch` version resolved by GraphQL Config 6.0.0, use an audited
replacement in your root configuration. This repository uses the root override
`"graphql-config": { "minimatch": "^11.0.8" }` under `"overrides"`. npm applies
overrides from the installing project.

The package keeps `configs.recommended` and its rule options. If you also use
GraphQL ESLint's schema preset, place it first so this package's description
and naming rules take precedence. Configure the upstream identifier rule to
accept your schema's identifier scalars.

```js
import graphqlEslint from '@graphql-eslint/eslint-plugin';
import standards from '@noldor/eslint-plugin-graphql';

export default [
  { ignores: ['schema/generated.graphql'] },
  { files: ['**/*.graphql'], ...graphqlEslint.configs['flat/schema-recommended'] },
  standards.configs.recommended,
  {
    files: ['**/*.graphql'],
    rules: {
      '@graphql-eslint/strict-id-in-types': ['error', { acceptedIdTypes: ['SerialID', 'UUID'] }],
    },
  },
];
```

The standards preset registers the standard GraphQL ESLint parser. Keep the
complete schema in GraphQL Config, including imported types and generated
directive definitions. If a file uses `# import` to resolve its SDL, enable
those imports for the entry in GraphQL Config and include the generated
definitions in the import chain when the imported files use them. Keep
generated SDL outside the ESLint targets even when it is a schema input.

```json
{
  "schema": [
    { "schema/schema.graphql": { "skipGraphQLImport": false } },
    "schema/generated.graphql"
  ]
}
```

GraphQL 17.1 supports `@oneOf` and directives applied to directive definitions.
The built-in `@deprecated` directive accepts `reason`. Use a separate declared
directive for project-specific retirement metadata. Validate the complete
schema with GraphQL.js to catch invalid `@oneOf` members, including defaults
and fields introduced by input extensions. If the authored files are also the
schema input, invalid SDL may fail during schema loading before ESLint runs
individual rules.

[GraphQL.js 17 migration guide](https://www.graphql-js.org/upgrade-guides/v16-v17/)
