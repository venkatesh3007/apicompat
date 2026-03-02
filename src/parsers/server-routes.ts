import * as fs from 'fs';
import * as path from 'path';
import { ServerRoute, APIEndpoint, APISchema } from '../types';

export class ServerRouteParser {
  private framework: string;

  constructor(framework: 'auto' | 'express' | 'fastify' | 'nextjs' | 'rails' | 'django' = 'auto') {
    this.framework = framework;
  }

  async parseDirectory(dirPath: string): Promise<APIEndpoint[]> {
    const routes: ServerRoute[] = [];
    const files = this.getServerFiles(dirPath);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      const detectedFramework = this.framework === 'auto' ? this.detectFramework(content, file) : this.framework;
      
      const fileRoutes = this.parseFile(file, content, detectedFramework);
      routes.push(...fileRoutes);
    }

    return this.convertRoutesToEndpoints(routes);
  }

  private getServerFiles(dirPath: string): string[] {
    const files: string[] = [];
    const extensions = ['.js', '.ts', '.jsx', '.tsx', '.py', '.rb'];
    const serverFilePatterns = [
      /routes?/i,
      /controllers?/i,
      /handlers?/i,
      /endpoints?/i,
      /api/i,
      /app\.js$/,
      /server\.js$/,
      /index\.js$/,
      /main\.py$/,
      /views\.py$/,
      /application\.rb$/
    ];

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        
        if (entry.isDirectory()) {
          if (!['node_modules', 'vendor', 'dist', 'build', '.git', '__pycache__'].includes(entry.name)) {
            walk(fullPath);
          }
        } else if (extensions.some(ext => entry.name.endsWith(ext))) {
          // Include all files in API/routes directories or files matching patterns
          const relativePath = path.relative(dirPath, fullPath);
          const isServerFile = serverFilePatterns.some(pattern => pattern.test(relativePath)) ||
                              relativePath.includes('/api/') ||
                              relativePath.includes('/routes/') ||
                              relativePath.includes('/controllers/');
          
          if (isServerFile) {
            files.push(fullPath);
          }
        }
      }
    };

    walk(dirPath);
    return files;
  }

  private detectFramework(content: string, filePath: string): string {
    // Next.js API routes
    if (filePath.includes('/api/') && filePath.includes('/app/') || filePath.includes('/pages/')) {
      return 'nextjs';
    }

    // Express patterns
    if (content.includes('express') || content.includes('app.get') || content.includes('router.')) {
      return 'express';
    }

    // Fastify patterns
    if (content.includes('fastify') || content.includes('server.get') || content.includes('reply.send')) {
      return 'fastify';
    }

    // Django patterns
    if (content.includes('django') || (content.includes('def ') && content.includes('request'))) {
      return 'django';
    }

    // Rails patterns
    if (content.includes('Rails') || content.includes('ActionController') || filePath.endsWith('.rb')) {
      return 'rails';
    }

    return 'express'; // Default fallback
  }

  private parseFile(filePath: string, content: string, framework: string): ServerRoute[] {
    switch (framework) {
      case 'express':
        return this.parseExpressRoutes(filePath, content);
      case 'fastify':
        return this.parseFastifyRoutes(filePath, content);
      case 'nextjs':
        return this.parseNextJSRoutes(filePath, content);
      case 'django':
        return this.parseDjangoRoutes(filePath, content);
      case 'rails':
        return this.parseRailsRoutes(filePath, content);
      default:
        return this.parseExpressRoutes(filePath, content); // Fallback
    }
  }

  private parseExpressRoutes(filePath: string, content: string): ServerRoute[] {
    const routes: ServerRoute[] = [];
    const lines = content.split('\n');

    const patterns = [
      // app.method patterns
      /(?:app|router)\.(get|post|put|patch|delete|head|options)\s*\(\s*['"`]([^'"`]+)['"`]/g,
      // route method chaining
      /\.route\s*\(\s*['"`]([^'"`]+)['"`]\s*\)\s*\.(get|post|put|patch|delete)/g,
      // middleware with method
      /(?:app|router)\.(use|all)\s*\(\s*['"`]([^'"`]+)['"`]/g,
    ];

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      for (const pattern of patterns) {
        let match;
        const globalPattern = new RegExp(pattern.source, pattern.flags);
        
        while ((match = globalPattern.exec(line)) !== null) {
          const method = match[1].toUpperCase();
          const routePath = match[2] || match[1];

          // Skip if not a valid HTTP method
          if (['USE', 'ALL'].includes(method)) continue;

          routes.push({
            method,
            path: this.normalizePath(routePath),
            handler: this.extractHandler(lines, lineIndex),
            location: {
              file: filePath,
              line: lineIndex + 1
            }
          });
        }
      }
    }

    return routes;
  }

  private parseFastifyRoutes(filePath: string, content: string): ServerRoute[] {
    const routes: ServerRoute[] = [];
    const lines = content.split('\n');

    const patterns = [
      // fastify.method patterns
      /(?:fastify|server)\.(get|post|put|patch|delete|head|options)\s*\(\s*['"`]([^'"`]+)['"`]/g,
      // register with routes
      /\.register\s*\(\s*async\s*\(\s*fastify\s*\)\s*=>/g,
    ];

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      for (const pattern of patterns) {
        let match;
        const globalPattern = new RegExp(pattern.source, pattern.flags);
        
        while ((match = globalPattern.exec(line)) !== null) {
          if (match[1] && match[2]) {
            const method = match[1].toUpperCase();
            const routePath = match[2];

            routes.push({
              method,
              path: this.normalizePath(routePath),
              handler: this.extractHandler(lines, lineIndex),
              location: {
                file: filePath,
                line: lineIndex + 1
              }
            });
          }
        }
      }
    }

    return routes;
  }

  private parseNextJSRoutes(filePath: string, content: string): ServerRoute[] {
    const routes: ServerRoute[] = [];
    
    // Extract route from file path
    // /app/api/users/[id]/route.ts -> /api/users/:id
    // /pages/api/users/[id].ts -> /api/users/:id
    let routePath = '';
    
    if (filePath.includes('/app/api/')) {
      const apiPath = filePath.split('/app/api/')[1];
      routePath = '/api/' + apiPath.replace('/route.ts', '').replace('/route.js', '');
    } else if (filePath.includes('/pages/api/')) {
      const apiPath = filePath.split('/pages/api/')[1];
      routePath = '/api/' + apiPath.replace(/\.(ts|js)$/, '');
    }

    // Convert Next.js dynamic routes [id] to Express format :id
    routePath = routePath.replace(/\[([^\]]+)\]/g, ':$1');

    // Find exported methods
    const methodPattern = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/g;
    let match;

    const lines = content.split('\n');
    while ((match = methodPattern.exec(content)) !== null) {
      const method = match[1];
      const lineNumber = content.substring(0, match.index).split('\n').length;

      routes.push({
        method,
        path: this.normalizePath(routePath),
        handler: `${method} handler`,
        location: {
          file: filePath,
          line: lineNumber
        }
      });
    }

    return routes;
  }

  private parseDjangoRoutes(filePath: string, content: string): ServerRoute[] {
    const routes: ServerRoute[] = [];
    const lines = content.split('\n');

    // Django URL patterns
    const urlPattern = /path\s*\(\s*['"`]([^'"`]+)['"`]\s*,\s*([^,)]+)/g;
    let match;

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      const globalPattern = new RegExp(urlPattern.source, urlPattern.flags);
      
      while ((match = globalPattern.exec(line)) !== null) {
        const routePath = match[1];
        const viewName = match[2].trim();

        // Django doesn't specify method in URL, assume common methods
        const methods = ['GET', 'POST'];
        
        for (const method of methods) {
          routes.push({
            method,
            path: this.normalizePath(routePath),
            handler: viewName,
            location: {
              file: filePath,
              line: lineIndex + 1
            }
          });
        }
      }
    }

    return routes;
  }

  private parseRailsRoutes(filePath: string, content: string): ServerRoute[] {
    const routes: ServerRoute[] = [];
    const lines = content.split('\n');

    // Rails routes patterns
    const patterns = [
      /(?:get|post|put|patch|delete)\s+['"`]([^'"`]+)['"`]/g,
      /resources\s+:(\w+)/g,
      /resource\s+:(\w+)/g,
    ];

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      // Direct method routes
      const directMatch = line.match(/(?:get|post|put|patch|delete)\s+['"`]([^'"`]+)['"`]/);
      if (directMatch) {
        const method = line.match(/(get|post|put|patch|delete)/i)?.[1]?.toUpperCase() || 'GET';
        routes.push({
          method,
          path: this.normalizePath(directMatch[1]),
          handler: 'Rails controller',
          location: {
            file: filePath,
            line: lineIndex + 1
          }
        });
      }

      // Resources routes
      const resourceMatch = line.match(/resources?\s+:(\w+)/);
      if (resourceMatch) {
        const resourceName = resourceMatch[1];
        const isPlural = line.includes('resources');
        
        if (isPlural) {
          // Standard REST routes
          const restRoutes = [
            { method: 'GET', path: `/${resourceName}` },
            { method: 'POST', path: `/${resourceName}` },
            { method: 'GET', path: `/${resourceName}/:id` },
            { method: 'PUT', path: `/${resourceName}/:id` },
            { method: 'PATCH', path: `/${resourceName}/:id` },
            { method: 'DELETE', path: `/${resourceName}/:id` },
          ];

          for (const route of restRoutes) {
            routes.push({
              method: route.method,
              path: this.normalizePath(route.path),
              handler: `${resourceName} controller`,
              location: {
                file: filePath,
                line: lineIndex + 1
              }
            });
          }
        }
      }
    }

    return routes;
  }

  private extractHandler(lines: string[], lineIndex: number): string {
    const line = lines[lineIndex];
    
    // Try to extract handler function name
    const handlerMatch = line.match(/,\s*([a-zA-Z_$][a-zA-Z0-9_$]*)/);
    if (handlerMatch) {
      return handlerMatch[1];
    }

    // Look for inline function
    if (line.includes('=>') || line.includes('function')) {
      return 'inline function';
    }

    // Look on next lines for handler
    for (let i = lineIndex + 1; i < Math.min(lineIndex + 3, lines.length); i++) {
      const nextLine = lines[i].trim();
      if (nextLine.includes('=>') || nextLine.includes('function')) {
        return 'inline function';
      }
    }

    return 'unknown handler';
  }

  private normalizePath(path: string): string {
    // Remove leading/trailing whitespace
    path = path.trim();
    
    // Ensure starts with /
    if (!path.startsWith('/')) {
      path = '/' + path;
    }

    // Convert various parameter syntaxes to Express format
    path = path.replace(/<(\w+)>/g, ':$1'); // Django <param>
    path = path.replace(/{(\w+)}/g, ':$1');  // Some frameworks {param}
    path = path.replace(/\[(\w+)\]/g, ':$1'); // Next.js [param]

    return path;
  }

  private convertRoutesToEndpoints(routes: ServerRoute[]): APIEndpoint[] {
    return routes.map(route => ({
      path: route.path,
      method: route.method,
      statusCodes: [200], // Default, could be enhanced by analyzing response code
      source: 'server',
      location: route.location
    }));
  }

  // Extract response schema from handler code (basic implementation)
  private extractResponseSchema(filePath: string, handlerName: string): APISchema | undefined {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      
      // Look for JSON responses or TypeScript types
      const jsonResponsePattern = /res\.json\s*\(\s*{([^}]+)}/;
      const match = content.match(jsonResponsePattern);
      
      if (match) {
        // Basic schema extraction - could be enhanced
        return {
          type: 'object',
          properties: {}
        };
      }
    } catch (error) {
      // Ignore file read errors
    }

    return undefined;
  }
}