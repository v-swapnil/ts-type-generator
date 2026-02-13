# Design Documentation for Type Generator Tool

## Overview
The Type Generator Tool uses the **TypeScript Compiler API** to walk source files, query the type-checker for inferred types, and emit explicit type aliases and interfaces. It works as both a **CLI tool** and a **programmatic library**.

## Architecture

```
src/
├── index.ts            — CLI entry point + public API re-exports
├── types/index.ts      — Shared type definitions (InferredItem, ConverterOptions, …)
├── analyzer/index.ts   — TypeAnalyzer: walks AST, extracts inferred items
├── generator/index.ts  — TypeGenerator: converts inferred items → declaration text
└── converter/index.ts  — TypeConverter: transforms .js → .ts with inline annotations
```

### 1. Types (`src/types/index.ts`)
Defines the data model that flows between analyzer and generator:

| Type | Purpose |
|------|---------|
| `InferredVariable` | A `const`/`let`/`var` with its inferred type string |
| `InferredFunction` | A function with inferred parameter/return types, generics |
| `InferredObject` | An object literal whose shape is extracted as properties |
| `InferredProperty` | A single property/parameter descriptor |
| `AnalyzerOptions` | Config for the analyzer (tsconfig path, globs, etc.) |
| `GeneratorOptions` | Config for output mode, naming, exports |
| `GeneratedType` | One emitted declaration + metadata |
| `GenerationResult` | All declarations + combined text |
| `ConverterOptions` | Config for JS→TS conversion (dry-run, outDir, etc.) |
| `ConversionResult` | Per-file result with converted source and warnings |

### 2. Analyzer (`src/analyzer/index.ts`)
- Creates a `ts.Program` from the provided file paths (optionally using a tsconfig).
- Walks the AST of each source file looking for:
  - **Variable statements** — emits `InferredVariable` or `InferredObject` (when the initializer is an object literal).
  - **Function declarations** — emits `InferredFunction` with parameter types, return type, generics, and async flag.
- By default skips symbols that already have explicit type annotations (controlled by `includeExplicitTypes`).

### 3. Generator (`src/generator/index.ts`)
Takes `InferredItem[]` and produces declaration text:

| Item kind | Output |
|-----------|--------|
| `variable` | `type Foo = <inferred>;` |
| `function` | `type Foo = (params) => ReturnType;` |
| `object` | `interface Foo { … }` |

Supports:
- `stdout`, `file`, or `inline` output modes.
- Optional `export` keyword on every declaration.
- Configurable name prefix/suffix.

### 4. Converter (`src/converter/index.ts`)
Transforms `.js` files into `.ts` by inserting inline type annotations directly into the source:

- Creates a `ts.Program` with `allowJs: true` and `checkJs: true` to enable full type inference on JS files.
- Walks the AST and collects text edits (insertions) for:
  - **Function parameters** — inserts `: type` after each parameter name.
  - **Function return types** — inserts `: ReturnType` after the closing paren.
  - **Arrow functions / function expressions** assigned to `const` — same treatment.
  - **Variable declarations** — annotates `let`/`var` and `const` with complex inferred types.
- Applies edits in **reverse position order** so earlier insertions don't shift later positions.
- Strips `// @ts-nocheck`, `// @ts-ignore`, and `// @ts-expect-error` directives.
- Renames `.js` → `.ts` (and `.jsx` → `.tsx`).
- Reports warnings for parameters inferred as `any` (common in JS without JSDoc).

Supports:
- `--dry-run` to preview without writing.
- `--out-dir` to write converted files to a separate directory.
- `--remove-original` to delete the `.js` file after conversion.

### 5. Entry Point (`src/index.ts`)
- Parses CLI arguments for two modes:
  - **Default mode**: `--tsconfig`, `--output`, `--prefix`, `--suffix`, `--no-export`, `--include-explicit`.
  - **Convert mode** (`--convert`): `--dry-run`, `--out-dir`, `--remove-original`, `--tsconfig`.
- Orchestrates the appropriate pipeline based on mode.
- Re-exports all modules for programmatic usage:
  ```ts
  import { TypeAnalyzer, TypeGenerator, TypeConverter } from 'ts-type-generator';
  ```

## CLI Usage

### Default mode — generate type declarations
```bash
ts-type-generator src/utils.ts
ts-type-generator -o generated/types.d.ts src/**/*.ts
ts-type-generator -p tsconfig.json src/index.ts
ts-type-generator --prefix I src/models.ts
```

### Convert mode — migrate JS → TS
```bash
# Preview conversion (stdout, no files written)
ts-type-generator --convert --dry-run src/legacy.js

# Convert in-place (.js stays, .ts created alongside)
ts-type-generator --convert src/old/*.js

# Convert and delete original .js files
ts-type-generator --convert --remove-original src/legacy/*.js

# Convert to a separate output directory
ts-type-generator --convert --out-dir src/migrated/ src/legacy/*.js
```

## Design Decisions
- **TypeScript Compiler API (direct)** — chosen over ts-morph for zero extra dependencies and full control.
- **Skipping explicit annotations by default** — avoids duplicating work the developer already did.
- **Object literals → interfaces** — interfaces are more idiomatic and extensible than type aliases for shapes.
- **Async functions** — return type is automatically wrapped in `Promise<>` when not already present.
- **`checkJs: true` for conversion** — enables the type-checker on plain JS files so we get the best possible inference without requiring JSDoc.
- **Reverse-order edits** — insertions are applied from bottom to top so character positions remain stable.
- **`any` warnings** — JS function parameters without JSDoc will inevitably be `any`; the tool surfaces these as warnings so developers know exactly where manual types are needed.

## Future Enhancements
- Class declarations and method inference.
- JSDoc-to-type extraction (replace `@param {string} name` with `: string`).
- Watch mode (`--watch`) for continuous regeneration.
- VS Code extension integration.
- Config file support (`.typegen.json`).
- `module.exports` → ES module `export` conversion.
- Interactive mode: prompt user for `any`-typed parameters during conversion.