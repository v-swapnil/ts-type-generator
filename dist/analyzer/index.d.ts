import { AnalyzerOptions, InferredItem } from '../types';
/**
 * TypeAnalyzer uses the TypeScript Compiler API to walk source files
 * and extract inferred type information for variables, functions and objects.
 */
export declare class TypeAnalyzer {
    private program;
    private checker;
    private items;
    private options;
    constructor(options?: AnalyzerOptions);
    /** Analyze one or more files and return all inferred items. */
    analyzeFiles(filePaths: string[]): InferredItem[];
    /** Convenience: analyse a single file. */
    analyzeFile(filePath: string): InferredItem[];
    /** Return items collected in the last analysis run. */
    getItems(): InferredItem[];
    private createProgram;
    private visit;
    private visitVariableStatement;
    private visitFunctionDeclaration;
    private visitClassDeclaration;
    private hasModifier;
    private getAccessModifier;
    private isObjectLiteralType;
    private extractPropertiesFromType;
}
//# sourceMappingURL=index.d.ts.map