#!/usr/bin/env node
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
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TypeConverter = exports.TypeGenerator = exports.TypeAnalyzer = void 0;
exports.run = run;
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const analyzer_1 = require("./analyzer");
const generator_1 = require("./generator");
const converter_1 = require("./converter");
function parseArgs(argv) {
    const args = {
        files: [],
        mode: 'stdout',
        exportAll: true,
        includeExplicit: false,
        convert: false,
        removeOriginal: false,
        dryRun: false,
    };
    let i = 2; // skip node and script path
    while (i < argv.length) {
        const arg = argv[i];
        switch (arg) {
            case '--convert':
            case '-c':
                args.convert = true;
                break;
            case '--remove-original':
                args.removeOriginal = true;
                break;
            case '--out-dir':
                args.outDir = argv[++i];
                break;
            case '--dry-run':
                args.dryRun = true;
                break;
            case '--tsconfig':
            case '-p':
                args.tsconfig = argv[++i];
                break;
            case '--output':
            case '-o':
                args.output = argv[++i];
                args.mode = 'file';
                break;
            case '--mode':
            case '-m':
                args.mode = argv[++i];
                break;
            case '--no-export':
                args.exportAll = false;
                break;
            case '--prefix':
                args.prefix = argv[++i];
                break;
            case '--suffix':
                args.suffix = argv[++i];
                break;
            case '--include-explicit':
                args.includeExplicit = true;
                break;
            case '--help':
            case '-h':
                printHelp();
                process.exit(0);
            default:
                if (!arg.startsWith('-')) {
                    args.files.push(arg);
                }
                else {
                    console.error(`Unknown option: ${arg}`);
                    process.exit(1);
                }
        }
        i++;
    }
    return args;
}
function printHelp() {
    console.log(`
ts-type-generator — Generate TypeScript types from inferred types

USAGE
  ts-type-generator [options] <file ...>

MODES
  Default mode: analyze files and emit type declarations.
  Convert mode (--convert): transform .js files to .ts with inline annotations.

OPTIONS (default mode)
  -p, --tsconfig <path>     Path to tsconfig.json
  -o, --output <path>       Write output to a file instead of stdout
  -m, --mode <mode>         Output mode: stdout | file | inline  (default: stdout)
      --no-export           Do not add 'export' to generated types
      --prefix <string>     Prefix for generated type names
      --suffix <string>     Suffix for generated type names
      --include-explicit    Also process symbols that already have explicit annotations

OPTIONS (convert mode)
  -c, --convert             Convert .js files to .ts with inline type annotations
      --remove-original     Delete the original .js file after conversion
      --out-dir <path>      Write converted files to this directory
      --dry-run             Print converted source to stdout without writing files
  -p, --tsconfig <path>     Path to tsconfig.json

GENERAL
  -h, --help                Show this help message

EXAMPLES
  # Generate type declarations
  ts-type-generator src/utils.ts
  ts-type-generator -p tsconfig.json -o generated/types.d.ts src/**/*.ts

  # Convert JS to TS
  ts-type-generator --convert src/legacy.js
  ts-type-generator --convert --dry-run src/old/**/*.js
  ts-type-generator --convert --remove-original --out-dir src/ src/legacy/*.js
`);
}
// ── Main ────────────────────────────────────────────────────────────
function run(cliArgs) {
    const args = cliArgs ?? parseArgs(process.argv);
    if (args.files.length === 0) {
        console.error('Error: at least one source file is required.\n');
        printHelp();
        process.exit(1);
    }
    // Resolve file paths
    const resolvedFiles = args.files.map(f => path.resolve(f));
    for (const f of resolvedFiles) {
        if (!fs.existsSync(f)) {
            console.error(`Error: file not found — ${f}`);
            process.exit(1);
        }
    }
    // ── Convert mode ────────────────────────────────────────────
    if (args.convert) {
        const converterOpts = {
            removeOriginal: args.removeOriginal,
            stripTsDirectives: true,
            outDir: args.outDir ? path.resolve(args.outDir) : undefined,
            tsconfigPath: args.tsconfig ? path.resolve(args.tsconfig) : undefined,
            dryRun: args.dryRun,
        };
        const converter = new converter_1.TypeConverter(converterOpts);
        for (const filePath of resolvedFiles) {
            const result = converter.convertFile(filePath);
            if (args.dryRun) {
                console.log(`\n// ── ${path.relative(process.cwd(), filePath)} ──\n`);
                console.log(result.convertedSource);
            }
            else {
                console.log(`✔ ${path.relative(process.cwd(), filePath)} → ${path.relative(process.cwd(), result.outputPath)}  (${result.annotationsAdded} annotations)`);
            }
            if (result.warnings.length > 0) {
                for (const w of result.warnings) {
                    console.warn(`  ⚠ ${w}`);
                }
            }
        }
        return;
    }
    // ── Default mode: generate type declarations ────────────────
    const analyzerOpts = {
        tsconfigPath: args.tsconfig ? path.resolve(args.tsconfig) : undefined,
        includeExplicitTypes: args.includeExplicit,
    };
    const analyzer = new analyzer_1.TypeAnalyzer(analyzerOpts);
    const items = analyzer.analyzeFiles(resolvedFiles);
    if (items.length === 0) {
        console.log('No inferred types found.');
        return;
    }
    // Generator
    const genOpts = {
        outputMode: args.mode,
        outputPath: args.output ? path.resolve(args.output) : undefined,
        exportAll: args.exportAll,
        namePrefix: args.prefix,
        nameSuffix: args.suffix,
    };
    const generator = new generator_1.TypeGenerator(genOpts);
    const result = generator.emit(items);
    if (args.mode === 'file' && args.output) {
        console.log(`✔ Generated ${result.types.length} type(s) → ${args.output}`);
    }
}
// Re-export modules for programmatic usage
var analyzer_2 = require("./analyzer");
Object.defineProperty(exports, "TypeAnalyzer", { enumerable: true, get: function () { return analyzer_2.TypeAnalyzer; } });
var generator_2 = require("./generator");
Object.defineProperty(exports, "TypeGenerator", { enumerable: true, get: function () { return generator_2.TypeGenerator; } });
var converter_2 = require("./converter");
Object.defineProperty(exports, "TypeConverter", { enumerable: true, get: function () { return converter_2.TypeConverter; } });
__exportStar(require("./types"), exports);
// Run as CLI
if (require.main === module) {
    run();
}
//# sourceMappingURL=index.js.map