#!/usr/bin/env node

import { Command } from 'commander';
import * as fs from 'fs';
import * as path from 'path';
import { OpenAPIParser } from './parsers/openapi';
import { ServerRouteParser } from './parsers/server-routes';
import { ClientCodeParser } from './parsers/client-code';
import { CompatibilityChecker } from './checkers/compatibility';
import { OutputFormatter } from './formatters';
import { 
  loadConfig, 
  generateConfigFile, 
  validateConfig, 
  resolveConfigPaths,
  applyEnvironmentOverrides,
  getConfigSummary
} from './utils/config';
import { CheckOptions, DiffOptions, SnapshotOptions, APIEndpoint } from './types';

const program = new Command();

program
  .name('apicompat')
  .description('API contract verification CLI - detects breaking changes before they reach production')
  .version('1.0.0');

// Check command
program
  .command('check')
  .description('Check API compatibility between spec, server routes, and client code')
  .option('--spec <path>', 'path to OpenAPI spec file')
  .option('--server <path>', 'path to server routes directory')
  .option('--clients <paths...>', 'paths to client code directories')
  .option('-f, --format <format>', 'output format', 'text')
  .option('-c, --config <path>', 'path to config file')
  .option('--no-color', 'disable colored output')
  .action(async (options) => {
    try {
      await runCheck(options);
    } catch (error) {
      console.error('❌ Error:', (error as Error).message);
      process.exit(1);
    }
  });

// Diff command
program
  .command('diff <old-spec> <new-spec>')
  .description('Compare two OpenAPI specifications')
  .option('-f, --format <format>', 'output format', 'text')
  .option('--no-color', 'disable colored output')
  .action(async (oldSpec, newSpec, options) => {
    try {
      await runDiff(oldSpec, newSpec, options);
    } catch (error) {
      console.error('❌ Error:', (error as Error).message);
      process.exit(1);
    }
  });

// Snapshot command
program
  .command('snapshot')
  .description('Save current API state as snapshot for future comparison')
  .requiredOption('--spec <path>', 'path to OpenAPI spec file')
  .option('-o, --output <path>', 'output snapshot file', '.apicompat/snapshot.json')
  .action(async (options) => {
    try {
      await runSnapshot(options);
    } catch (error) {
      console.error('❌ Error:', (error as Error).message);
      process.exit(1);
    }
  });

// Init command
program
  .command('init')
  .description('Generate default configuration file')
  .option('-f, --force', 'overwrite existing config file')
  .option('-o, --output <path>', 'config file path', '.apicompatrc.json')
  .action((options) => {
    try {
      runInit(options);
    } catch (error) {
      console.error('❌ Error:', (error as Error).message);
      process.exit(1);
    }
  });

// Status command (hidden - for debugging)
program
  .command('status')
  .description('Show current configuration and detected files')
  .option('-c, --config <path>', 'path to config file')
  .action(async (options) => {
    try {
      await runStatus(options);
    } catch (error) {
      console.error('❌ Error:', (error as Error).message);
      process.exit(1);
    }
  });

async function runCheck(options: CheckOptions & { color?: boolean; config?: string }) {
  console.log('🔍 Analyzing API compatibility...\n');

  // Load configuration
  let config = loadConfig(options.config);
  config = applyEnvironmentOverrides(config);

  // Apply command line overrides
  if (options.spec) config.spec = options.spec;
  if (options.server) config.server = { ...config.server!, path: options.server };
  if (options.clients) config.clients = options.clients;

  // Resolve paths
  config = resolveConfigPaths(config);

  // Validate configuration
  const configErrors = validateConfig(config);
  if (configErrors.length > 0) {
    console.error('❌ Configuration errors:');
    for (const error of configErrors) {
      console.error(`  - ${error}`);
    }
    process.exit(1);
  }

  const formatter = new OutputFormatter();
  const checker = new CompatibilityChecker(config);

  // Parse OpenAPI spec
  let specEndpoints: APIEndpoint[] = [];
  if (config.spec) {
    console.log(`📋 Parsing OpenAPI spec: ${config.spec}`);
    try {
      const parser = await OpenAPIParser.fromFile(config.spec);
      specEndpoints = parser.getEndpoints();
      console.log(`   Found ${specEndpoints.length} endpoints in spec`);
    } catch (error) {
      console.log(`   ⚠️  Failed to parse spec: ${(error as Error).message}`);
    }
  }

  // Parse server routes
  let serverEndpoints: APIEndpoint[] = [];
  if (config.server) {
    console.log(`🖥️  Parsing server routes: ${config.server.path}`);
    try {
      const parser = new ServerRouteParser(config.server.framework);
      serverEndpoints = await parser.parseDirectory(config.server.path);
      console.log(`   Found ${serverEndpoints.length} routes in server`);
    } catch (error) {
      console.log(`   ⚠️  Failed to parse server: ${(error as Error).message}`);
    }
  }

  // Parse client code
  let allClientCalls: any[] = [];
  let allClientUsages: any[] = [];
  let allTypeDefinitions: any[] = [];

  for (const clientPath of config.clients) {
    console.log(`📱 Parsing client code: ${clientPath}`);
    try {
      const parser = new ClientCodeParser();
      const { apiCalls, typeDefinitions, apiUsages } = await parser.parseDirectory(clientPath);
      allClientCalls.push(...apiCalls);
      allClientUsages.push(...apiUsages);
      allTypeDefinitions.push(...typeDefinitions);
      console.log(`   Found ${apiCalls.length} API calls, ${typeDefinitions.length} type definitions`);
    } catch (error) {
      console.log(`   ⚠️  Failed to parse client: ${(error as Error).message}`);
    }
  }

  console.log('\n🔍 Checking compatibility...\n');

  // Run compatibility check
  const issues = checker.checkCompatibility(
    specEndpoints,
    serverEndpoints,
    allClientCalls,
    allClientUsages,
    allTypeDefinitions
  );

  // Format and display results
  const useColors = options.color !== false && process.stdout.isTTY;
  let output;

  switch (options.format) {
    case 'json':
      output = formatter.formatJson(issues);
      break;
    case 'markdown':
      output = formatter.formatMarkdown(issues);
      break;
    default:
      output = formatter.formatText(issues, useColors);
      break;
  }

  console.log(output.content);

  // Exit with appropriate code
  if (output.hasErrors) {
    process.exit(1);
  }
}

async function runDiff(oldSpecPath: string, newSpecPath: string, options: DiffOptions & { color?: boolean }) {
  console.log('📊 Comparing API specifications...\n');

  try {
    // Parse both specs
    const oldParser = await OpenAPIParser.fromFile(oldSpecPath);
    const newParser = await OpenAPIParser.fromFile(newSpecPath);

    // Compare specs
    const changes = OpenAPIParser.compareSpecs(oldParser, newParser);

    console.log(`Old spec: ${oldSpecPath}`);
    console.log(`New spec: ${newSpecPath}\n`);

    // Format and display results
    const formatter = new OutputFormatter();
    const useColors = options.color !== false && process.stdout.isTTY;
    let output;

    switch (options.format) {
      case 'json':
        output = {
          content: JSON.stringify({ changes }, null, 2),
          hasErrors: changes.some((c: any) => c.severity === 'error'),
          hasWarnings: changes.some((c: any) => c.severity === 'warning'),
          summary: {
            total: changes.length,
            errors: changes.filter((c: any) => c.severity === 'error').length,
            warnings: changes.filter((c: any) => c.severity === 'warning').length,
            info: changes.filter((c: any) => c.severity === 'info').length
          }
        };
        break;
      case 'markdown':
        output = formatter.formatDiffMarkdown(changes);
        break;
      default:
        output = formatter.formatDiffText(changes, useColors);
        break;
    }

    console.log(output.content);

    // Exit with appropriate code for CI
    if (output.hasErrors) {
      process.exit(1);
    }
  } catch (error) {
    console.error('❌ Failed to compare specs:', (error as Error).message);
    process.exit(1);
  }
}

async function runSnapshot(options: SnapshotOptions) {
  console.log('📸 Creating API snapshot...\n');

  try {
    // Parse spec
    const parser = await OpenAPIParser.fromFile(options.spec);
    const endpoints = parser.getEndpoints();
    const info = parser.getInfo();

    // Create snapshot
    const snapshot = {
      timestamp: new Date().toISOString(),
      spec: {
        path: options.spec,
        ...info
      },
      endpoints: endpoints.map(ep => ({
        path: ep.path,
        method: ep.method,
        statusCodes: ep.statusCodes,
        requestSchema: ep.requestSchema,
        responseSchema: ep.responseSchema,
        deprecated: ep.deprecated
      }))
    };

    // Ensure output directory exists
    const outputDir = path.dirname(options.output);
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true });
    }

    // Write snapshot
    fs.writeFileSync(options.output, JSON.stringify(snapshot, null, 2));

    console.log(`✅ Snapshot created: ${options.output}`);
    console.log(`📋 Captured ${endpoints.length} endpoints from ${info.title} v${info.version}`);
  } catch (error) {
    console.error('❌ Failed to create snapshot:', (error as Error).message);
    process.exit(1);
  }
}

function runInit(options: { force?: boolean; output: string }) {
  const configPath = options.output;

  // Check if config file already exists
  if (fs.existsSync(configPath) && !options.force) {
    console.error(`❌ Config file already exists: ${configPath}`);
    console.error('Use --force to overwrite');
    process.exit(1);
  }

  try {
    generateConfigFile(configPath);
    console.log(`✅ Created configuration file: ${configPath}`);
    console.log('📝 Edit this file to customize apicompat behavior for your project');
  } catch (error) {
    console.error('❌ Failed to create config file:', (error as Error).message);
    process.exit(1);
  }
}

async function runStatus(options: { config?: string }) {
  console.log('📊 API Compatibility Status\n');

  try {
    // Load and display configuration
    let config = loadConfig(options.config);
    config = applyEnvironmentOverrides(config);
    config = resolveConfigPaths(config);

    const summary = getConfigSummary(config, options.config);

    console.log('🔧 Configuration:');
    console.log(`   Config file: ${summary.configFile || 'none (using defaults)'}`);
    console.log(`   OpenAPI spec: ${summary.spec || 'not configured'}`);
    console.log(`   Server path: ${summary.serverPath}`);
    console.log(`   Server framework: ${summary.serverFramework}`);
    console.log(`   Client paths: ${summary.clientPaths.join(', ')}`);
    console.log(`   Exclude patterns: ${summary.excludePatterns.length} pattern(s)\n`);

    // Check file accessibility
    console.log('📂 File System Check:');

    if (summary.spec) {
      const specExists = fs.existsSync(summary.spec);
      console.log(`   OpenAPI spec: ${specExists ? '✅' : '❌'} ${summary.spec}`);
    }

    const serverExists = fs.existsSync(summary.serverPath);
    console.log(`   Server path: ${serverExists ? '✅' : '❌'} ${summary.serverPath}`);

    for (const clientPath of summary.clientPaths) {
      const clientExists = fs.existsSync(clientPath);
      console.log(`   Client path: ${clientExists ? '✅' : '❌'} ${clientPath}`);
    }

    // Try to detect some files
    console.log('\n🔍 File Detection Preview:');
    
    if (summary.spec && fs.existsSync(summary.spec)) {
      try {
        const parser = await OpenAPIParser.fromFile(summary.spec);
        const endpoints = parser.getEndpoints();
        console.log(`   OpenAPI endpoints: ${endpoints.length}`);
      } catch (error) {
        console.log(`   OpenAPI parsing: ❌ ${(error as Error).message}`);
      }
    }

    if (serverExists) {
      try {
        const parser = new ServerRouteParser(config.server?.framework);
        const routes = await parser.parseDirectory(summary.serverPath);
        console.log(`   Server routes: ${routes.length}`);
      } catch (error) {
        console.log(`   Server parsing: ❌ ${(error as Error).message}`);
      }
    }

    for (const clientPath of summary.clientPaths.slice(0, 2)) {
      if (fs.existsSync(clientPath)) {
        try {
          const parser = new ClientCodeParser();
          const { apiCalls } = await parser.parseDirectory(clientPath);
          console.log(`   Client API calls (${path.basename(clientPath)}): ${apiCalls.length}`);
        } catch (error) {
          console.log(`   Client parsing (${path.basename(clientPath)}): ❌ ${(error as Error).message}`);
        }
      }
    }

  } catch (error) {
    console.error('❌ Error:', (error as Error).message);
    process.exit(1);
  }
}

// Error handling
process.on('uncaughtException', (error) => {
  console.error('💥 Unexpected error:', error.message);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('💥 Unhandled promise rejection:', reason);
  process.exit(1);
});

// Parse CLI arguments
if (require.main === module) {
  program.parse();
}

export { program };