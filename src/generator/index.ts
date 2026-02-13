import {
    GeneratorOptions,
    InferredItem,
    InferredVariable,
    InferredFunction,
    InferredObject,
    InferredClass,
    InferredMethod,
    InferredProperty,
    GeneratedType,
    GenerationResult,
} from '../types';
import * as fs from 'fs';
import * as path from 'path';

const DEFAULT_OPTIONS: GeneratorOptions = {
    outputMode: 'stdout',
    exportAll: true,
};

/**
 * TypeGenerator takes the inferred items produced by TypeAnalyzer
 * and emits TypeScript type/interface declaration text.
 */
export class TypeGenerator {
    private options: GeneratorOptions;

    constructor(options: Partial<GeneratorOptions> = {}) {
        this.options = { ...DEFAULT_OPTIONS, ...options };
    }

    // ── Public API ──────────────────────────────────────────────────

    /** Generate declarations for all inferred items. */
    generate(items: InferredItem[]): GenerationResult {
        const types: GeneratedType[] = [];

        for (const item of items) {
            switch (item.kind) {
                case 'variable':
                    types.push(this.generateVariableType(item));
                    break;
                case 'function':
                    types.push(this.generateFunctionType(item));
                    break;
                case 'object':
                    types.push(this.generateObjectInterface(item));
                    break;
                case 'class':
                    types.push(this.generateClassInterface(item));
                    break;
            }
        }

        const fullText = types.map(t => t.declaration).join('\n\n') + '\n';

        return { types, fullText };
    }

    /** Generate and write/print output according to options. */
    emit(items: InferredItem[]): GenerationResult {
        const result = this.generate(items);

        switch (this.options.outputMode) {
            case 'stdout':
                process.stdout.write(result.fullText);
                break;
            case 'file':
                if (!this.options.outputPath) {
                    throw new Error('outputPath is required when outputMode is "file"');
                }
                fs.mkdirSync(path.dirname(this.options.outputPath), { recursive: true });
                fs.writeFileSync(this.options.outputPath, result.fullText, 'utf-8');
                break;
            case 'inline':
                // In inline mode the caller is responsible for inserting
                // declarations back into the source. We just return the result.
                break;
        }

        return result;
    }

    // ── Variable → type alias ───────────────────────────────────────

    private generateVariableType(item: InferredVariable): GeneratedType {
        const genName = this.applyNaming(capitalize(item.name));
        const exportKw = this.options.exportAll ? 'export ' : '';
        const declaration = `${exportKw}type ${genName} = ${item.typeText};`;
        return { sourceName: item.name, generatedName: genName, declaration };
    }

    // ── Function → type alias with call signature ───────────────────

    private generateFunctionType(item: InferredFunction): GeneratedType {
        const genName = this.applyNaming(capitalize(item.name));
        const exportKw = this.options.exportAll ? 'export ' : '';

        const typeParams =
            item.typeParameters.length > 0
                ? `<${item.typeParameters.join(', ')}>`
                : '';

        const params = item.parameters
            .map(p => {
                const opt = p.isOptional ? '?' : '';
                return `${p.name}${opt}: ${p.typeText}`;
            })
            .join(', ');

        const returnType = item.isAsync
            ? wrapPromise(item.returnTypeText)
            : item.returnTypeText;

        const declaration = `${exportKw}type ${genName} = ${typeParams}(${params}) => ${returnType};`;
        return { sourceName: item.name, generatedName: genName, declaration };
    }

    // ── Object → interface ──────────────────────────────────────────

    private generateObjectInterface(item: InferredObject): GeneratedType {
        const genName = this.applyNaming(capitalize(item.name));
        const exportKw = this.options.exportAll ? 'export ' : '';

        const members = item.properties
            .map(p => propertyToString(p))
            .map(line => `    ${line}`)
            .join('\n');

        const declaration = `${exportKw}interface ${genName} {\n${members}\n}`;
        return { sourceName: item.name, generatedName: genName, declaration };
    }

    // ── Class → interface ────────────────────────────────────────────

    private generateClassInterface(item: InferredClass): GeneratedType {
        const genName = this.applyNaming(capitalize(item.name));
        const exportKw = this.options.exportAll ? 'export ' : '';

        const typeParams =
            item.typeParameters.length > 0
                ? `<${item.typeParameters.join(', ')}>`
                : '';

        const lines: string[] = [];

        // Properties
        for (const p of item.properties) {
            lines.push(`    ${propertyToString(p)}`);
        }

        // Constructor params that act as properties
        for (const p of item.constructorParams) {
            if (p.isReadonly || item.properties.every(ip => ip.name !== p.name)) {
                if (!item.properties.some(ip => ip.name === p.name)) {
                    lines.push(`    ${propertyToString(p)}`);
                }
            }
        }

        // Methods
        for (const m of item.methods) {
            const mTypeParams = m.typeParameters.length > 0
                ? `<${m.typeParameters.join(', ')}>`
                : '';
            const params = m.parameters
                .map(p => {
                    const opt = p.isOptional ? '?' : '';
                    return `${p.name}${opt}: ${p.typeText}`;
                })
                .join(', ');
            const staticKw = m.isStatic ? 'static ' : '';
            lines.push(`    ${staticKw}${m.name}${mTypeParams}(${params}): ${m.returnTypeText};`);
        }

        const extendsClause = item.extendsType ? ` extends ${item.extendsType}` : '';
        const declaration = `${exportKw}interface ${genName}${typeParams}${extendsClause} {\n${lines.join('\n')}\n}`;
        return { sourceName: item.name, generatedName: genName, declaration };
    }

    // ── Naming helpers ──────────────────────────────────────────────

    private applyNaming(name: string): string {
        const prefix = this.options.namePrefix ?? '';
        const suffix = this.options.nameSuffix ?? '';
        return `${prefix}${name}${suffix}`;
    }
}

// ── Utility functions ───────────────────────────────────────────────

function capitalize(str: string): string {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function propertyToString(prop: InferredProperty): string {
    const readonly = prop.isReadonly ? 'readonly ' : '';
    const optional = prop.isOptional ? '?' : '';
    return `${readonly}${prop.name}${optional}: ${prop.typeText};`;
}

function wrapPromise(typeText: string): string {
    if (typeText.startsWith('Promise<')) return typeText;
    return `Promise<${typeText}>`;
}