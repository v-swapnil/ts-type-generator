#!/usr/bin/env node

import * as path from 'path';
import * as fs from 'fs';
import { TypeAnalyzer } from './analyzer';
import { TypeGenerator } from './generator';
import { TypeConverter } from './converter';
import { AnalyzerOptions, GeneratorOptions, OutputMode, ConverterOptions } from './types';

// ── CLI argument parsing ────────────────────────────────────────────

interface CliArgs {
    files: string[];
    tsconfig?: string;
    output?: string;
    mode: OutputMode;
    exportAll: boolean;
    prefix?: string;
    suffix?: string;
    includeExplicit: boolean;
    // Convert mode
    convert: boolean;
    removeOriginal: boolean;
    outDir?: string;
    dryRun: boolean;
}

function parseArgs(argv: string[]): CliArgs {
    const args: CliArgs = {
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
                args.mode = argv[++i] as OutputMode;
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
                } else {
                    console.error(`Unknown option: ${arg}`);
                    process.exit(1);
                }
        }
        i++;
    }

    return args;
}

function printHelp(): void {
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

export function run(cliArgs?: CliArgs): void {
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
        const converterOpts: Partial<ConverterOptions> = {
            removeOriginal: args.removeOriginal,
            stripTsDirectives: true,
            outDir: args.outDir ? path.resolve(args.outDir) : undefined,
            tsconfigPath: args.tsconfig ? path.resolve(args.tsconfig) : undefined,
            dryRun: args.dryRun,
        };
        const converter = new TypeConverter(converterOpts);

        for (const filePath of resolvedFiles) {
            const result = converter.convertFile(filePath);

            if (args.dryRun) {
                console.log(`\n// ── ${path.relative(process.cwd(), filePath)} ──\n`);
                console.log(result.convertedSource);
            } else {
                console.log(
                    `✔ ${path.relative(process.cwd(), filePath)} → ${path.relative(process.cwd(), result.outputPath!)}  (${result.annotationsAdded} annotations)`,
                );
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
    const analyzerOpts: AnalyzerOptions = {
        tsconfigPath: args.tsconfig ? path.resolve(args.tsconfig) : undefined,
        includeExplicitTypes: args.includeExplicit,
    };
    const analyzer = new TypeAnalyzer(analyzerOpts);
    const items = analyzer.analyzeFiles(resolvedFiles);

    if (items.length === 0) {
        console.log('No inferred types found.');
        return;
    }

    // Generator
    const genOpts: GeneratorOptions = {
        outputMode: args.mode,
        outputPath: args.output ? path.resolve(args.output) : undefined,
        exportAll: args.exportAll,
        namePrefix: args.prefix,
        nameSuffix: args.suffix,
    };
    const generator = new TypeGenerator(genOpts);
    const result = generator.emit(items);

    if (args.mode === 'file' && args.output) {
        console.log(`✔ Generated ${result.types.length} type(s) → ${args.output}`);
    }
}

// Re-export modules for programmatic usage
export { TypeAnalyzer } from './analyzer';
export { TypeGenerator } from './generator';
export { TypeConverter } from './converter';
export * from './types';

// Run as CLI
if (require.main === module) {
    run();
}