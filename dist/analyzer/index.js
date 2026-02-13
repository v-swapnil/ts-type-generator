"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.TypeAnalyzer = void 0;
const ts = __importStar(require("typescript"));
const path = __importStar(require("path"));
/**
 * TypeAnalyzer uses the TypeScript Compiler API to walk source files
 * and extract inferred type information for variables, functions and objects.
 */
class TypeAnalyzer {
    constructor(options = {}) {
        this.items = [];
        this.options = options;
    }
    // ── Public API ──────────────────────────────────────────────────
    /** Analyze one or more files and return all inferred items. */
    analyzeFiles(filePaths) {
        this.items = [];
        const { program, checker } = this.createProgram(filePaths);
        this.program = program;
        this.checker = checker;
        for (const sourceFile of program.getSourceFiles()) {
            if (sourceFile.isDeclarationFile)
                continue;
            const normalized = path.resolve(sourceFile.fileName);
            if (!filePaths.some(fp => path.resolve(fp) === normalized))
                continue;
            this.visit(sourceFile);
        }
        return this.items;
    }
    /** Convenience: analyse a single file. */
    analyzeFile(filePath) {
        return this.analyzeFiles([filePath]);
    }
    /** Return items collected in the last analysis run. */
    getItems() {
        return this.items;
    }
    // ── Program creation ────────────────────────────────────────────
    createProgram(filePaths) {
        let compilerOptions = {
            target: ts.ScriptTarget.ESNext,
            module: ts.ModuleKind.CommonJS,
            strict: true,
            esModuleInterop: true,
            allowJs: true,
        };
        if (this.options.tsconfigPath) {
            const configFile = ts.readConfigFile(this.options.tsconfigPath, ts.sys.readFile);
            if (!configFile.error) {
                const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, path.dirname(this.options.tsconfigPath));
                compilerOptions = parsed.options;
            }
        }
        const program = ts.createProgram(filePaths, compilerOptions);
        const checker = program.getTypeChecker();
        return { program, checker };
    }
    // ── AST visitor ─────────────────────────────────────────────────
    visit(node) {
        if (ts.isVariableStatement(node)) {
            this.visitVariableStatement(node);
        }
        else if (ts.isFunctionDeclaration(node) && node.name) {
            this.visitFunctionDeclaration(node);
        }
        else if (ts.isClassDeclaration(node) && node.name) {
            this.visitClassDeclaration(node);
        }
        else if (ts.isExpressionStatement(node)) {
            // skip
        }
        ts.forEachChild(node, child => this.visit(child));
    }
    // ── Variable statements ─────────────────────────────────────────
    visitVariableStatement(statement) {
        for (const decl of statement.declarationList.declarations) {
            if (!ts.isIdentifier(decl.name))
                continue;
            const hasExplicitType = !!decl.type;
            if (hasExplicitType && !this.options.includeExplicitTypes)
                continue;
            const symbol = this.checker.getSymbolAtLocation(decl.name);
            if (!symbol)
                continue;
            const type = this.checker.getTypeOfSymbolAtLocation(symbol, decl);
            const typeText = this.checker.typeToString(type, decl, ts.TypeFormatFlags.NoTruncation);
            const name = decl.name.text;
            const isConst = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
            // If the inferred type is an object literal, emit an InferredObject
            if (this.isObjectLiteralType(type) && decl.initializer && ts.isObjectLiteralExpression(decl.initializer)) {
                const properties = this.extractPropertiesFromType(type, decl);
                const obj = { kind: 'object', name, properties };
                this.items.push(obj);
            }
            else {
                const variable = {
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
    visitFunctionDeclaration(node) {
        const name = node.name.text;
        const hasExplicitReturn = !!node.type;
        const hasAllExplicitParams = node.parameters.every(p => !!p.type);
        if (hasExplicitReturn && hasAllExplicitParams && !this.options.includeExplicitTypes)
            return;
        const signature = this.checker.getSignatureFromDeclaration(node);
        if (!signature)
            return;
        const parameters = node.parameters.map(param => {
            const paramSymbol = this.checker.getSymbolAtLocation(param.name);
            const paramType = paramSymbol
                ? this.checker.getTypeOfSymbolAtLocation(paramSymbol, param)
                : this.checker.getTypeAtLocation(param);
            return {
                name: param.name.text,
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
        const fn = {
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
    visitClassDeclaration(node) {
        const name = node.name.text;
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
        let extendsType;
        const implementsTypes = [];
        for (const clause of node.heritageClauses ?? []) {
            if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
                extendsType = clause.types.map(t => t.getText()).join(', ');
            }
            else if (clause.token === ts.SyntaxKind.ImplementsKeyword) {
                implementsTypes.push(...clause.types.map(t => t.getText()));
            }
        }
        // Constructor parameters
        const constructorParams = [];
        const properties = [];
        const methods = [];
        for (const member of node.members) {
            if (ts.isConstructorDeclaration(member)) {
                for (const param of member.parameters) {
                    if (!ts.isIdentifier(param.name))
                        continue;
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
            }
            else if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                const sym = this.checker.getSymbolAtLocation(member.name);
                if (!sym)
                    continue;
                const type = this.checker.getTypeOfSymbolAtLocation(sym, member);
                properties.push({
                    name: member.name.text,
                    typeText: this.checker.typeToString(type, member, ts.TypeFormatFlags.NoTruncation),
                    isOptional: !!member.questionToken,
                    isReadonly: this.hasModifier(member, ts.ModifierFlags.Readonly),
                    defaultValue: member.initializer?.getText(),
                });
            }
            else if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                const sig = this.checker.getSignatureFromDeclaration(member);
                if (!sig)
                    continue;
                const params = member.parameters.map(p => {
                    const pSym = this.checker.getSymbolAtLocation(p.name);
                    const pType = pSym
                        ? this.checker.getTypeOfSymbolAtLocation(pSym, p)
                        : this.checker.getTypeAtLocation(p);
                    return {
                        name: p.name.text,
                        typeText: this.checker.typeToString(pType, p, ts.TypeFormatFlags.NoTruncation),
                        isOptional: !!p.questionToken || !!p.initializer,
                        isReadonly: false,
                        defaultValue: p.initializer?.getText(),
                    };
                });
                const retType = this.checker.getReturnTypeOfSignature(sig);
                const methodTPs = (member.typeParameters ?? []).map(tp => {
                    let text = tp.name.text;
                    if (tp.constraint)
                        text += ` extends ${tp.constraint.getText()}`;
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
        const cls = {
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
    hasModifier(node, flag) {
        return (ts.getCombinedModifierFlags(node) & flag) !== 0;
    }
    getAccessModifier(node) {
        const flags = ts.getCombinedModifierFlags(node);
        if (flags & ts.ModifierFlags.Private)
            return 'private';
        if (flags & ts.ModifierFlags.Protected)
            return 'protected';
        if (flags & ts.ModifierFlags.Public)
            return 'public';
        return undefined;
    }
    isObjectLiteralType(type) {
        return (type.flags & ts.TypeFlags.Object) !== 0 &&
            (type.objectFlags & ts.ObjectFlags.Anonymous) !== 0;
    }
    extractPropertiesFromType(type, context) {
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
exports.TypeAnalyzer = TypeAnalyzer;
//# sourceMappingURL=index.js.map