#!/usr/bin/env node
import { OutputMode } from './types';
interface CliArgs {
    files: string[];
    tsconfig?: string;
    output?: string;
    mode: OutputMode;
    exportAll: boolean;
    prefix?: string;
    suffix?: string;
    includeExplicit: boolean;
    convert: boolean;
    removeOriginal: boolean;
    outDir?: string;
    dryRun: boolean;
}
export declare function run(cliArgs?: CliArgs): void;
export { TypeAnalyzer } from './analyzer';
export { TypeGenerator } from './generator';
export { TypeConverter } from './converter';
export * from './types';
//# sourceMappingURL=index.d.ts.map