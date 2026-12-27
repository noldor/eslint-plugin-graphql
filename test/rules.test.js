import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import graphql from '@graphql-eslint/eslint-plugin';
import plugin from '../src/index.js';

const schema = `
  scalar SerialID
  scalar UUID
  type Query { user: User }
  type Mutation { users: UserMutations }
  type UserMutations { delete(id: SerialID!): SerialID! }
  type User { id: SerialID!, name: String }
  type DeletedUser { id: SerialID!, tenantId: UUID! }
`;

async function lint(code, rule, options) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: [{
      files: ['**/*.graphql'],
      languageOptions: { parser: graphql.parser, parserOptions: { graphQLConfig: { schema } } },
      plugins: { 'noldor-graphql': plugin },
      rules: { [`noldor-graphql/${rule}`]: options ? ['error', options] : 'error' },
    }],
  });
  const [result] = await eslint.lintText(code, { filePath: 'schema.graphql' });
  return result.messages;
}

test('deletions return a non-null identifier or a non-null batch of non-null identifiers', async () => {
  for (const type of ['SerialID!', '[SerialID!]!']) {
    assert.deepEqual(await lint(`type UserMutations { delete: ${type} }`, 'deletion-result-id'), []);
  }
  for (const type of ['User!', 'Boolean!', 'SerialID', '[SerialID]!', '[SerialID!]', 'UUID!']) {
    assert.equal((await lint(`type UserMutations { delete: ${type} }`, 'deletion-result-id')).length, 1, type);
  }
});

test('supports root mutations, extensions, deletion directives and UUID mappings', async () => {
  assert.equal((await lint('extend type UserMutations { destroyUser: User }', 'deletion-result-id')).length, 1);
  assert.equal((await lint('type Mutation { deleteUser: User }', 'deletion-result-id')).length, 1);
  assert.equal((await lint('type UserMutations { purge: User @delete }', 'deletion-result-id')).length, 1);
  assert.deepEqual(await lint('type UserMutations { delete: UUID! }', 'deletion-result-id', {
    fieldTypes: { 'UserMutations.delete': 'UUID' },
  }), []);
  assert.deepEqual(await lint('type Query { deleteHistory: String }', 'deletion-result-id'), []);
  assert.deepEqual(await lint('type UserMutations { removeMember: User }', 'deletion-result-id'), []);
});

test('allows only explicitly configured identifier-only deletion payloads', async () => {
  const options = { payloads: { 'UserMutations.delete': { type: 'DeletedUser', fields: ['id', 'tenantId'] } } };
  assert.deepEqual(await lint('type UserMutations { delete: DeletedUser! }', 'deletion-result-id', options), []);
  assert.equal((await lint('type UserMutations { delete: DeletedUser }', 'deletion-result-id', options)).length, 1);
  assert.equal((await lint('type UserMutations { delete: User! }', 'deletion-result-id', {
    payloads: { 'UserMutations.delete': { type: 'User', fields: ['id'] } },
  })).length, 1);
});

test('rejects built-in ID anywhere and primitive identifier fields without guessing UUIDs', async () => {
  for (const code of ['type User { id: ID! }', 'input Filter { userId: Int }', 'type User { userIds: [String!]! }', 'type User { key: ID }']) {
    assert.equal((await lint(code, 'prefer-id-scalars')).length, 1, code);
  }
  for (const code of ['type User { id: SerialID!, tenantId: UUID }', 'input Filter { ids: [SerialID!] }', 'type User { identity: String, grid: Int }', 'type Mutation { loginById(id: SerialID!): User }']) {
    assert.deepEqual(await lint(code, 'prefer-id-scalars'), [], code);
  }
  assert.equal((await lint('type User { tenantId: SerialID }', 'prefer-id-scalars', {
    fieldTypes: { 'User.tenantId': 'UUID' },
  })).length, 1);
});

test('legacy identifier exceptions preserve exactly the specified scalar type', async () => {
  const options = { fieldTypes: { 'User.id': 'String' } };
  assert.deepEqual(await lint('type User { id: String! }', 'prefer-id-scalars', options), []);
  assert.equal((await lint('type User { id: Int! }', 'prefer-id-scalars', options)).length, 1);
});

test('recommended config requires descriptions on every type, field, argument and enum value', async () => {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: [
    plugin.configs.recommended,
    { files: ['**/*.graphql'], languageOptions: { parserOptions: { graphQLConfig: { schema } } } },
  ] });
  const source = `scalar SerialID
    input Filter { id: SerialID }
    enum Status { ACTIVE }
    directive @tag(value: String) on FIELD_DEFINITION
    type User { id: SerialID!, name(format: String): String }`;
  const [result] = await eslint.lintText(source, { filePath: 'schema.graphql' });
  assert.equal(result.messages.filter(m => m.ruleId === '@graphql-eslint/require-description').length, 11);
});

const lighthouse = 'lighthouse-operations';

test('Lighthouse checks are opt-in and allow relative invokable handlers and relationships', async () => {
  assert.equal(plugin.configs.recommended.rules['noldor-graphql/lighthouse-operations'], undefined);
  const code = String.raw`
    type Query { users: UserQueries @namespaced }
    extend type UserQueries @namespace(field: "Example\\Reads", paginate: "Example\\Lists") {
      user: User @field(resolver: "Details")
      users: [User!]! @paginate(resolver: "Paginated")
    }
    type User @namespace(field: "Example\\User") {
      id: SerialID!
      label: String! @field(resolver: "Fields\\Label")
      friends: [User!]! @hasMany
    }
  `;
  assert.deepEqual(await lint(code, lighthouse), []);
});

test('requires the correct type namespace for each handler and rejects absolute paths and methods', async () => {
  const code = String.raw`
    extend type Query @namespace(field: "Example\\Reads") {
      other: User @field(resolver: "Example\\Reads\\Other")
      users: [User!]! @paginate(resolver: "ListUsers")
      first: User @field(resolver: "Read@run")
      root: User @field(resolver: "\\Other")
    }
    type User { label: String! @field(resolver: "Label") }
  `;
  const messages = await lint(code, lighthouse, { namespaceRoots: ['Example'] });
  assert.deepEqual(messages.map(m => [m.line, m.messageId]), [
    [3, 'relative'], [4, 'namespace'], [5, 'invokable'], [6, 'relative'], [8, 'namespace'],
  ]);
});

test('rejects automatic business operations and validation directives, including nested inputs', async () => {
  const code = `
    type Query { first: User @first }
    extend type UserMutations @namespace(field: "Actions") {
      add(user: UserInput @rulesForArray): User @create
      edit: User @field(resolver: "Edit") @validator
      items: [User] @paginate(model: "User")
      missing: String
    }
    input UserInput { name: String @rules }
    type User { name: String }
  `;
  const messages = await lint(code, lighthouse, { operationTypes: ['UserMutations'] });
  assert.deepEqual(messages.map(m => m.messageId), [
    'automatic', 'validation', 'automatic', 'validation', 'resolver', 'missing', 'validation',
  ]);
});

test('keeps technical exceptions exact and does not disable unrelated checks', async () => {
  const code = 'type Query { ping: String health: String } type User { ping: String }';
  const messages = await lint(code, lighthouse, { technicalFields: ['Query.ping'] });
  assert.deepEqual(messages.map(m => m.messageId), ['missing']);
  assert.match(messages[0].message, /Query\.health/u);
  await assert.rejects(lint(code, lighthouse, { technicalFields: ['Query.*'] }));
});

test('groups selected by suffix stay checked, including on extensions and without duplicate diagnostics', async () => {
  const messages = await lint(
    'extend type OrderQueries { blank: String implicit: String @all } type Order { id: ID! }',
    lighthouse, { operationTypeSuffixes: ['Queries'] },
  );
  assert.deepEqual(messages.map(m => m.messageId), ['missing', 'automatic']);
  assert.match(messages[0].message, /OrderQueries\.blank/u);
  assert.deepEqual(await lint('type Order { id: ID! }', lighthouse), []);
});

test('validates direct handlers without guessing the application namespace', async () => {
  const messages = await lint(String.raw`
    type Query @namespace(field: "Org\\Reads") {
      same: String @field(resolver: "Org\\Reads\\Same")
      valid: String @field(resolver: "Sub\\Reader@__invoke")
      other: String @field(resolver: "Bad@method@__invoke")
    }
  `, lighthouse);
  assert.deepEqual(messages.map(m => m.messageId), ['relative', 'invokable']);
});

test('keeps nested pagination distinct from a business query', async () => {
  const code = `
    type User @namespace(paginate: "Relations") {
      friends: [User] @paginate(builder: "Friends")
      posts: [Post] @paginate(model: "Post")
    }
    type Query @namespace(paginate: "Operations") {
      users: [User] @paginate(builder: "Users")
    }
  `;
  const messages = await lint(code, lighthouse);
  assert.deepEqual(messages.map(m => [m.line, m.messageId]), [[7, 'resolver']]);
});

test('checks the first effective namespace and requires a class before @__invoke', async () => {
  const code = `
    type Query @namespace(field: "Read") @namespace(paginate: "Lists") {
      users: [User] @paginate(resolver: "Users")
      shadowed: User @namespace(field: "Other") @field(resolver: "Get")
      blank: User @field(resolver: "@__invoke")
      user: User @field(resolver: "Get") @namespace(field: "Read")
    }
  `;
  const messages = await lint(code, lighthouse);
  assert.deepEqual(messages.map(m => [m.line, m.messageId]), [
    [3, 'namespace'], [4, 'namespace'], [5, 'resolver'],
  ]);
});

test('applies PHP namespace roots and technical exceptions only to their own checks', async () => {
  const code = String.raw`
    type Query @namespace(field: "Company\\Read") {
      alt: String @field(resolver: "Company\\Elsewhere\\Get")
      ping: String @validator
    }
  `;
  const options = { technicalFields: ['Query.ping'] };
  assert.deepEqual((await lint(code, lighthouse, options)).map(m => m.messageId), ['validation']);
  const messages = await lint(code, lighthouse, { ...options, namespaceRoots: ['Company'] });
  assert.deepEqual(messages.map(m => m.messageId), ['relative', 'validation']);
});

test('requires capability groups to return one object and reports explicit validation middleware', async () => {
  const messages = await lint(`
    type Mutation {
      approve: Boolean! @namespaced
      users: [User!] @namespaced
      good: UserMutations! @namespaced @validate
    }
  `, lighthouse);
  assert.deepEqual(messages.map(m => m.messageId), ['group', 'group', 'validation']);
});

test('supports custom handler directives without applying them to unrelated schemas', async () => {
  const code = String.raw`
    type User @namespace(deferred: "Reader") {
      contacts: [User] @deferred(resolver: "Contacts")
      groups: [Group] @deferred(resolver: "Reader\\Groups")
    }
    extend type Query { users: [User] @deferred(resolver: "Users") }
  `;
  const messages = await lint(code, lighthouse, { resolverDirectives: ['deferred'] });
  assert.deepEqual(messages.map(m => m.messageId), ['relative', 'namespace']);
  assert.deepEqual((await lint(code, lighthouse)).map(m => m.messageId), ['missing']);
});
