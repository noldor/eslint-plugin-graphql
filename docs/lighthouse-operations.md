# Lighthouse operations

Enable `noldor-graphql/lighthouse-operations` only for authored Lighthouse SDL
using explicit application resolvers and application-level input validation.
It is outside the framework-independent recommended preset. Use the complete
schema configuration from the [migration guide](migration.md).

```js
{
  'noldor-graphql/lighthouse-operations': ['error', {
    operationTypeSuffixes: ['Queries', 'Mutations'],
    operationTypes: ['BillingActions'],
    resolverDirectives: ['deferred'],
    namespaceRoots: ['Company'],
    technicalFields: ['Query.health'],
  }],
}
```

Options are additive to the schema's query and mutation root types and default
to empty lists. Select capability groups by exact type name or suffix. On those
operation types each field must declare an explicit `@field`, `@paginate` with a
resolver, a configured custom resolver directive or a `@namespaced` group
returning one object. Automatic reads and writes such as `@find`
and `@create` cannot replace the use case. Ordinary relationship and property
fields on domain types do not require operation handlers.

Nested, non-operation pagination may use a constrained builder or native model
pagination. Use `resolverDirectives` to include custom directives that accept
a `resolver` string and use Lighthouse namespace lookup under their own name.
All explicit handlers (including nested builders) require the matching
namespace argument on the enclosing type definition or extension. Keep all
required keys in a single `@namespace` map. Lighthouse reads the first map and a field
override can shadow the type setting. Use an invokable class
relative to that namespace. Subnamespaces and explicit `@__invoke` are allowed.
The rule detects a leading backslash, a repeated namespace or a configured
top-level PHP namespace prefix. Supply project roots to distinguish other
absolute class strings from relative references.

```graphql
type BillingActions @namespace(field: "Company\\Billing", paginate: "Company\\Lists") {
  pay(input: PaymentInput!): Receipt! @field(resolver: "Invoices\\Pay")
  invoices: [Invoice!]! @paginate(resolver: "Invoices")
}
```

For example, `pay(input: PaymentInput!): Receipt! @create` bypasses the
application handler. A class string like `"Company\\Billing\\Pay"` repeats the
namespace. Supply an exact `Type.field` in `technicalFields` only to exempt a
technical handler from operation and namespace checks.

The rule reports `@rules`, `@rulesForArray`, `@validator` and explicit `@validate` on authored fields,
arguments and inputs, including nested inputs. This also applies to technical
fields. Use a validator in the operation resolver. The rule inspects local SDL
declarations. Verify the actual PHP class, registration, authorization and
transaction behavior with the framework and operation tests.
