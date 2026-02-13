import { GeneratorOptions, InferredItem, GenerationResult } from '../types';
/**
 * TypeGenerator takes the inferred items produced by TypeAnalyzer
 * and emits TypeScript type/interface declaration text.
 */
export declare class TypeGenerator {
    private options;
    constructor(options?: Partial<GeneratorOptions>);
    /** Generate declarations for all inferred items. */
    generate(items: InferredItem[]): GenerationResult;
    /** Generate and write/print output according to options. */
    emit(items: InferredItem[]): GenerationResult;
    private generateVariableType;
    private generateFunctionType;
    private generateObjectInterface;
    private generateClassInterface;
    private applyNaming;
}
//# sourceMappingURL=index.d.ts.map