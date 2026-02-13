import * as ts from 'typescript';
import * as path from 'path';
import {
    AnalyzerOptions,
    InferredItem,
    InferredVariable,
    InferredFunction,
    InferredObject,
    InferredClass,
    InferredMethod,
    InferredProperty,
} from '../types';

/**
 * TypeAnalyzer uses the TypeScript Compiler API to walk source files
 * and extract inferred type information for variables, functions and objects.
 */
export class TypeAnalyzer {
    private program!: ts.Program;
    private checker!: ts.TypeChecker;
    private items: InferredItem[] = [];
    private options: AnalyzerOptions;

    constructor(options: AnalyzerOptions = {}) {
        this.options = options;
    }

    // ── Public API ──────────────────────────────────────────────────

    /** Analyze one or more files and return all inferred items. */
    analyzeFiles(filePaths: string[]): InferredItem[] {
        this.items = [];
        const { program, checker } = this.createProgram(filePaths);
        this.program = program;
        this.checker = checker;

        for (const sourceFile of program.getSourceFiles()) {
            if (sourceFile.isDeclarationFile) continue;
            const normalized = path.resolve(sourceFile.fileName);
            if (!filePaths.some(fp => path.resolve(fp) === normalized)) continue;
            this.visit(sourceFile);
        }

        return this.items;
    }

    /** Convenience: analyse a single file. */
    analyzeFile(filePath: string): InferredItem[] {
        return this.analyzeFiles([filePath]);
    }

    /** Return items collected in the last analysis run. */
    getItems(): InferredItem[] {
        return this.items;
    }

    // ── Program creation ────────────────────────────────────────────

    private createProgram(filePaths: string[]): { program: ts.Program; checker: ts.TypeChecker } {
        let compilerOptions: ts.CompilerOptions = {
            target: ts.ScriptTarget.ESNext,
            module: ts.ModuleKind.CommonJS,
            strict: true,
            esModuleInterop: true,
            allowJs: true,
        };

        if (this.options.tsconfigPath) {
            const configFile = ts.readConfigFile(this.options.tsconfigPath, ts.sys.readFile);
            if (!configFile.error) {
                const parsed = ts.parseJsonConfigFileContent(
                    configFile.config,
                    ts.sys,
                    path.dirname(this.options.tsconfigPath),
                );
                compilerOptions = parsed.options;
            }
        }

        const program = ts.createProgram(filePaths, compilerOptions);
        const checker = program.getTypeChecker();
        return { program, checker };
    }

    // ── AST visitor ─────────────────────────────────────────────────

    private visit(node: ts.Node): void {
        if (ts.isVariableStatement(node)) {
            this.visitVariableStatement(node);
        } else if (ts.isFunctionDeclaration(node) && node.name) {
            this.visitFunctionDeclaration(node);
        } else if (ts.isClassDeclaration(node) && node.name) {
            this.visitClassDeclaration(node);
        } else if (ts.isExpressionStatement(node)) {
            // skip
        }

        ts.forEachChild(node, child => this.visit(child));
    }

    // ── Variable statements ─────────────────────────────────────────

    private visitVariableStatement(statement: ts.VariableStatement): void {
        for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name)) continue;

            const hasExplicitType = !!decl.type;
            if (hasExplicitType && !this.options.includeExplicitTypes) continue;

            const symbol = this.checker.getSymbolAtLocation(decl.name);
            if (!symbol) continue;

            const type = this.checker.getTypeOfSymbolAtLocation(symbol, decl);
            const typeText = this.checker.typeToString(
                type,
                decl,
                ts.TypeFormatFlags.NoTruncation,
            );
            const name = decl.name.text;
            const isConst =
                (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;

            // If the inferred type is an object literal, emit an InferredObject
            if (this.isObjectLiteralType(type) && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
                const properties = this.extractPropertiesFromType(type, decl);
                const obj: InferredObject = { kind: 'object', name, properties };
                this.items.push(obj);
            } else {
                const variable: InferredVariable = {
                    kind: 'variable',
                    name,
                    typeText,
                    isConst,
                    defaultValue: decl.initializer?.getText(),
                };
                this.items.push(variable);
            }
        }
    }

    // ── Function declarations ───────────────────────────────────────

    private visitFunctionDeclaration(node: ts.FunctionDeclaration): void {
        const name = node.name!.text;

        const hasExplicitReturn = !!node.type;
        const hasAllExplicitParams = node.parameters.every(p => !!p.type);
        if (hasExplicitReturn && hasAllExplicitParams && !this.options.includeExplicitTypes) return;

        const signature = this.checker.getSignatureFromDeclaration(node);
        if (!signature) return;

        const parameters: InferredProperty[] = node.parameters.map(param => {
            const paramSymbol = this.checker.getSymbolAtLocation(param.name as ts.Identifier);
            const paramType = paramSymbol
                ? this.checker.getTypeOfSymbolAtLocation(paramSymbol, param)
                : this.checker.getTypeAtLocation(param);
            return {
                name: (param.name as ts.Identifier).text,
                typeText: this.checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation),
                isOptional: !!param.questionToken || !!param.initializer,
                isReadonly: false,
                defaultValue: param.initializer?.getText(),
            };
        });

        const returnType = this.checker.getReturnTypeOfSignature(signature);
        const returnTypeText = this.checker.typeToString(returnType, node, ts.TypeFormatFlags.NoTruncation);

        const typeParameters = (node.typeParameters ?? []).map(tp => {
            let text = tp.name.text;
            if (tp.constraint) {
                text += ` extends ${tp.constraint.getText()}`;
            }
            return text;
        });

        const isExported = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

        const fn: InferredFunction = {
            kind: 'function',
            name,
            parameters,
            returnTypeText,
            typeParameters,
            isAsync: !!node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword),
            isExported,
        };
        this.items.push(fn);
    }

    // ── Class declarations ──────────────────────────────────────────

    private visitClassDeclaration(node: ts.ClassDeclaration): void {
        const name = node.name!.text;
        const isExported = (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0;

        // Type parameters
        const typeParameters = (node.typeParameters ?? []).map(tp => {
            let text = tp.name.text;
            if (tp.constraint) {
                text += ` extends ${tp.constraint.getText()}`;
            }
            return text;
        });

        // Heritage clauses (extends / implements)
        let extendsType: string | undefined;
        const implementsTypes: string[] = [];
        for (const clause of node.heritageClauses ?? []) {
            if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
                extendsType = clause.types.map(t => t.getText()).join(', ');
            } else if (clause.token === ts.SyntaxKind.ImplementsKeyword) {
                implementsTypes.push(...clause.types.map(t => t.getText()));
            }
        }

        // Constructor parameters
        const constructorParams: InferredProperty[] = [];
        const properties: InferredProperty[] = [];
        const methods: InferredMethod[] = [];

        for (const member of node.members) {
            if (ts.isConstructorDeclaration(member)) {
                for (const param of member.parameters) {
                    if (!ts.isIdentifier(param.name)) continue;
                    const paramSym = this.checker.getSymbolAtLocation(param.name);
                    const paramType = paramSym
                        ? this.checker.getTypeOfSymbolAtLocation(paramSym, param)
                        : this.checker.getTypeAtLocation(param);
                    constructorParams.push({
                        name: param.name.text,
                        typeText: this.checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation),
                        isOptional: !!param.questionToken || !!param.initializer,
                        isReadonly: this.hasModifier(param, ts.ModifierFlags.Readonly),
                        defaultValue: param.initializer?.getText(),
                    });
                }
            } else if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                const sym = this.checker.getSymbolAtLocation(member.name);
                if (!sym) continue;
                const type = this.checker.getTypeOfSymbolAtLocation(sym, member);
                properties.push({
                    name: member.name.text,
                    typeText: this.checker.typeToString(type, member, ts.TypeFormatFlags.NoTruncation),
                    isOptional: !!member.questionToken,
                    isReadonly: this.hasModifier(member, ts.ModifierFlags.Readonly),
                    defaultValue: member.initializer?.getText(),
                });
            } else if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                const sig = this.checker.getSignatureFromDeclaration(member);
                if (!sig) continue;
                const params: InferredProperty[] = member.parameters.map(p => {
                    const pSym = this.checker.getSymbolAtLocation(p.name as ts.Identifier);
                    const pType = pSym
                        ? this.checker.getTypeOfSymbolAtLocation(pSym, p)
                        : this.checker.getTypeAtLocation(p);
                    return {
                        name: (p.name as ts.Identifier).text,
                        typeText: this.checker.typeToString(pType, p, ts.TypeFormatFlags.NoTruncation),
                        isOptional: !!p.questionToken || !!p.initializer,
                        isReadonly: false,
                        defaultValue: p.initializer?.getText(),
                    };
                });
                const retType = this.checker.getReturnTypeOfSignature(sig);
                const methodTPs = (member.typeParameters ?? []).map(tp => {
                    let text = tp.name.text;
                    if (tp.constraint) text += ` extends ${tp.constraint.getText()}`;
                    return text;
                });
                methods.push({
                    name: member.name.text,
                    parameters: params,
                    returnTypeText: this.checker.typeToString(retType, member, ts.TypeFormatFlags.NoTruncation),
                    typeParameters: methodTPs,
                    isAsync: !!member.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword),
                    isStatic: this.hasModifier(member, ts.ModifierFlags.Static),
                    accessModifier: this.getAccessModifier(member),
                });
            }
        }

        const cls: InferredClass = {
            kind: 'class',
            name,
            constructorParams,
            properties,
            methods,
            typeParameters,
            extendsType,
            implementsTypes,
            isExported,
        };
        this.items.push(cls);
    }

    // ── Helpers ──────────────────────────────────────────────────────

    private hasModifier(node: ts.Node, flag: ts.ModifierFlags): boolean {
        return (ts.getCombinedModifierFlags(node as ts.Declaration) & flag) !== 0;
    }

    private getAccessModifier(node: ts.Node): 'public' | 'protected' | 'private' | undefined {
        const flags = ts.getCombinedModifierFlags(node as ts.Declaration);
        if (flags & ts.ModifierFlags.Private) return 'private';
        if (flags & ts.ModifierFlags.Protected) return 'protected';
        if (flags & ts.ModifierFlags.Public) return 'public';
        return undefined;
    }

    private isObjectLiteralType(type: ts.Type): boolean {
        return (type.flags & ts.TypeFlags.Object) !== 0 &&
            ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Anonymous) !== 0;
    }

    private extractPropertiesFromType(type: ts.Type, context: ts.Node): InferredProperty[] {
        const props = this.checker.getPropertiesOfType(type);
        return props.map(prop => {
            const propType = this.checker.getTypeOfSymbolAtLocation(prop, context);
            const declaration = prop.valueDeclaration;
            const isReadonly = declaration
                ? (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Readonly) !== 0
                : false;
            const isOptional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
            return {
                name: prop.name,
                typeText: this.checker.typeToString(propType, context, ts.TypeFormatFlags.NoTruncation),
                isOptional,
                isReadonly,
            };
        });
    }
}