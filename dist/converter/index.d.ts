import { ConverterOptions, ConversionResult } from '../types';
/**
 * TypeConverter takes JavaScript files and converts them to TypeScript
 * by inserting inferred type annotations inline. Designed for migrating
 * legacy JS codebases (including files with `// @ts-nocheck`).
 *
 * Uses **call-site analysis** to infer concrete parameter types: if a
 * function is called in the same file, the types of the actual arguments
 * are collected and used instead of `any`.
 */
export declare class TypeConverter {
    private options;
    constructor(options?: Partial<ConverterOptions>);
    /** Convert a single JS file to TS. */
    convertFile(filePath: string): ConversionResult;
    /** Convert multiple JS files. */
    convertFiles(filePaths: string[]): ConversionResult[];
    private convertSource;
    /**
     * Walk the AST looking for JSX elements (<Component prop={val} />).
     * For each attribute, record the prop name and its inferred type so
     * we can later build a typed props parameter for the component.
     */
    private collectJsxPropTypes;
    /**
     * Build a TypeScript type string from the collected JSX prop info.
     * Returns something like `{ name: string; email: string; isAdmin: boolean }`.
     */
    private buildPropsType;
    /**
     * Build a formatted interface declaration from the collected JSX prop info.
     */
    private buildPropsInterface;
    /**
     * Walk the AST looking for CallExpressions. For each call to a
     * locally-defined function, record the types of the arguments.
     */
    private collectCallSiteTypes;
    /** Record argument types for a call to a named function/constructor. */
    private recordCallArgs;
    /**
     * Extract the simple function name from a call expression.
     * Handles `foo(...)` and `foo.bar(...)` (returns only `foo` for
     * top-level, `bar` for methods — though we mainly target top-level).
     */
    private getCalledFunctionName;
    /**
     * Check whether a name corresponds to a function, const-function,
     * or class declared in the given source file (not an import).
     */
    private isSymbolDefinedInFile;
    /**
     * Look up the call-site-inferred type for a given function parameter.
     * If multiple call sites provide different types, produce a union.
     * Returns undefined if no call-site info is available.
     */
    private resolveFromCallSites;
    private getOutputPath;
}
//# sourceMappingURL=index.d.ts.map