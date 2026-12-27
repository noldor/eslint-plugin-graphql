# GraphQL schema standards

Reusable ESLint flat configuration for GraphQL SDL. Requires Node.js
`^22.18.0 || ^24.11.0 || >=26.0.0`, ESLint `^9.39.0 || ^10.0.0`, GraphQL 17.x
and GraphQL ESLint 5.x. Rules never rewrite schema contracts.

```sh
npm install --save-dev @noldor/eslint-plugin-graphql @graphql-eslint/eslint-plugin eslint graphql
```

```js
import standards from '@noldor/eslint-plugin-graphql';

export default [standards.configs.recommended];
```

Supply a complete schema using GraphQL Config. Lighthouse projects should combine
the compiled schema and generated server directive definitions. Restrict the config
to authored SDL and ignore generated helpers. See the [migration guide](docs/migration.md)
for upgrading from 0.x and combining both recommended presets. You can also
register the default plugin under `noldor-graphql` and select individual rules.

| Check | Documentation |
| --- | --- |
| Descriptions on all authored types, fields, arguments and enum values | [Descriptions](docs/descriptions.md) |
| Types and schema directives reachable from the complete schema | [Reachable types](docs/reachable-types.md) |
| camelCase public output fields, including interfaces and root extensions | [Field names](docs/field-names.md) |
| Identifier-only deletion mutation results | [Deletion results](docs/deletion-result-id.md) |
| Explicit identifier scalar contracts | [Identifier scalars](docs/prefer-id-scalars.md) |
| Explicit Lighthouse operation handlers and validation (opt-in) | [Lighthouse operations](docs/lighthouse-operations.md) |

Run `npm ci --strict-peer-deps --engine-strict --ignore-scripts --no-audit`,
`npm run check` and `npm audit` before publication. The tarball contains
only source, rule documentation, this README, the manifest and MIT license. See
[release setup](.github/RELEASING.md) for GitHub/npm activation.
