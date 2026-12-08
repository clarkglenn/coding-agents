---
name: lang-template
description: TEMPLATE — copy this folder to create a language-specific best-practices skill (Python, Go, Rust, Ruby, Elixir, etc.). Rename the folder, update the frontmatter, fill in the sections, use the copy for language-specific work.
---

# [Language Name] Best Practices

> 🛠️ **This is a template.** Copy this folder to
> `.claude/skills/<language>-best-practices/`, rename it, and fill in.
> Keep the original as a scaffold. The copied skill’s `description`
> controls when Claude surfaces this skill — be specific about *when* it
> applies.

## 🎯 Why: Design for Change

The goal of writing software is to be able to **change it safely**. Fill
the sections below with the language idioms that make the *next* edit
small: strict types, narrow error paths, intent-revealing names, stable
module seams. If a convention you're tempted to add doesn't shrink the
next diff, leave it out.

## How to use this template

1. Copy: `cp -r lang-template python-best-practices`
2. Rewrite the frontmatter `name` and `description` (concrete triggers:
   "use when writing Python, reviewing a `.py` file, or…").
3. Fill in the sections below.
4. Enable the completed copy in your skill manager.

---

## Compiler / runtime settings

[Strictness flags, version pins, the one-file config you always start with.]

## Type system & modeling

[Discriminated unions / sum types / branded types / value objects — whatever
your language gives you. Show the idiomatic shape.]

## Error handling

[Exceptions vs. Result types vs. tuples. State the project rule, not the
language's options.]

## Null / nil / None hygiene

[How to model "missing." How to never accept `None` at a function boundary.]

## Async / concurrency rules

[Promises / async-await / goroutines / channels / fibers — and the rules
about cancellation, timeouts, leaks.]

## Module & file conventions

[Naming, file layout, what goes in one file vs. many.]

## Testing conventions

[Test runner, file naming, fixture style, what shape an assertion takes.]

## Standard rules for every type / class / module

[e.g. every class exposes `__repr__` + `to_dict`. Every module exports a
typed public API. Whatever's load-bearing for you.]

## Templates

Add the compiler settings or example source files the finished skill actually
uses. Link to each file after creating it in the copied skill.

## References

Add a reference when a language idiom or anti-pattern needs more explanation
than the entry point allows. Link only the references shipped with the copy.
