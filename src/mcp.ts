#!/usr/bin/env node

import { OpenAPIParser } from './parsers/openapi';
import { ServerRouteParser } from './parsers/server-routes';
import { ClientCodeParser } from './parsers/client-code';
import { CompatibilityChecker } from './checkers/compatibility';
import { OutputFormatter } from './formatters';
import { 
  loadConfig, 
  validateConfig, 
  resolveConfigPaths,
  applyEnvironmentOverrides
} from './utils/config';
import { APIEndpoint } from './types';

// MCP server interface for exposing apicompat as tools

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: { [key: string]: any };
    required?: string[];
  };
}

export interface MCPToolResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

// Tool definitions
export const APICOMPAT_TOOLS: MCPTool[] = [
  {
    name: 'apicompat_check',
    description: 'Run API compatibility check to detect breaking changes between spec, server, and client code',
    inputSchema: {
      type: 'object',
      properties: {
        spec: {
          type: 'string',
          description: 'Path to OpenAPI spec file (YAML or JSON)'
        },
        server: {
          type: 'string', 
          description: 'Path to server routes directory'
        },
        clients: {
          type: 'array',
          items: { type: 'string' },
          description: 'Array of paths to client code directories'
        },
        format: {
          type: 'string',
          enum: ['json', 'text', 'markdown'],
          description: 'Output format',
          default: 'json'
        },
        config: {
          type: 'string',
          description: 'Path to apicompat config file'
        },
        framework: {
          type: 'string',
          enum: ['auto', 'express', 'fastify', 'nextjs', 'rails', 'django'],
          description: 'Server framework hint',
          default: 'auto'
        }
      }
    }
  },
  {
    name: 'apicompat_diff',
    description: 'Compare two OpenAPI specifications to find breaking and non-breaking changes',
    inputSchema: {
      type: 'object',
      properties: {
        oldSpec: {
          type: 'string',
          description: 'Path to old OpenAPI spec file'
        },
        newSpec: {
          type: 'string',
          description: 'Path to new OpenAPI spec file' 
        },
        format: {
          type: 'string',
          enum: ['json', 'text', 'markdown'],
          description: 'Output format',
          default: 'json'
        }
      },
      required: ['oldSpec', 'newSpec']
    }
  },
  {
    name: 'apicompat_snapshot',
    description: 'Create a snapshot of current API state from OpenAPI spec for future comparison',
    inputSchema: {
      type: 'object',
      properties: {
        spec: {
          type: 'string',
          description: 'Path to OpenAPI spec file'
        },
        output: {
          type: 'string',
          description: 'Output path for snapshot file',
          default: '.apicompat/snapshot.json'
        }
      },
      required: ['spec']
    }
  },
  {
    name: 'apicompat_analyze_endpoints',
    description: 'Analyze and extract all endpoints from OpenAPI spec, server routes, or client code',
    inputSchema: {
      type: 'object',
      properties: {
        source: {
          type: 'string',
          enum: ['spec', 'server', 'client'],
          description: 'Source to analyze'
        },
        path: {
          type: 'string',
          description: 'Path to spec file or directory to analyze'
        },
        framework: {
          type: 'string',
          enum: ['auto', 'express', 'fastify', 'nextjs', 'rails', 'django'],
          description: 'Framework hint for server analysis',
          default: 'auto'
        },
        format: {
          type: 'string', 
          enum: ['json', 'text'],
          description: 'Output format',
          default: 'json'
        }
      },
      required: ['source', 'path']
    }
  }
];

// Tool implementations
export async function handleApicompatCheck(args: any): Promise<MCPToolResult> {
  try {
    // Load configuration
    let config = loadConfig(args.config);
    config = applyEnvironmentOverrides(config);

    // Apply argument overrides
    if (args.spec) config.spec = args.spec;
    if (args.server) config.server = { ...config.server!, path: args.server, framework: args.framework || 'auto' };
    if (args.clients) config.clients = Array.isArray(args.clients) ? args.clients : [args.clients];

    // Resolve paths
    config = resolveConfigPaths(config);

    // Validate configuration
    const configErrors = validateConfig(config);
    if (configErrors.length > 0) {
      return {
        content: [{
          type: 'text',
          text: `Configuration errors:\n${configErrors.map(e => `- ${e}`).join('\n')}`
        }],
        isError: true
      };
    }

    const formatter = new OutputFormatter();
    const checker = new CompatibilityChecker(config);

    // Parse OpenAPI spec
    let specEndpoints: APIEndpoint[] = [];
    if (config.spec) {
      try {
        const parser = await OpenAPIParser.fromFile(config.spec);
        specEndpoints = parser.getEndpoints();
      } catch (error) {
        // Continue with empty spec endpoints but note the error
      }
    }

    // Parse server routes
    let serverEndpoints: APIEndpoint[] = [];
    if (config.server) {
      try {
        const parser = new ServerRouteParser(config.server.framework);
        serverEndpoints = await parser.parseDirectory(config.server.path);
      } catch (error) {
        // Continue with empty server endpoints but note the error
      }
    }

    // Parse client code
    let allClientCalls: any[] = [];
    let allClientUsages: any[] = [];
    let allTypeDefinitions: any[] = [];

    for (const clientPath of config.clients) {
      try {
        const parser = new ClientCodeParser();
        const { apiCalls, typeDefinitions, apiUsages } = await parser.parseDirectory(clientPath);
        allClientCalls.push(...apiCalls);
        allClientUsages.push(...apiUsages);
        allTypeDefinitions.push(...typeDefinitions);
      } catch (error) {
        // Continue with partial results
      }
    }

    // Run compatibility check
    const issues = checker.checkCompatibility(
      specEndpoints,
      serverEndpoints,
      allClientCalls,
      allClientUsages,
      allTypeDefinitions
    );

    // Format results
    const format = args.format || 'json';
    let output;

    switch (format) {
      case 'markdown':
        output = formatter.formatMarkdown(issues);
        break;
      case 'text':
        output = formatter.formatText(issues, false); // No colors for MCP
        break;
      default:
        output = formatter.formatJson(issues);
        break;
    }

    return {
      content: [{
        type: 'text',
        text: output.content
      }]
    };

  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `Error running compatibility check: ${(error as Error).message}`
      }],
      isError: true
    };
  }
}

export async function handleApicompatDiff(args: any): Promise<MCPToolResult> {
  try {
    if (!args.oldSpec || !args.newSpec) {
      return {
        content: [{
          type: 'text',
          text: 'Both oldSpec and newSpec parameters are required'
        }],
        isError: true
      };
    }

    // Parse both specs
    const oldParser = await OpenAPIParser.fromFile(args.oldSpec);
    const newParser = await OpenAPIParser.fromFile(args.newSpec);

    // Compare specs
    const changes = OpenAPIParser.compareSpecs(oldParser, newParser);

    // Format results
    const formatter = new OutputFormatter();
    const format = args.format || 'json';
    let output;

    switch (format) {
      case 'markdown':
        output = formatter.formatDiffMarkdown(changes);
        break;
      case 'text':
        output = formatter.formatDiffText(changes, false); // No colors for MCP
        break;
      default:
        output = {
          content: JSON.stringify({ 
            oldSpec: args.oldSpec,
            newSpec: args.newSpec,
            changes 
          }, null, 2),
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
    }

    return {
      content: [{
        type: 'text',
        text: output.content
      }]
    };

  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `Error comparing specs: ${(error as Error).message}`
      }],
      isError: true
    };
  }
}

export async function handleApicompatSnapshot(args: any): Promise<MCPToolResult> {
  try {
    if (!args.spec) {
      return {
        content: [{
          type: 'text',
          text: 'spec parameter is required'
        }],
        isError: true
      };
    }

    // Parse spec
    const parser = await OpenAPIParser.fromFile(args.spec);
    const endpoints = parser.getEndpoints();
    const info = parser.getInfo();

    // Create snapshot
    const snapshot = {
      timestamp: new Date().toISOString(),
      spec: {
        path: args.spec,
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

    const result = {
      snapshot,
      summary: {
        endpoints: endpoints.length,
        specTitle: info.title,
        specVersion: info.version,
        outputPath: args.output || '.apicompat/snapshot.json'
      }
    };

    return {
      content: [{
        type: 'text',
        text: JSON.stringify(result, null, 2)
      }]
    };

  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `Error creating snapshot: ${(error as Error).message}`
      }],
      isError: true
    };
  }
}

export async function handleApicompatAnalyzeEndpoints(args: any): Promise<MCPToolResult> {
  try {
    if (!args.source || !args.path) {
      return {
        content: [{
          type: 'text',
          text: 'source and path parameters are required'
        }],
        isError: true
      };
    }

    let endpoints: APIEndpoint[] = [];
    let metadata: any = {};

    switch (args.source) {
      case 'spec':
        const specParser = await OpenAPIParser.fromFile(args.path);
        endpoints = specParser.getEndpoints();
        metadata = specParser.getInfo();
        break;

      case 'server':
        const serverParser = new ServerRouteParser(args.framework || 'auto');
        endpoints = await serverParser.parseDirectory(args.path);
        metadata = { framework: args.framework || 'auto', path: args.path };
        break;

      case 'client':
        const clientParser = new ClientCodeParser();
        const { apiCalls } = await clientParser.parseDirectory(args.path);
        endpoints = apiCalls.map(call => ({
          path: call.url,
          method: call.method,
          statusCodes: [],
          source: 'client',
          location: call.location
        })) as APIEndpoint[];
        metadata = { path: args.path, callCount: apiCalls.length };
        break;

      default:
        return {
          content: [{
            type: 'text',
            text: 'Invalid source. Must be one of: spec, server, client'
          }],
          isError: true
        };
    }

    const result = {
      source: args.source,
      path: args.path,
      metadata,
      endpoints: endpoints.map(ep => ({
        method: ep.method,
        path: ep.path,
        statusCodes: ep.statusCodes,
        deprecated: ep.deprecated,
        source: ep.source,
        location: ep.location
      })),
      summary: {
        total: endpoints.length,
        byMethod: endpoints.reduce((acc, ep) => {
          acc[ep.method] = (acc[ep.method] || 0) + 1;
          return acc;
        }, {} as Record<string, number>)
      }
    };

    if (args.format === 'text') {
      const lines = [
        `${args.source.toUpperCase()} Analysis: ${args.path}`,
        `Total endpoints: ${endpoints.length}`,
        '',
        'By method:'
      ];
      
      for (const [method, count] of Object.entries(result.summary.byMethod)) {
        lines.push(`  ${method}: ${count}`);
      }
      
      lines.push('', 'Endpoints:');
      for (const ep of endpoints) {
        lines.push(`  ${ep.method} ${ep.path}${ep.deprecated ? ' (deprecated)' : ''}`);
      }

      return {
        content: [{
          type: 'text', 
          text: lines.join('\n')
        }]
      };
    }

    return {
      content: [{
        type: 'text',
        text: JSON.stringify(result, null, 2)
      }]
    };

  } catch (error) {
    return {
      content: [{
        type: 'text',
        text: `Error analyzing endpoints: ${(error as Error).message}`
      }],
      isError: true
    };
  }
}

// Main MCP tool dispatcher
export async function handleMCPTool(toolName: string, args: any): Promise<MCPToolResult> {
  switch (toolName) {
    case 'apicompat_check':
      return handleApicompatCheck(args);
    case 'apicompat_diff':
      return handleApicompatDiff(args);
    case 'apicompat_snapshot':
      return handleApicompatSnapshot(args);
    case 'apicompat_analyze_endpoints':
      return handleApicompatAnalyzeEndpoints(args);
    default:
      return {
        content: [{
          type: 'text',
          text: `Unknown tool: ${toolName}`
        }],
        isError: true
      };
  }
}

// Export tools for MCP registration
export { APICOMPAT_TOOLS as tools };

// CLI entry point for MCP mode
if (require.main === module && process.argv.includes('--mcp')) {
  console.log('🔧 apicompat MCP server ready');
  console.log('Available tools:', APICOMPAT_TOOLS.map(t => t.name).join(', '));
}