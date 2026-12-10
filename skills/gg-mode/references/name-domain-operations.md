# Name Domain Operations

Apply pstack's **Minimize Reader Load** principle when C# callers repeat a lookup, spell out a domain rule, or navigate several properties to answer a domain question.

1. **Name what the caller needs.** Replace the lookup or decision as a whole. A name such as `FindProperty(propertyId)` expresses the result and leaves one implementation of the matching rule. Keep simple projections such as `.Select(item => item.Id)` inline when they already read clearly.
2. **Choose the narrowest receiver that can answer.** Put a property lookup on the property collection, an override permission on its configuration, and an active-item guard on graph state. Use typed extension methods in focused `*Extensions.cs` files beside the relevant types when the operation works with their exposed data. Keep behavior that maintains private state or emits events with the aggregate that owns it.
3. **Preserve the caller's contract.** Use `Find` for lookups that can return `null`, `Has` or `Allows` for boolean answers, and `Require` for guards that throw domain errors. Check whether callers care about first match, uniqueness, ordering, validation precedence, or the difference between a missing value and an empty value. Share a method only when the callers ask the same question.
4. **Verify the observable behavior.** Use the existing command test builder when the contract is which events get saved or which error the command returns. Test replay directly when the contract is what stored events reconstruct. Preserve existing behavior tests through the refactor.

## Example

A caller that resolves an inherited property needs the matching record. Keeping the record also lets downstream code tell that a property exists even if its value is empty.

```csharp
var baseProperty = inheritedProperties
    .FirstOrDefault(property => property.PropertyDefinitionId == option.PropertyDefinitionId);
```

Name the lookup on the typed collection.

```csharp
var baseProperty = inheritedProperties.FindProperty(option.PropertyDefinitionId);
```

Other useful call shapes are `state.RequireActiveItem(itemId)` and `configuration.AllowsOverrideOf(propertyId)`. Each name should let a reader predict the result or failure without opening the extension first.
