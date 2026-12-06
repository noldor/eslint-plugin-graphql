import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import graphqlEslint from '@graphql-eslint/eslint-plugin';
import { ESLint } from 'eslint';
import { buildSchema, validateSchema } from 'graphql';
import standards from '../src/index.js';

// GraphQL ESLint otherwise reuses the first GraphQL Config across test projects.
process.env.NODE_ENV = 'test';

const directory = fileURLToPath(new URL('./fixtures/graphql-17/', import.meta.url));

const overrideConfig = [
  { ignores: ['generated.graphql'] },
  { files: ['**/*.graphql'], ...graphqlEslint.configs['flat/schema-recommended'] },
  standards.configs.recommended,
  {
    files: ['**/*.graphql'],
    rules: {
      '@graphql-eslint/strict-id-in-types': ['error', { acceptedIdTypes: ['SerialID', 'UUID'] }],
      '@graphql-eslint/require-nullable-fields-with-oneof': 'error',
    },
  },
];

const eslint = new ESLint({ cwd: directory, overrideConfigFile: true, overrideConfig });

async function lintEditedFile(filePath, edit) {
  // Keep the on-disk schema valid so ESLint can report rule-level diagnostics.
  const original = await readFile(join(directory, filePath), 'utf8');
  const [result] = await eslint.lintText(edit(original), { filePath });
  assert.equal(result.fatalErrorCount, 0, JSON.stringify(result.messages));
  return result.messages;
}

test('loads imported SDL and generated directive definitions with both recommended presets', async () => {
  const results = await eslint.lintFiles(['*.graphql']);
  assert.deepEqual(results.map(result => result.filePath).sort(), [
    join(directory, 'account.graphql'), join(directory, 'schema.graphql'),
  ]);
  assert.deepEqual(results.flatMap(result => result.messages), []);

  const filePath = join(directory, 'schema.graphql');
  const { services: { schema } } = graphqlEslint.parser.parseForESLint(
    await readFile(filePath, 'utf8'), { filePath },
  );
  assert.deepEqual(validateSchema(schema), []);
  assert.equal(schema.getType('AccountLocator').isOneOf, true);
  assert.equal(schema.getType('Account').getFields().legacyName.deprecationReason,
    'Use displayName before 2028-01-01.');
  const [metadata] = schema.getDirective('legacy').astNode.directives;
  assert.equal(metadata.name.value, 'sunset');
  assert.equal(metadata.arguments[0].value.value, '2028-01-01');
});

test('both presets still report missing descriptions, incorrect identifiers and unreachable types', async () => {
  const messages = await lintEditedFile('schema.graphql', source => source
    .replace('  """Delete an account and return its identifier."""\n', '')
    .replace('): SerialID! @legacy', '): Account @legacy')
    .replace('id: SerialID!', 'id: Int!')
    .concat('\n"""An unused identifier."""\nscalar Unused\n'));
  assert.deepEqual(messages.map(message => message.ruleId).sort(), [
    '@graphql-eslint/no-unreachable-types',
    '@graphql-eslint/require-description',
    'noldor-graphql/deletion-result-id',
    'noldor-graphql/prefer-id-scalars',
  ]);
});

test('validates SDL argument names, required arguments and directive definitions', async () => {
  const messages = await lintEditedFile('account.graphql', source => source
    .replace('reason: "Use displayName before 2028-01-01."',
      'reason: "Use displayName.", deprecationStage: "future"')
    .replace('@generated(source: "accounts")', '@generated @unknown'));
  assert.deepEqual(messages.map(message => message.ruleId), [
    '@graphql-eslint/known-argument-names',
    '@graphql-eslint/provided-required-arguments',
    '@graphql-eslint/known-directives',
  ]);
  assert.match(messages[0].message, /deprecationStage.*@deprecated/u);
  assert.match(messages[1].message, /@generated.*source.*required/u);
  assert.match(messages[2].message, /Unknown directive "@unknown"/u);
});

test('rejects invalid authored SDL while loading it as the schema', async context => {
  const project = await mkdtemp(join(tmpdir(), 'graphql17-invalid-schema-'));
  context.after(() => rm(project, { recursive: true, force: true }));
  await cp(directory, project, { recursive: true });
  const accountPath = join(project, 'account.graphql');
  const account = await readFile(accountPath, 'utf8');
  await writeFile(accountPath, account.replace('@generated(source: "accounts")', '@generated'));

  const linter = new ESLint({ cwd: project, overrideConfigFile: true, overrideConfig });
  const [result] = await linter.lintFiles(['account.graphql']);
  assert.equal(result.fatalErrorCount, 1, JSON.stringify(result.messages));
  assert.match(result.messages[0].message, /Error while loading schema: .*@generated.*source.*required/su);
});

test('checks non-null oneOf fields through ESLint and extension defaults through schema validation', async () => {
  const messages = await lintEditedFile('account.graphql', source => source.replace(
    'tenantId: UUID\n', 'tenantId: UUID!\n',
  ));
  assert.deepEqual(messages.map(message => message.ruleId), [
    '@graphql-eslint/require-nullable-fields-with-oneof',
  ]);

  const schema = buildSchema(`
    type Query { lookup(by: Locator): String }
    input Locator @oneOf { name: String }
    extend input Locator { alias: String = "default" }
  `);
  assert.deepEqual(validateSchema(schema).map(error => error.message), [
    'OneOf input field Locator.alias cannot have a default value.',
  ]);
});
