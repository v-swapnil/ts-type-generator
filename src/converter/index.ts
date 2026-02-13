import * as ts from 'typescript';
import * as path from 'path';
import * as fs from 'fs';
import { ConverterOptions, ConversionResult } from '../types';

const DEFAULT_OPTIONS: ConverterOptions = {
    removeOriginal: false,
    stripTsDirectives: true,
    dryRun: false,
};

// ── Call-site analysis types ────────────────────────────────────────

/** Collected type info for a single parameter from all call sites. */
interface ParamCallInfo {
    /** All distinct type strings seen at call sites for this param. */
    types: Set<string>;
}

/** Per-function map of parameter index → call-site type info. */
type FunctionCallMap = Map<string, ParamCallInfo[]>;

/** Extracted props from JSX usage for a component. */
interface JsxPropInfo {
    name: string;
    types: Set<string>;
    isCallback: boolean;
}

/** Per-component map of prop name → type info, gathered from JSX elements. */
type ComponentPropsMap = Map<string, Map<string, JsxPropInfo>>;

/**
 * TypeConverter takes JavaScript files and converts them to TypeScript
 * by inserting inferred type annotations inline. Designed for migrating
 * legacy JS codebases (including files with `// @ts-nocheck`).
 *
 * Uses **call-site analysis** to infer concrete parameter types: if a
 * function is called in the same file, the types of the actual arguments
 * are collected and used instead of `any`.
 */
export class TypeConverter {
    private options: ConverterOptions;

    constructor(options: Partial<ConverterOptions> = {}) {
        this.options = { ...DEFAULT_OPTIONS, ...options };
    }

    // ── Public API ──────────────────────────────────────────────────

    /** Convert a single JS file to TS. */
    convertFile(filePath: string): ConversionResult {
        const resolvedPath = path.resolve(filePath);
        const sourceText = fs.readFileSync(resolvedPath, 'utf-8');

        const result = this.convertSource(sourceText, resolvedPath);

        if (!this.options.dryRun) {
            const outPath = this.getOutputPath(resolvedPath);
            fs.mkdirSync(path.dirname(outPath), { recursive: true });
            fs.writeFileSync(outPath, result.convertedSource, 'utf-8');
            result.outputPath = outPath;

            if (this.options.removeOriginal && outPath !== resolvedPath) {
                fs.unlinkSync(resolvedPath);
            }
        }

        return result;
    }

    /** Convert multiple JS files. */
    convertFiles(filePaths: string[]): ConversionResult[] {
        return filePaths.map(fp => this.convertFile(fp));
    }

    // ── Core conversion logic ───────────────────────────────────────

    private convertSource(sourceText: string, filePath: string): ConversionResult {
        const warnings: string[] = [];
        let annotationsAdded = 0;

        // Create a program with allowJs + checkJs so TS infers types in .js
        const compilerOptions: ts.CompilerOptions = {
            target: ts.ScriptTarget.ESNext,
            module: ts.ModuleKind.CommonJS,
            strict: false,          // non-strict to be lenient with JS patterns
            allowJs: true,
            checkJs: true,          // enables type inference inside JS
            esModuleInterop: true,
            jsx: ts.JsxEmit.React,  // enable JSX parsing for .jsx/.tsx files
            noEmit: true,
        };

        if (this.options.tsconfigPath) {
            const configFile = ts.readConfigFile(this.options.tsconfigPath, ts.sys.readFile);
            if (!configFile.error) {
                const parsed = ts.parseJsonConfigFileContent(
                    configFile.config,
                    ts.sys,
                    path.dirname(this.options.tsconfigPath),
                );
                Object.assign(compilerOptions, parsed.options, { allowJs: true, checkJs: true });
            }
        }

        // Create a virtual source file so we can work even if the file is .js
        const host = ts.createCompilerHost(compilerOptions);
        const originalGetSourceFile = host.getSourceFile;
        host.getSourceFile = (fileName, languageVersion, onError, shouldCreate) => {
            if (path.resolve(fileName) === path.resolve(filePath)) {
                return ts.createSourceFile(fileName, sourceText, languageVersion, true);
            }
            return originalGetSourceFile.call(host, fileName, languageVersion, onError, shouldCreate);
        };

        const program = ts.createProgram([filePath], compilerOptions, host);
        const checker = program.getTypeChecker();
        const sourceFile = program.getSourceFile(filePath);

        if (!sourceFile) {
            return {
                sourcePath: filePath,
                convertedSource: sourceText,
                annotationsAdded: 0,
                warnings: ['Could not parse source file.'],
            };
        }

        // ────────────────────────────────────────────────────────────
        // PASS 1: Call-site analysis
        //   Scan every call expression in the file. For each call to a
        //   function/arrow defined in the same file, record the argument
        //   types so we can replace `any` with real types later.
        // ────────────────────────────────────────────────────────────
        const callMap: FunctionCallMap = new Map();
        this.collectCallSiteTypes(sourceFile, checker, callMap);

        // ────────────────────────────────────────────────────────────
        // PASS 1b: JSX prop extraction
        //   Scan <ComponentName prop={value} /> elements and extract
        //   prop types from the attribute values.
        // ────────────────────────────────────────────────────────────
        const propsMap: ComponentPropsMap = new Map();
        this.collectJsxPropTypes(sourceFile, checker, propsMap);

        // ────────────────────────────────────────────────────────────
        // PASS 2: Annotation — build text edits
        // ────────────────────────────────────────────────────────────
        const edits: Array<{ pos: number; end: number; newText: string }> = [];
        // Track generated props interface text to prepend to the file
        const propsInterfaces: string[] = [];

        const visit = (node: ts.Node): void => {
            // ── Function declarations ───────────────────────────────
            if (ts.isFunctionDeclaration(node) && node.name) {
                const funcName = node.name.text;
                const sig = checker.getSignatureFromDeclaration(node);
                const isComponent = propsMap.has(funcName) && isLikelyReactComponent(node, checker, funcName);

                if (sig) {
                    // Annotate parameters
                    node.parameters.forEach((param, idx) => {
                        if (param.type) return; // already annotated

                        // ── React component: destructured props ─────
                        if (isComponent && ts.isObjectBindingPattern(param.name)) {
                            const propMap = propsMap.get(funcName)!;
                            // Generate an interface above the function
                            propsInterfaces.push(this.buildPropsInterface(funcName, propMap));

                            // Insert type after the closing }
                            edits.push({ pos: param.name.end, end: param.name.end, newText: `: ${funcName}Props` });
                            annotationsAdded++;
                            return;
                        }

                        // ── React component: plain `props` param ────
                        if (isComponent && ts.isIdentifier(param.name) && param.name.text === 'props') {
                            const propMap = propsMap.get(funcName)!;
                            propsInterfaces.push(this.buildPropsInterface(funcName, propMap));
                            edits.push({ pos: param.name.end, end: param.name.end, newText: `: ${funcName}Props` });
                            annotationsAdded++;
                            return;
                        }

                        // ── Normal parameter ────────────────────────
                        const paramSym = checker.getSymbolAtLocation(param.name as ts.Identifier);
                        if (!paramSym) return;
                        const paramType = checker.getTypeOfSymbolAtLocation(paramSym, param);
                        let typeStr = checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation);

                        // If the checker says `any`, try call-site analysis
                        if (typeStr === 'any') {
                            const callType = this.resolveFromCallSites(callMap, funcName, idx);
                            if (callType) {
                                typeStr = callType;
                            } else {
                                warnings.push(`Parameter '${(param.name as ts.Identifier).text}' in '${funcName}' inferred as 'any'.`);
                            }
                        }

                        const insertPos = param.questionToken
                            ? param.questionToken.end
                            : param.name.end;
                        edits.push({ pos: insertPos, end: insertPos, newText: `: ${typeStr}` });
                        annotationsAdded++;
                    });

                    // Annotate return type
                    if (!node.type) {
                        const retType = checker.getReturnTypeOfSignature(sig);
                        let retStr = checker.typeToString(retType, node, ts.TypeFormatFlags.NoTruncation);
                        if (node.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) {
                            if (!retStr.startsWith('Promise<')) {
                                retStr = `Promise<${retStr}>`;
                            }
                        }
                        const closeParenToken = findCloseParenAfterParams(node, sourceFile!);
                        if (closeParenToken !== -1) {
                            edits.push({ pos: closeParenToken, end: closeParenToken, newText: `: ${retStr}` });
                            annotationsAdded++;
                        }
                    }
                }
            }

            // ── Arrow functions / function expressions assigned to const ──
            if (ts.isVariableDeclaration(node) && node.initializer &&
                (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
                const funcExpr = node.initializer;
                const funcName = ts.isIdentifier(node.name) ? node.name.text : undefined;
                const isComponent = funcName ? propsMap.has(funcName) && isLikelyReactComponent(funcExpr, checker, funcName) : false;

                if (!node.type) {
                    const sig = checker.getSignatureFromDeclaration(funcExpr);
                    if (sig) {
                        // Annotate parameters
                        funcExpr.parameters.forEach((param, idx) => {
                            if (param.type) return;

                            // ── React component: destructured props ─
                            if (isComponent && funcName && ts.isObjectBindingPattern(param.name)) {
                                const propMap = propsMap.get(funcName)!;
                                propsInterfaces.push(this.buildPropsInterface(funcName, propMap));
                                edits.push({ pos: param.name.end, end: param.name.end, newText: `: ${funcName}Props` });
                                annotationsAdded++;
                                return;
                            }

                            // ── React component: plain `props` param ─
                            if (isComponent && funcName && ts.isIdentifier(param.name) && param.name.text === 'props') {
                                const propMap = propsMap.get(funcName)!;
                                propsInterfaces.push(this.buildPropsInterface(funcName, propMap));
                                edits.push({ pos: param.name.end, end: param.name.end, newText: `: ${funcName}Props` });
                                annotationsAdded++;
                                return;
                            }

                            const paramSym = checker.getSymbolAtLocation(param.name as ts.Identifier);
                            if (!paramSym) return;
                            const paramType = checker.getTypeOfSymbolAtLocation(paramSym, param);
                            let typeStr = checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation);

                            if (typeStr === 'any' && funcName) {
                                const callType = this.resolveFromCallSites(callMap, funcName, idx);
                                if (callType) {
                                    typeStr = callType;
                                } else {
                                    warnings.push(`Parameter '${(param.name as ts.Identifier).text}' in arrow function '${funcName}' inferred as 'any'.`);
                                }
                            } else if (typeStr === 'any') {
                                warnings.push(`Parameter '${(param.name as ts.Identifier).text}' in anonymous function inferred as 'any'.`);
                            }

                            const insertPos = param.questionToken
                                ? param.questionToken.end
                                : param.name.end;
                            edits.push({ pos: insertPos, end: insertPos, newText: `: ${typeStr}` });
                            annotationsAdded++;
                        });

                        // Return type
                        if (!funcExpr.type) {
                            const retType = checker.getReturnTypeOfSignature(sig);
                            let retStr = checker.typeToString(retType, funcExpr, ts.TypeFormatFlags.NoTruncation);
                            const isAsync = funcExpr.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword);
                            if (isAsync && !retStr.startsWith('Promise<')) {
                                retStr = `Promise<${retStr}>`;
                            }
                            const closeP = findCloseParenAfterParams(funcExpr, sourceFile!);
                            if (closeP !== -1) {
                                edits.push({ pos: closeP, end: closeP, newText: `: ${retStr}` });
                                annotationsAdded++;
                            }
                        }
                    }
                }
            }

            // ── useState() generic insertion ────────────────────────
            //   Detects `const [x, setX] = useState(initialValue)` and
            //   inserts a generic type argument: `useState<Type>(...)`.
            if (ts.isVariableDeclaration(node) &&
                node.initializer &&
                ts.isCallExpression(node.initializer) &&
                ts.isIdentifier(node.initializer.expression) &&
                node.initializer.expression.text === 'useState' &&
                !node.initializer.typeArguments) {

                const args = node.initializer.arguments;
                if (args.length > 0) {
                    const generic = inferUseStateGeneric(args[0], checker);
                    if (generic) {
                        // Insert generic right after "useState"
                        const callExpr = node.initializer;
                        const funcEnd = callExpr.expression.end;
                        edits.push({ pos: funcEnd, end: funcEnd, newText: generic });
                        annotationsAdded++;
                    }
                }
            }

            // ── Variable declarations (non-function) ────────────────
            if (ts.isVariableDeclaration(node) &&
                !node.type &&
                node.initializer &&
                !ts.isArrowFunction(node.initializer) &&
                !ts.isFunctionExpression(node.initializer) &&
                ts.isIdentifier(node.name)) {

                const sym = checker.getSymbolAtLocation(node.name);
                if (sym) {
                    const type = checker.getTypeOfSymbolAtLocation(sym, node);
                    const typeStr = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation);

                    const stmt = node.parent;
                    const isConst = ts.isVariableDeclarationList(stmt) &&
                        (stmt.flags & ts.NodeFlags.Const) !== 0;

                    if (!isConst || isComplexType(typeStr)) {
                        edits.push({ pos: node.name.end, end: node.name.end, newText: `: ${typeStr}` });
                        annotationsAdded++;
                    }
                }
            }

            // ── Class declarations ──────────────────────────────────
            if (ts.isClassDeclaration(node)) {
                for (const member of node.members) {
                    // Constructor parameters
                    if (ts.isConstructorDeclaration(member)) {
                        const className = node.name?.text ?? '<anonymous>';
                        const ctorSig = checker.getSignatureFromDeclaration(member);
                        member.parameters.forEach((param, idx) => {
                            if (param.type) return;
                            if (!ts.isIdentifier(param.name)) return;
                            const paramSym = checker.getSymbolAtLocation(param.name);
                            if (!paramSym) return;
                            const paramType = checker.getTypeOfSymbolAtLocation(paramSym, param);
                            let typeStr = checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation);

                            if (typeStr === 'any') {
                                // Try call-site for `new ClassName(...)`
                                const callType = this.resolveFromCallSites(callMap, className, idx);
                                if (callType) {
                                    typeStr = callType;
                                } else {
                                    warnings.push(`Constructor param '${param.name.text}' in '${className}' inferred as 'any'.`);
                                }
                            }

                            const insertPos = param.questionToken
                                ? param.questionToken.end
                                : param.name.end;
                            edits.push({ pos: insertPos, end: insertPos, newText: `: ${typeStr}` });
                            annotationsAdded++;
                        });
                    }

                    // Properties without type annotations
                    if (ts.isPropertyDeclaration(member) && ts.isIdentifier(member.name)) {
                        if (!member.type) {
                            const sym = checker.getSymbolAtLocation(member.name);
                            if (sym) {
                                const type = checker.getTypeOfSymbolAtLocation(sym, member);
                                const typeStr = checker.typeToString(type, member, ts.TypeFormatFlags.NoTruncation);
                                edits.push({ pos: member.name.end, end: member.name.end, newText: `: ${typeStr}` });
                                annotationsAdded++;
                            }
                        }
                    }

                    // Method parameters and return types
                    if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
                        const methodName = member.name.text;
                        const sig = checker.getSignatureFromDeclaration(member);
                        if (sig) {
                            member.parameters.forEach((param, idx) => {
                                if (param.type) return;
                                if (!ts.isIdentifier(param.name)) return;
                                const paramSym = checker.getSymbolAtLocation(param.name);
                                if (!paramSym) return;
                                const paramType = checker.getTypeOfSymbolAtLocation(paramSym, param);
                                let typeStr = checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation);

                                if (typeStr === 'any') {
                                    // Try call-site analysis for method calls: obj.method(...)
                                    const callType = this.resolveFromCallSites(callMap, methodName, idx);
                                    if (callType) {
                                        typeStr = callType;
                                    } else {
                                        warnings.push(`Parameter '${param.name.text}' in method '${methodName}' inferred as 'any'.`);
                                    }
                                }

                                const insertPos = param.questionToken
                                    ? param.questionToken.end
                                    : param.name.end;
                                edits.push({ pos: insertPos, end: insertPos, newText: `: ${typeStr}` });
                                annotationsAdded++;
                            });

                            // Return type
                            if (!member.type) {
                                const retType = checker.getReturnTypeOfSignature(sig);
                                let retStr = checker.typeToString(retType, member, ts.TypeFormatFlags.NoTruncation);
                                const isAsync = member.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword);
                                if (isAsync && !retStr.startsWith('Promise<')) {
                                    retStr = `Promise<${retStr}>`;
                                }
                                const closeP = findCloseParenAfterParams(member, sourceFile!);
                                if (closeP !== -1) {
                                    edits.push({ pos: closeP, end: closeP, newText: `: ${retStr}` });
                                    annotationsAdded++;
                                }
                            }
                        }
                    }

                    // Getter return types
                    if (ts.isGetAccessorDeclaration(member) && ts.isIdentifier(member.name)) {
                        if (!member.type) {
                            const sig = checker.getSignatureFromDeclaration(member);
                            if (sig) {
                                const retType = checker.getReturnTypeOfSignature(sig);
                                const retStr = checker.typeToString(retType, member, ts.TypeFormatFlags.NoTruncation);
                                const closeP = findCloseParenAfterParams(member, sourceFile!);
                                if (closeP !== -1) {
                                    edits.push({ pos: closeP, end: closeP, newText: `: ${retStr}` });
                                    annotationsAdded++;
                                }
                            }
                        }
                    }

                    // Setter parameter types
                    if (ts.isSetAccessorDeclaration(member) && ts.isIdentifier(member.name)) {
                        for (const param of member.parameters) {
                            if (param.type) continue;
                            if (!ts.isIdentifier(param.name)) continue;
                            const paramSym = checker.getSymbolAtLocation(param.name);
                            if (!paramSym) continue;
                            const paramType = checker.getTypeOfSymbolAtLocation(paramSym, param);
                            const typeStr = checker.typeToString(paramType, param, ts.TypeFormatFlags.NoTruncation);
                            edits.push({ pos: param.name.end, end: param.name.end, newText: `: ${typeStr}` });
                            annotationsAdded++;
                        }
                    }
                }
            }

            ts.forEachChild(node, visit);
        };

        visit(sourceFile);

        // Apply edits in reverse position order
        edits.sort((a, b) => b.pos - a.pos);
        let result = sourceText;
        for (const edit of edits) {
            result = result.slice(0, edit.pos) + edit.newText + result.slice(edit.end);
        }

        // Insert generated props interfaces at the top of the file
        // (after any import/require statements)
        if (propsInterfaces.length > 0) {
            const interfaceBlock = '\n' + propsInterfaces.join('\n\n') + '\n';
            // Find the last import/require line to insert after it
            const lines = result.split('\n');
            let insertLine = 0;
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i].trim();
                if (line.startsWith('import ') || line.startsWith('const ') && line.includes('require(') ||
                    line.startsWith('const {') && lines.slice(i).join('\n').includes('require(')) {
                    insertLine = i + 1;
                }
            }
            lines.splice(insertLine, 0, interfaceBlock);
            result = lines.join('\n');
        }

        // Strip TS directives
        if (this.options.stripTsDirectives) {
            result = result.replace(/^\s*\/\/\s*@ts-nocheck\s*\n?/gm, '');
            result = result.replace(/^\s*\/\/\s*@ts-ignore\s*\n?/gm, '');
            result = result.replace(/^\s*\/\/\s*@ts-expect-error\s*\n?/gm, '');
        }

        return {
            sourcePath: filePath,
            convertedSource: result,
            annotationsAdded,
            warnings,
        };
    }

    // ── JSX prop collection (Pass 1b) ─────────────────────────────

    /**
     * Walk the AST looking for JSX elements (<Component prop={val} />).
     * For each attribute, record the prop name and its inferred type so
     * we can later build a typed props parameter for the component.
     */
    private collectJsxPropTypes(
        sourceFile: ts.SourceFile,
        checker: ts.TypeChecker,
        propsMap: ComponentPropsMap,
    ): void {
        const walk = (node: ts.Node): void => {
            // <Component ... /> or <Component ...>...</Component>
            const tagNameNode = ts.isJsxSelfClosingElement(node)
                ? node.tagName
                : ts.isJsxOpeningElement(node)
                    ? node.tagName
                    : undefined;

            if (tagNameNode && ts.isIdentifier(tagNameNode)) {
                const componentName = tagNameNode.text;
                // Only process PascalCase names (React component convention)
                if (componentName[0] !== componentName[0].toUpperCase()) {
                    ts.forEachChild(node, walk);
                    return;
                }

                const attrs = ts.isJsxSelfClosingElement(node)
                    ? node.attributes
                    : (node as ts.JsxOpeningElement).attributes;

                if (!propsMap.has(componentName)) {
                    propsMap.set(componentName, new Map());
                }
                const propMap = propsMap.get(componentName)!;

                for (const attr of attrs.properties) {
                    if (!ts.isJsxAttribute(attr) || !attr.name) continue;
                    // attr.name can be Identifier or JsxNamespacedName
                    if (!ts.isIdentifier(attr.name)) continue;
                    const propName = attr.name.text;

                    if (!propMap.has(propName)) {
                        propMap.set(propName, { name: propName, types: new Set(), isCallback: false });
                    }
                    const info = propMap.get(propName)!;

                    if (attr.initializer) {
                        if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression) {
                            const expr = attr.initializer.expression;
                            const exprType = checker.getTypeAtLocation(expr);
                            let typeStr = checker.typeToString(exprType, expr, ts.TypeFormatFlags.NoTruncation);
                            typeStr = widenLiteralType(typeStr, exprType);

                            // Detect callback props
                            if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) {
                                info.isCallback = true;
                                // Build a proper callback signature
                                const sig = checker.getSignatureFromDeclaration(expr);
                                if (sig) {
                                    const retType = checker.getReturnTypeOfSignature(sig);
                                    const retStr = checker.typeToString(retType, expr, ts.TypeFormatFlags.NoTruncation);
                                    const params = expr.parameters.map((p, i) => {
                                        const pName = ts.isIdentifier(p.name) ? p.name.text : `arg${i}`;
                                        const pType = checker.getTypeAtLocation(p);
                                        let pStr = checker.typeToString(pType, p, ts.TypeFormatFlags.NoTruncation);
                                        pStr = widenLiteralType(pStr, pType);
                                        return `${pName}: ${pStr}`;
                                    });
                                    typeStr = `(${params.join(', ')}) => ${retStr}`;
                                }
                            }

                            // Widen array literal types
                            if (ts.isArrayLiteralExpression(expr)) {
                                typeStr = widenArrayType(typeStr);
                            }

                            info.types.add(typeStr);
                        } else if (ts.isStringLiteral(attr.initializer)) {
                            // Plain string value:  prop="hello"
                            info.types.add('string');
                        }
                    } else {
                        // Boolean shorthand: <Comp active /> means active={true}
                        info.types.add('boolean');
                    }
                }
            }

            ts.forEachChild(node, walk);
        };

        walk(sourceFile);
    }

    /**
     * Build a TypeScript type string from the collected JSX prop info.
     * Returns something like `{ name: string; email: string; isAdmin: boolean }`.
     */
    private buildPropsType(propMap: Map<string, JsxPropInfo>): string {
        const entries: string[] = [];
        for (const [name, info] of propMap) {
            const types = [...info.types];
            const typeStr = types.length === 0 ? 'any' :
                            types.length === 1 ? types[0] :
                            types.join(' | ');
            entries.push(`${name}: ${typeStr}`);
        }
        return `{ ${entries.join('; ')} }`;
    }

    /**
     * Build a formatted interface declaration from the collected JSX prop info.
     */
    private buildPropsInterface(componentName: string, propMap: Map<string, JsxPropInfo>): string {
        const lines: string[] = [`interface ${componentName}Props {`];
        for (const [name, info] of propMap) {
            const types = [...info.types];
            const typeStr = types.length === 0 ? 'any' :
                            types.length === 1 ? types[0] :
                            types.join(' | ');
            lines.push(`  ${name}: ${typeStr};`);
        }
        lines.push('}');
        return lines.join('\n');
    }

    // ── Call-site collection (Pass 1) ───────────────────────────────

    /**
     * Walk the AST looking for CallExpressions. For each call to a
     * locally-defined function, record the types of the arguments.
     */
    private collectCallSiteTypes(
        sourceFile: ts.SourceFile,
        checker: ts.TypeChecker,
        callMap: FunctionCallMap,
    ): void {
        const walk = (node: ts.Node): void => {
            // Regular function/method calls: foo(...), obj.method(...)
            if (ts.isCallExpression(node)) {
                const funcName = this.getCalledFunctionName(node);
                if (funcName && this.isSymbolDefinedInFile(funcName, sourceFile)) {
                    this.recordCallArgs(node.arguments, funcName, checker, callMap);
                }
            }

            // Constructor calls: new ClassName(...)
            if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
                const className = node.expression.text;
                if (this.isSymbolDefinedInFile(className, sourceFile) && node.arguments) {
                    this.recordCallArgs(node.arguments, className, checker, callMap);
                }
            }

            ts.forEachChild(node, walk);
        };

        walk(sourceFile);
    }

    /** Record argument types for a call to a named function/constructor. */
    private recordCallArgs(
        args: ts.NodeArray<ts.Expression>,
        name: string,
        checker: ts.TypeChecker,
        callMap: FunctionCallMap,
    ): void {
        const argTypes: Array<{ index: number; typeStr: string }> = [];

        args.forEach((arg, idx) => {
            const argType = checker.getTypeAtLocation(arg);
            let typeStr = checker.typeToString(argType, arg, ts.TypeFormatFlags.NoTruncation);
            typeStr = widenLiteralType(typeStr, argType);

            if (typeStr !== 'any') {
                argTypes.push({ index: idx, typeStr });
            }
        });

        if (argTypes.length > 0) {
            if (!callMap.has(name)) {
                callMap.set(name, []);
            }
            const params = callMap.get(name)!;

            for (const { index, typeStr } of argTypes) {
                while (params.length <= index) {
                    params.push({ types: new Set() });
                }
                params[index].types.add(typeStr);
            }
        }
    }

    /**
     * Extract the simple function name from a call expression.
     * Handles `foo(...)` and `foo.bar(...)` (returns only `foo` for
     * top-level, `bar` for methods — though we mainly target top-level).
     */
    private getCalledFunctionName(call: ts.CallExpression): string | undefined {
        if (ts.isIdentifier(call.expression)) {
            return call.expression.text;
        }
        // For property access like `obj.method()`, return the method name
        if (ts.isPropertyAccessExpression(call.expression) &&
            ts.isIdentifier(call.expression.name)) {
            return call.expression.name.text;
        }
        return undefined;
    }

    /**
     * Check whether a name corresponds to a function, const-function,
     * or class declared in the given source file (not an import).
     */
    private isSymbolDefinedInFile(name: string, sourceFile: ts.SourceFile): boolean {
        let found = false;
        const check = (node: ts.Node): void => {
            if (found) return;

            // function foo() {}
            if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
                found = true;
                return;
            }

            // class Foo {}
            if (ts.isClassDeclaration(node) && node.name?.text === name) {
                found = true;
                return;
            }

            // const foo = (...) => ...  or  const foo = function(...) {}
            if (ts.isVariableStatement(node)) {
                for (const decl of node.declarationList.declarations) {
                    if (ts.isIdentifier(decl.name) && decl.name.text === name &&
                        decl.initializer &&
                        (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) {
                        found = true;
                        return;
                    }
                }
            }

            ts.forEachChild(node, check);
        };

        ts.forEachChild(sourceFile, check);
        return found;
    }

    // ── Call-site resolution ────────────────────────────────────────

    /**
     * Look up the call-site-inferred type for a given function parameter.
     * If multiple call sites provide different types, produce a union.
     * Returns undefined if no call-site info is available.
     */
    private resolveFromCallSites(
        callMap: FunctionCallMap,
        funcName: string,
        paramIndex: number,
    ): string | undefined {
        const params = callMap.get(funcName);
        if (!params || paramIndex >= params.length) return undefined;

        const info = params[paramIndex];
        if (info.types.size === 0) return undefined;

        const types = [...info.types];
        if (types.length === 1) return types[0];

        // Multiple distinct types → union
        return types.join(' | ');
    }

    // ── Path helpers ────────────────────────────────────────────────

    private getOutputPath(sourcePath: string): string {
        const ext = path.extname(sourcePath);
        const base = sourcePath.slice(0, -ext.length);
        const newExt = ext === '.jsx' ? '.tsx' : '.ts';
        const tsPath = base + newExt;

        if (this.options.outDir) {
            const relPath = path.relative(process.cwd(), tsPath);
            return path.join(this.options.outDir, relPath);
        }

        return tsPath;
    }
}

// ── Utility functions ───────────────────────────────────────────────

/**
 * Find the position right after the closing `)` of a function/method's parameter list.
 */
function findCloseParenAfterParams(
    node: ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration | ts.ConstructorDeclaration,
    sourceFile: ts.SourceFile,
): number {
    const params = node.parameters;
    if (params.length === 0) {
        const text = sourceFile.text;
        const start = node.pos;
        const openParen = text.indexOf('(', start);
        if (openParen !== -1) {
            const closeParen = text.indexOf(')', openParen);
            if (closeParen !== -1) return closeParen + 1;
        }
        return -1;
    }

    const lastParam = params[params.length - 1];
    const text = sourceFile.text;
    const closeParen = text.indexOf(')', lastParam.end);
    if (closeParen !== -1) return closeParen + 1;
    return -1;
}

/** Returns true for types that are worth annotating even on a const. */
function isComplexType(typeStr: string): boolean {
    return typeStr.includes('{') ||
        typeStr.includes('[]') ||
        typeStr.includes('<') ||
        typeStr.includes('|') ||
        typeStr.includes('&');
}

/**
 * Widen string/number/boolean literal types to their base types.
 * e.g. `"hello"` → `string`, `42` → `number`, `true` → `boolean`.
 * Keeps non-literal types as-is.
 */
function widenLiteralType(typeStr: string, type: ts.Type): string {
    if (type.isStringLiteral()) return 'string';
    if (type.isNumberLiteral()) return 'number';
    if (type.flags & ts.TypeFlags.BooleanLiteral) return 'boolean';
    // Widen `"foo" | "bar"` style types — if all members are string literals
    if (type.isUnion()) {
        const memberTypes = type.types;
        const allString = memberTypes.every(t => t.isStringLiteral());
        if (allString) return 'string';
        const allNumber = memberTypes.every(t => t.isNumberLiteral());
        if (allNumber) return 'number';
        const allBool = memberTypes.every(t => (t.flags & ts.TypeFlags.BooleanLiteral) !== 0);
        if (allBool) return 'boolean';
    }
    return typeStr;
}

/**
 * Widen overly-specific array types like `({ id: number; name: string; price: number; })[]`
 * keeps as-is because it's already useful, but normalises purely literal-member arrays.
 */
function widenArrayType(typeStr: string): string {
    // Already a useful type — keep it
    return typeStr;
}

/**
 * Detect if a node looks like a React function component.
 * Uses multiple heuristics since JS files won't have React types:
 *  - PascalCase function name
 *  - Returns JSX (checker may say JSX.Element, or body contains JSX)
 *  - Single parameter (or destructured object parameter)
 */
function isLikelyReactComponent(
    node: ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression,
    checker: ts.TypeChecker,
    funcName?: string,
): boolean {
    // Must be PascalCase
    const name = funcName ?? (ts.isFunctionDeclaration(node) && node.name ? node.name.text : undefined);
    if (!name || name[0] !== name[0].toUpperCase() || name[0] === name[0].toLowerCase()) return false;

    // Check return type from checker
    const sig = checker.getSignatureFromDeclaration(node);
    if (sig) {
        const retType = checker.getReturnTypeOfSignature(sig);
        const retStr = checker.typeToString(retType);
        if (retStr.includes('Element') || retStr.includes('ReactNode') || retStr.includes('JSX')) {
            return true;
        }
    }

    // Fallback: scan the function body for JSX syntax nodes
    if (node.body) {
        let hasJsx = false;
        const scanForJsx = (n: ts.Node): void => {
            if (hasJsx) return;
            if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
                hasJsx = true;
                return;
            }
            ts.forEachChild(n, scanForJsx);
        };
        scanForJsx(node.body);
        if (hasJsx) return true;
    }

    return false;
}

/**
 * Infer a useState generic type from the initial value expression.
 * Returns the generic string (including angle brackets) or undefined.
 */
function inferUseStateGeneric(initializer: ts.Expression, checker: ts.TypeChecker): string | undefined {
    const type = checker.getTypeAtLocation(initializer);
    const typeStr = checker.typeToString(type, initializer, ts.TypeFormatFlags.NoTruncation);

    // null → no generic (user must specify)
    if (typeStr === 'null') return undefined;

    // "" → string
    if (ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer)) {
        return '<string>';
    }

    // number literal → number
    if (ts.isNumericLiteral(initializer)) {
        return '<number>';
    }

    // boolean literal → boolean
    if (initializer.kind === ts.SyntaxKind.TrueKeyword || initializer.kind === ts.SyntaxKind.FalseKeyword) {
        return '<boolean>';
    }

    // [] → the checker may say `never[]`; use `any[]` instead
    if (ts.isArrayLiteralExpression(initializer) && initializer.elements.length === 0) {
        return '<any[]>';
    }

    // Array with elements — the checker will give a useful type
    if (ts.isArrayLiteralExpression(initializer) && initializer.elements.length > 0) {
        return `<${typeStr}>`;
    }

    // Object literal → use the checker's full type
    if (ts.isObjectLiteralExpression(initializer)) {
        return `<${typeStr}>`;
    }

    // Other non-any types → use as-is
    if (typeStr !== 'any') {
        return `<${typeStr}>`;
    }

    return undefined;
}
