// ── Primitive & compound type descriptors ──────────────────────────

/** Represents a single property / parameter whose type was inferred. */
export interface InferredProperty {
    name: string;
    /** The TypeScript type string as inferred by the checker (e.g. "string", "number[]", "{ a: number; b: string }"). */
    typeText: string;
    isOptional: boolean;
    isReadonly: boolean;
    /** Literal initializer text, if available. */
    defaultValue?: string;
}

/** Information about a single inferred variable / const. */
export interface InferredVariable {
    kind: 'variable';
    name: string;
    typeText: string;
    /** Whether the variable was declared with `const`. */
    isConst: boolean;
    defaultValue?: string;
}

/** Information about an inferred function signature. */
export interface InferredFunction {
    kind: 'function';
    name: string;
    parameters: InferredProperty[];
    returnTypeText: string;
    /** Generic type parameter declarations, e.g. ["T", "U extends string"]. */
    typeParameters: string[];
    isAsync: boolean;
    isExported: boolean;
}

/** Information about an object literal whose shape was inferred. */
export interface InferredObject {
    kind: 'object';
    name: string;
    properties: InferredProperty[];
}

/** Information about a method inside a class. */
export interface InferredMethod {
    name: string;
    parameters: InferredProperty[];
    returnTypeText: string;
    typeParameters: string[];
    isAsync: boolean;
    isStatic: boolean;
    accessModifier?: 'public' | 'protected' | 'private';
}

/** Information about a class declaration. */
export interface InferredClass {
    kind: 'class';
    name: string;
    /** Constructor parameters (useful for DI / property promotion). */
    constructorParams: InferredProperty[];
    /** Instance & static properties. */
    properties: InferredProperty[];
    /** Methods (excluding constructor). */
    methods: InferredMethod[];
    /** Type parameters, e.g. ["T", "U extends Foo"]. */
    typeParameters: string[];
    /** Extends clause type string, if any. */
    extendsType?: string;
    /** Implements clause type strings, if any. */
    implementsTypes: string[];
    isExported: boolean;
}

/** Union of all inferred items the analyzer can produce. */
export type InferredItem = InferredVariable | InferredFunction | InferredObject | InferredClass;

// ── Analyzer options ────────────────────────────────────────────────

export interface AnalyzerOptions {
    /** tsconfig.json path. When omitted the tool uses a default compiler config. */
    tsconfigPath?: string;
    /** Glob patterns of files to analyze. */
    include?: string[];
    /** Glob patterns of files to skip. */
    exclude?: string[];
    /** When true the analyzer also reports items that already have explicit type annotations. */
    includeExplicitTypes?: boolean;
}

// ── Generator options ───────────────────────────────────────────────

export type OutputMode = 'file' | 'stdout' | 'inline';

export interface GeneratorOptions {
    /** Where to write the output. */
    outputMode: OutputMode;
    /** Output file path (used when outputMode is 'file'). */
    outputPath?: string;
    /** Whether to export every generated type. */
    exportAll: boolean;
    /** Prefix to add to generated type names (e.g. "I" → IMyType). */
    namePrefix?: string;
    /** Suffix to add to generated type names (e.g. "Type" → MyTypeType). */
    nameSuffix?: string;
}

// ── Result types ────────────────────────────────────────────────────

/** A single generated type definition string and metadata. */
export interface GeneratedType {
    /** The source symbol name this type was derived from. */
    sourceName: string;
    /** The generated TypeScript type/interface name. */
    generatedName: string;
    /** Full TypeScript declaration text (type alias or interface). */
    declaration: string;
}

/** The full result returned by the generator. */
export interface GenerationResult {
    types: GeneratedType[];
    /** Combined declaration text ready to be written. */
    fullText: string;
}

// ── Converter options ───────────────────────────────────────────────

export interface ConverterOptions {
    /** When true, delete the original .js file after conversion. */
    removeOriginal: boolean;
    /** When true, strip `// @ts-nocheck` and `// @ts-ignore` comments. */
    stripTsDirectives: boolean;
    /** Output directory for converted files. When omitted, files are written next to originals. */
    outDir?: string;
    /** tsconfig.json path to use for the compiler. */
    tsconfigPath?: string;
    /** When true, print the converted source to stdout instead of writing a file. */
    dryRun: boolean;
}

/** Result of converting a single file. */
export interface ConversionResult {
    /** Original .js file path. */
    sourcePath: string;
    /** Output .ts file path (undefined in dry-run mode). */
    outputPath?: string;
    /** The converted TypeScript source text. */
    convertedSource: string;
    /** Number of type annotations inserted. */
    annotationsAdded: number;
    /** Warnings encountered during conversion. */
    warnings: string[];
}