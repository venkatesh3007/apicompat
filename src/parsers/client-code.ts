import * as fs from 'fs';
import * as path from 'path';
import { ClientAPICall, TypeDefinition, APIUsage } from '../types';

export class ClientCodeParser {
  private baseUrl: string = '';

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || '';
  }

  async parseDirectory(dirPath: string): Promise<{
    apiCalls: ClientAPICall[];
    typeDefinitions: TypeDefinition[];
    apiUsages: APIUsage[];
  }> {
    const apiCalls: ClientAPICall[] = [];
    const typeDefinitions: TypeDefinition[] = [];
    const apiUsages: APIUsage[] = [];

    const files = this.getSourceFiles(dirPath);

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf-8');
      const lines = content.split('\n');

      // Parse API calls
      const fileCalls = this.extractAPICallsFromFile(file, content, lines);
      apiCalls.push(...fileCalls);

      // Parse type definitions
      const fileTypes = this.extractTypeDefinitions(file, content, lines);
      typeDefinitions.push(...fileTypes);

      // Parse field usage
      const fileUsages = this.extractFieldUsage(file, content, lines);
      apiUsages.push(...fileUsages);
    }

    return { apiCalls, typeDefinitions, apiUsages };
  }

  private getSourceFiles(dirPath: string): string[] {
    const files: string[] = [];
    const extensions = ['.ts', '.tsx', '.js', '.jsx', '.vue', '.svelte'];

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        
        if (entry.isDirectory()) {
          if (!['node_modules', 'dist', 'build', '.git'].includes(entry.name)) {
            walk(fullPath);
          }
        } else if (extensions.some(ext => entry.name.endsWith(ext))) {
          files.push(fullPath);
        }
      }
    };

    walk(dirPath);
    return files;
  }

  private extractAPICallsFromFile(
    filePath: string, 
    content: string, 
    lines: string[]
  ): ClientAPICall[] {
    const calls: ClientAPICall[] = [];

    // Patterns for API calls
    const patterns = [
      // fetch patterns
      /fetch\s*\(\s*['"`]([^'"`]+)['"`]/g,
      /fetch\s*\(\s*`([^`]+)`/g,
      /fetch\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*(?:\.[a-zA-Z_$][a-zA-Z0-9_$]*)*)\s*\+\s*['"`]([^'"`]+)['"`]/g,
      
      // axios patterns
      /axios\.(get|post|put|patch|delete|head|options)\s*\(\s*['"`]([^'"`]+)['"`]/g,
      /axios\.(get|post|put|patch|delete|head|options)\s*\(\s*`([^`]+)`/g,
      /axios\.(request|create)\s*\(\s*{\s*[\s\S]*?url:\s*['"`]([^'"`]+)['"`]/g,

      // http client patterns
      /http\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g,
      /client\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g,

      // ky patterns
      /ky\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/g,
    ];

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];
      
      for (const pattern of patterns) {
        let match;
        const globalPattern = new RegExp(pattern.source, pattern.flags);
        
        while ((match = globalPattern.exec(line)) !== null) {
          const method = match[1]?.toUpperCase() || 'GET';
          let url = match[2] || match[1];

          // Skip non-API URLs
          if (!this.looksLikeAPIUrl(url)) continue;

          // Extract field usage from surrounding code
          const usedFields = this.extractUsedFieldsAroundLine(lines, lineIndex);
          
          calls.push({
            method,
            url: this.normalizeUrl(url),
            usedFields,
            responseHandling: this.extractResponseHandling(lines, lineIndex),
            location: {
              file: filePath,
              line: lineIndex + 1,
              context: line.trim()
            }
          });
        }
      }
    }

    return calls;
  }

  private extractTypeDefinitions(
    filePath: string,
    content: string,
    lines: string[]
  ): TypeDefinition[] {
    const types: TypeDefinition[] = [];

    // TypeScript interface pattern
    const interfacePattern = /interface\s+(\w+)\s*{([^}]+)}/g;
    let match;

    while ((match = interfacePattern.exec(content)) !== null) {
      const name = match[1];
      const body = match[2];
      
      // Find line number
      const beforeMatch = content.substring(0, match.index);
      const lineNumber = beforeMatch.split('\n').length;

      // Parse properties
      const properties: { [key: string]: string } = {};
      const propPattern = /(\w+)(\??):\s*([^;\n]+)/g;
      let propMatch;

      while ((propMatch = propPattern.exec(body)) !== null) {
        const propName = propMatch[1];
        const optional = propMatch[2] === '?';
        const propType = propMatch[3].trim().replace(/[,;]$/, '');
        
        properties[propName] = optional ? `${propType} | undefined` : propType;
      }

      if (Object.keys(properties).length > 0) {
        types.push({
          name,
          properties,
          location: {
            file: filePath,
            line: lineNumber
          }
        });
      }
    }

    // Type alias pattern
    const typePattern = /type\s+(\w+)\s*=\s*{([^}]+)}/g;
    while ((match = typePattern.exec(content)) !== null) {
      const name = match[1];
      const body = match[2];
      
      const beforeMatch = content.substring(0, match.index);
      const lineNumber = beforeMatch.split('\n').length;

      const properties: { [key: string]: string } = {};
      const propPattern = /(\w+)(\??):\s*([^;\n,]+)/g;
      let propMatch;

      while ((propMatch = propPattern.exec(body)) !== null) {
        const propName = propMatch[1];
        const optional = propMatch[2] === '?';
        const propType = propMatch[3].trim();
        
        properties[propName] = optional ? `${propType} | undefined` : propType;
      }

      if (Object.keys(properties).length > 0) {
        types.push({
          name,
          properties,
          location: {
            file: filePath,
            line: lineNumber
          }
        });
      }
    }

    return types;
  }

  private extractFieldUsage(
    filePath: string,
    content: string,
    lines: string[]
  ): APIUsage[] {
    const usages: APIUsage[] = [];

    // Look for patterns like response.data.fieldName, data.fieldName after API calls
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
      const line = lines[lineIndex];

      // Skip if this line contains an API call (we handle those separately)
      if (this.containsAPICall(line)) continue;

      // Look for field access patterns
      const fieldPatterns = [
        /response\.data\.(\w+)/g,
        /data\.(\w+)/g,
        /result\.(\w+)/g,
        /\.json\(\)\.then\([^)]*(\w+)[^)]*\)/g,
        /const\s*{\s*([^}]+)\s*}\s*=\s*response/g,
        /const\s*{\s*([^}]+)\s*}\s*=\s*data/g,
      ];

      const usedFields: string[] = [];

      for (const pattern of fieldPatterns) {
        let match;
        const globalPattern = new RegExp(pattern.source, pattern.flags);
        
        while ((match = globalPattern.exec(line)) !== null) {
          if (match[1]) {
            // Handle destructuring
            if (match[1].includes(',')) {
              const fields = match[1].split(',').map(f => f.trim().split(':')[0].trim());
              usedFields.push(...fields);
            } else {
              usedFields.push(match[1]);
            }
          }
        }
      }

      if (usedFields.length > 0) {
        // Try to find the associated API endpoint by looking backwards
        const endpoint = this.findAssociatedEndpoint(lines, lineIndex);
        
        if (endpoint) {
          usages.push({
            endpoint: endpoint.url,
            method: endpoint.method,
            usedFields,
            location: {
              file: filePath,
              line: lineIndex + 1,
              context: line.trim()
            }
          });
        }
      }
    }

    return usages;
  }

  private extractUsedFieldsAroundLine(lines: string[], lineIndex: number): string[] {
    const fields: string[] = [];
    const contextRange = 10; // Look 10 lines before and after

    const start = Math.max(0, lineIndex - contextRange);
    const end = Math.min(lines.length, lineIndex + contextRange);

    for (let i = start; i < end; i++) {
      const line = lines[i];
      
      // Extract field references
      const fieldMatches = line.match(/\.(\w+)/g) || [];
      for (const match of fieldMatches) {
        const field = match.substring(1);
        if (field && !['then', 'catch', 'json', 'data', 'response'].includes(field)) {
          fields.push(field);
        }
      }

      // Extract destructured fields
      const destructureMatch = line.match(/const\s*{\s*([^}]+)\s*}/);
      if (destructureMatch) {
        const destructuredFields = destructureMatch[1]
          .split(',')
          .map(f => f.trim().split(':')[0].trim())
          .filter(f => f.length > 0);
        fields.push(...destructuredFields);
      }
    }

    return [...new Set(fields)]; // Remove duplicates
  }

  private extractResponseHandling(lines: string[], lineIndex: number): string[] {
    const handling: string[] = [];
    const contextRange = 5;

    const start = lineIndex;
    const end = Math.min(lines.length, lineIndex + contextRange);

    for (let i = start; i < end; i++) {
      const line = lines[i];
      
      if (line.includes('.then(')) handling.push('promise_then');
      if (line.includes('.catch(')) handling.push('promise_catch');
      if (line.includes('await')) handling.push('async_await');
      if (line.includes('.json()')) handling.push('json_parsing');
      if (line.includes('JSON.parse')) handling.push('manual_json_parse');
    }

    return [...new Set(handling)];
  }

  private looksLikeAPIUrl(url: string): boolean {
    // Skip external URLs that are clearly not APIs
    const skipPatterns = [
      /^https?:\/\/(www\.)?(google|facebook|twitter|github)\.com/,
      /\.(css|js|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf)$/,
      /^mailto:|^tel:|^ftp:/
    ];

    if (skipPatterns.some(pattern => pattern.test(url))) {
      return false;
    }

    // Consider it an API URL if it contains common API patterns
    const apiPatterns = [
      /\/api\//,
      /\/v\d+\//,
      /\/graphql/,
      /\/rest\//,
      /\.(json|xml)$/,
      /\/users|\/posts|\/comments|\/orders|\/products/,
    ];

    return apiPatterns.some(pattern => pattern.test(url)) || 
           url.startsWith('/') || 
           url.startsWith('api/') ||
           url.includes('localhost') ||
           url.includes('127.0.0.1');
  }

  private normalizeUrl(url: string): string {
    // Remove backticks from template literals
    url = url.replace(/^`|`$/g, '');

    // Replace template variables with :param
    url = url.replace(/\$\{[^}]+\}/g, ':param');

    // Remove base URL prefix (anything before /api/ or first real path)
    const apiPathMatch = url.match(/(\/api\/.*)/);
    if (apiPathMatch) {
      url = apiPathMatch[1];
    } else {
      // Remove :param prefix (e.g. :param/api/users → /api/users)
      url = url.replace(/^:param/, '');
    }

    // Clean up double slashes
    url = url.replace(/\/\//g, '/');

    // Ensure starts with /
    if (!url.startsWith('/')) {
      url = '/' + url;
    }

    // Remove query strings
    url = url.replace(/\?.*$/, '');

    // Remove trailing slash
    url = url.replace(/\/$/, '');

    return url;
  }

  private containsAPICall(line: string): boolean {
    const apiCallPatterns = [
      /fetch\s*\(/,
      /axios\./,
      /http\./,
      /client\./,
      /ky\./
    ];

    return apiCallPatterns.some(pattern => pattern.test(line));
  }

  private findAssociatedEndpoint(lines: string[], currentLine: number): { url: string; method: string } | null {
    // Look backwards for the nearest API call
    for (let i = currentLine - 1; i >= Math.max(0, currentLine - 20); i--) {
      const line = lines[i];
      
      // Try to extract API call from this line
      const patterns = [
        /fetch\s*\(\s*['"`]([^'"`]+)['"`]/,
        /axios\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/,
        /http\.(get|post|put|patch|delete)\s*\(\s*['"`]([^'"`]+)['"`]/,
      ];

      for (const pattern of patterns) {
        const match = pattern.exec(line);
        if (match) {
          if (match.length === 2) {
            // fetch pattern
            return { url: this.normalizeUrl(match[1]), method: 'GET' };
          } else if (match.length === 3) {
            // method + url pattern
            return { url: this.normalizeUrl(match[2]), method: match[1].toUpperCase() };
          }
        }
      }
    }

    return null;
  }
}