import { requireGraphQLSchema } from '@graphql-eslint/eslint-plugin';
import { isObjectType } from 'graphql';
import { fieldPath, typeNames } from './nodes.js';

const automatic = new Set([
  'all', 'find', 'first', 'create', 'createMany', 'update', 'updateMany',
  'upsert', 'upsertMany', 'delete', 'forceDelete', 'restore',
]);
const validation = new Set(['validate', 'validator', 'rules', 'rulesForArray']);

function argument(directive, name) {
  const value = directive.arguments?.find(arg => arg.name.value === name)?.value;
  return value?.kind === 'StringValue' ? value.value.trim() : '';
}

function namespaceFor(node, name) {
  const directive = node.directives?.find(d => d.name.value === 'namespace');
  return directive && argument(directive, name);
}

function groupResult(type, schema) {
  const result = type.kind === 'NonNullType' ? type.type : type;
  if (result.kind !== 'NamedType') return false;
  const target = schema.getType(result.name.value);
  return !target || isObjectType(target);
}

function handlerProblem(field, directive, operation, roots) {
  const name = directive.name.value;
  const nestedPage = name === 'paginate' && !operation;
  const handler = argument(directive, 'resolver') || (nestedPage && argument(directive, 'builder'));
  if (!handler && nestedPage && !directive.arguments?.some(a => ['resolver', 'builder'].includes(a.name.value))) {
    return null;
  }
  if (!handler) return 'resolver';
  const className = handler.replace(/@__invoke$/u, '').trim();
  if (!className) return 'resolver';
  if (className.includes('@')) return 'invokable';

  const namespace = namespaceFor(field.parent, name);
  const override = namespaceFor(field, name);
  if (!namespace || (override !== undefined && override !== namespace)) return 'namespace';
  if (className.startsWith('\\') || className.startsWith(namespace + '\\')
    || roots.some(root => className.startsWith(root + '\\'))) return 'relative';
  return null;
}

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Require explicit Lighthouse handlers and operation-owned validation.' },
    schema: [{
      type: 'object', additionalProperties: false,
      properties: {
        resolverDirectives: typeNames,
        operationTypes: typeNames,
        operationTypeSuffixes: typeNames,
        namespaceRoots: typeNames,
        technicalFields: {
          type: 'array', uniqueItems: true,
          items: { type: 'string', pattern: '^[_A-Za-z][_0-9A-Za-z]*\\.[_A-Za-z][_0-9A-Za-z]*$' },
        },
      },
    }],
    messages: {
      automatic: 'Replace @{{name}} on {{path}} with an explicit resolver that calls the use case.',
      validation: 'Move @{{name}} input validation into the operation validator called by the resolver.',
      group: 'Return a single object from the @namespaced group {{path}}, or use an explicit operation handler.',
      missing: 'Give {{path}} an explicit @field or @paginate resolver, or a capability group with @namespaced.',
      resolver: 'Supply an explicit application resolver for @{{name}} on {{path}}.',
      invokable: 'Use an invokable resolver class for {{path}} instead of a custom method.',
      namespace: 'Declare @namespace({{name}}: "...") on the type or extension defining {{path}} and remove conflicting field overrides.',
      relative: 'Use a class relative to @namespace({{name}}: "...") for {{path}}.',
    },
  },
  create(context) {
    const {
      operationTypes = [], operationTypeSuffixes = [], namespaceRoots = [],
      technicalFields = [], resolverDirectives = [],
    } = context.options[0] ?? {};
    const schema = requireGraphQLSchema('lighthouse-operations', context);
    const handlers = new Set(['field', 'paginate', ...resolverDirectives]);
    const operations = new Set([schema.getQueryType()?.name, schema.getMutationType()?.name, ...operationTypes]);
    return {
      Directive(node) {
        const name = node.name.value;
        if (validation.has(name) && ['InputValueDefinition', 'FieldDefinition', 'InputObjectTypeDefinition',
          'InputObjectTypeExtension'].includes(node.parent.kind)) {
          context.report({ node, messageId: 'validation', data: { name } });
        }
      },
      FieldDefinition(node) {
        if (!['ObjectTypeDefinition', 'ObjectTypeExtension'].includes(node.parent.kind)) return;
        const path = fieldPath(node);
        if (technicalFields.includes(path)) return;
        const type = node.parent;
        const owner = type.name.value;
        const operation = operations.has(owner) || operationTypeSuffixes.some(suffix => owner.endsWith(suffix));
        let handled = false;
        for (const directive of node.directives ?? []) {
          const name = directive.name.value;
          if (operation && automatic.has(name)) {
            context.report({ node: directive, messageId: 'automatic', data: { path, name } });
            handled = true;
          }
          if (name === 'namespaced') {
            handled = true;
            if (!groupResult(node.rawNode().type, schema)) {
              context.report({ node: directive, messageId: 'group', data: { path } });
            }
          }
          if (!handlers.has(name)) continue;
          handled = true;
          const messageId = handlerProblem(node, directive, operation, namespaceRoots);
          if (messageId) context.report({ node: directive, messageId, data: { path, name } });
        }
        if (operation && !handled) context.report({ node: node.name, messageId: 'missing', data: { path } });
      },
    };
  },
};
