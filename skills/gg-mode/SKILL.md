---
name: gg-mode
description: Use when the user asks for GG Mode to combine Poteto Mode with Glenn's C# coding and design skills.
---

# GG Mode

Follow Poteto Mode for the session until the user switches workflows. If it is already active, continue with it. Otherwise read poteto-mode/SKILL.md from the installed skills or its loaded pstack reference.

Use the pstack references loaded for this session. If they are unavailable, load the `pstack` group once with the `load` skill. Open each referenced principle when its trigger applies.

| Trigger | Skill to read |
|---|---|
| Planning an addition, refactor, or rewrite in any language | `principle-subtract-before-you-add` |
| Reading, writing, or reviewing `**/*.cs` | `csharp-best-practices` |
| One change ripples across modules, or callers reach through an object for its data | `design-principles` |
| C# callers repeat a lookup, spell out a domain rule, or navigate several properties to answer a domain question | [Name Domain Operations](references/name-domain-operations.md) |
| A subtype breaks a caller, an interface forces unused members, or independent providers need an extension point | `solid-principles` |
| Choosing, implementing, or reviewing a named C# design pattern | `gof-patterns` |

Apply the matching language and design skills together when both triggers fit. For TypeScript and other work, follow Poteto Mode's existing guidance.
