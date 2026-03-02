import * as fs from 'fs';
import * as path from 'path';
import { APICompatConfig } from '../types';

export function loadConfig(configPath?: string): APICompatConfig {
  let config: Partial<APICompatConfig> = {};

  // Try to load config file
  if (configPath) {
    config = loadConfigFile(configPath);
  } else {
    // Look for config file in current directory
    const defaultPaths = [
      '.apicompatrc.json',
      '.apicompatrc',
      'apicompat.config.json',
      'apicompat.config.js'
    ];

    for (const defaultPath of defaultPaths) {
      if (fs.existsSync(defaultPath)) {
        config = loadConfigFile(defaultPath);
        break;
      }
    }
  }

  // Apply defaults
  return applyDefaults(config);
}

function loadConfigFile(filePath: string): Partial<APICompatConfig> {
  try {
    const content = fs.readFileSync(filePath, 'utf-8');
    const ext = path.extname(filePath).toLowerCase();

    if (ext === '.json' || filePath.endsWith('.apicompatrc')) {
      return JSON.parse(content);
    } else if (ext === '.js') {
      // For .js config files, we would need to require() them
      // For simplicity, assuming JSON for now
      throw new Error('JavaScript config files not supported yet. Use JSON format.');
    }
  } catch (error) {
    throw new Error(`Failed to load config file ${filePath}: ${(error as Error).message}`);
  }

  return {};
}

function applyDefaults(config: Partial<APICompatConfig>): APICompatConfig {
  return {
    spec: config.spec,
    server: config.server || {
      path: 'src/',
      framework: 'auto'
    },
    clients: config.clients || ['src/', 'lib/'],
    exclude: config.exclude || [
      'node_modules',
      'vendor',
      'dist',
      'build',
      'coverage',
      '*.test.*',
      '*.spec.*',
      'test/',
      'tests/',
      '__tests__',
      '**/*.d.ts'
    ],
    severity: {
      removedField: config.severity?.removedField || 'error',
      typeChange: config.severity?.typeChange || 'error',
      newRequired: config.severity?.newRequired || 'error',
      removedEndpoint: config.severity?.removedEndpoint || 'error',
      addedOptional: config.severity?.addedOptional || 'info'
    }
  };
}

export function createDefaultConfig(): APICompatConfig {
  return applyDefaults({});
}

export function generateConfigFile(outputPath: string = '.apicompatrc.json'): void {
  const defaultConfig = {
    "$schema": "https://apicompat.dev/schema.json",
    "spec": "api/openapi.yaml",
    "server": {
      "path": "src/routes/",
      "framework": "auto"
    },
    "clients": [
      "mobile/src/",
      "web/src/",
      "src/api/"
    ],
    "exclude": [
      "node_modules",
      "vendor",
      "dist",
      "build",
      "coverage",
      "test",
      "tests",
      "__tests__",
      "*.test.*",
      "*.spec.*",
      "**/*.d.ts"
    ],
    "severity": {
      "removedField": "error",
      "typeChange": "error",
      "newRequired": "error",
      "removedEndpoint": "error",
      "addedOptional": "info"
    }
  };

  fs.writeFileSync(outputPath, JSON.stringify(defaultConfig, null, 2));
}

export function validateConfig(config: APICompatConfig): string[] {
  const errors: string[] = [];

  // Validate server config
  if (config.server) {
    if (!config.server.path) {
      errors.push('server.path is required');
    }

    const validFrameworks = ['auto', 'express', 'fastify', 'nextjs', 'rails', 'django'];
    if (config.server.framework && !validFrameworks.includes(config.server.framework)) {
      errors.push(`server.framework must be one of: ${validFrameworks.join(', ')}`);
    }
  }

  // Validate clients
  if (!Array.isArray(config.clients)) {
    errors.push('clients must be an array of paths');
  } else if (config.clients.length === 0) {
    errors.push('at least one client path must be specified');
  }

  // Validate exclude patterns
  if (config.exclude && !Array.isArray(config.exclude)) {
    errors.push('exclude must be an array of patterns');
  }

  // Validate severity levels
  if (config.severity) {
    const validSeverities = ['error', 'warning', 'info'];
    const severityKeys = ['removedField', 'typeChange', 'newRequired', 'removedEndpoint', 'addedOptional'] as const;

    for (const key of severityKeys) {
      if (config.severity[key] && !validSeverities.includes(config.severity[key])) {
        errors.push(`severity.${key} must be one of: ${validSeverities.join(', ')}`);
      }
    }
  }

  // Validate file paths exist
  if (config.spec && !fs.existsSync(config.spec)) {
    errors.push(`spec file not found: ${config.spec}`);
  }

  if (config.server?.path && !fs.existsSync(config.server.path)) {
    errors.push(`server path not found: ${config.server.path}`);
  }

  for (const clientPath of config.clients) {
    if (!fs.existsSync(clientPath)) {
      errors.push(`client path not found: ${clientPath}`);
    }
  }

  return errors;
}

export function shouldExcludeFile(filePath: string, excludePatterns: string[]): boolean {
  const normalizedPath = path.normalize(filePath).replace(/\\/g, '/');

  return excludePatterns.some(pattern => {
    // Convert glob-like patterns to regex
    let regexPattern = pattern
      .replace(/\./g, '\\.')
      .replace(/\*\*/g, '.*')
      .replace(/\*/g, '[^/]*')
      .replace(/\?/g, '.');

    // Handle directory patterns
    if (pattern.endsWith('/')) {
      regexPattern = `^.*/${regexPattern.slice(0, -1)}(/.*)?$`;
    } else if (!pattern.includes('.')) {
      // If no extension, match as directory or file
      regexPattern = `(^|/)${regexPattern}(/.*)?$`;
    }

    const regex = new RegExp(regexPattern);
    return regex.test(normalizedPath) || normalizedPath.includes(pattern);
  });
}

export function findProjectRoot(): string {
  let currentDir = process.cwd();

  while (currentDir !== path.dirname(currentDir)) {
    // Look for common project root indicators
    const indicators = [
      'package.json',
      '.git',
      '.apicompatrc.json',
      'apicompat.config.json',
      'openapi.yaml',
      'swagger.yaml'
    ];

    const hasIndicator = indicators.some(indicator => 
      fs.existsSync(path.join(currentDir, indicator))
    );

    if (hasIndicator) {
      return currentDir;
    }

    currentDir = path.dirname(currentDir);
  }

  // Fallback to current working directory
  return process.cwd();
}

export function resolveConfigPaths(config: APICompatConfig, basePath?: string): APICompatConfig {
  const base = basePath || findProjectRoot();

  const resolved: APICompatConfig = {
    ...config,
    spec: config.spec ? path.resolve(base, config.spec) : undefined,
    server: config.server ? {
      ...config.server,
      path: path.resolve(base, config.server.path)
    } : undefined,
    clients: config.clients.map(clientPath => path.resolve(base, clientPath))
  };

  return resolved;
}

// Environment variable overrides
export function applyEnvironmentOverrides(config: APICompatConfig): APICompatConfig {
  const overrides: Partial<APICompatConfig> = {};

  // Allow environment variables to override config
  if (process.env.APICOMPAT_SPEC) {
    overrides.spec = process.env.APICOMPAT_SPEC;
  }

  if (process.env.APICOMPAT_SERVER_PATH) {
    overrides.server = {
      ...config.server,
      path: process.env.APICOMPAT_SERVER_PATH,
      framework: (process.env.APICOMPAT_SERVER_FRAMEWORK as any) || config.server?.framework || 'auto'
    };
  }

  if (process.env.APICOMPAT_CLIENTS) {
    overrides.clients = process.env.APICOMPAT_CLIENTS.split(',').map(p => p.trim());
  }

  if (process.env.APICOMPAT_EXCLUDE) {
    overrides.exclude = process.env.APICOMPAT_EXCLUDE.split(',').map(p => p.trim());
  }

  return { ...config, ...overrides };
}

export interface ConfigSummary {
  configFile: string | null;
  spec: string | null;
  serverPath: string;
  serverFramework: string;
  clientPaths: string[];
  excludePatterns: string[];
}

export function getConfigSummary(config: APICompatConfig, configPath?: string): ConfigSummary {
  return {
    configFile: configPath || null,
    spec: config.spec || null,
    serverPath: config.server?.path || 'src/',
    serverFramework: config.server?.framework || 'auto',
    clientPaths: config.clients,
    excludePatterns: config.exclude
  };
}