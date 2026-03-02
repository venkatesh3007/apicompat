import { 
  APIEndpoint, 
  APIUsage, 
  ClientAPICall, 
  TypeDefinition, 
  CompatibilityIssue, 
  APICompatConfig,
  APISchema,
  APIProperty
} from '../types';

export class CompatibilityChecker {
  private config: APICompatConfig;

  constructor(config: APICompatConfig) {
    this.config = config;
  }

  checkCompatibility(
    specEndpoints: APIEndpoint[],
    serverEndpoints: APIEndpoint[],
    clientCalls: ClientAPICall[],
    clientUsages: APIUsage[],
    typeDefinitions: TypeDefinition[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    // Create lookup maps for faster comparison
    const specMap = this.createEndpointMap(specEndpoints);
    const serverMap = this.createEndpointMap(serverEndpoints);
    const clientMap = this.createClientCallMap(clientCalls);

    // Check for removed endpoints
    issues.push(...this.checkRemovedEndpoints(clientCalls, specMap, serverMap));

    // Check for status code changes
    issues.push(...this.checkStatusCodeChanges(clientCalls, specEndpoints));

    // Check for path changes
    issues.push(...this.checkPathChanges(clientCalls, specEndpoints, serverEndpoints));

    // Check field-level compatibility
    issues.push(...this.checkFieldCompatibility(clientUsages, typeDefinitions, specEndpoints));

    // Check for removed fields in responses
    issues.push(...this.checkRemovedFields(clientUsages, specEndpoints));

    // Check for type changes
    issues.push(...this.checkTypeChanges(typeDefinitions, specEndpoints));

    // Check for new required fields
    issues.push(...this.checkNewRequiredFields(clientCalls, specEndpoints));

    // Apply severity configuration
    return this.applySeverityConfig(issues);
  }

  private createEndpointMap(endpoints: APIEndpoint[]): Map<string, APIEndpoint> {
    const map = new Map<string, APIEndpoint>();
    for (const endpoint of endpoints) {
      const key = `${endpoint.method}:${this.normalizePathForComparison(endpoint.path)}`;
      map.set(key, endpoint);
    }
    return map;
  }

  private createClientCallMap(calls: ClientAPICall[]): Map<string, ClientAPICall[]> {
    const map = new Map<string, ClientAPICall[]>();
    for (const call of calls) {
      const key = `${call.method}:${this.normalizePathForComparison(call.url)}`;
      const existing = map.get(key) || [];
      existing.push(call);
      map.set(key, existing);
    }
    return map;
  }

  private checkRemovedEndpoints(
    clientCalls: ClientAPICall[],
    specMap: Map<string, APIEndpoint>,
    serverMap: Map<string, APIEndpoint>
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    for (const call of clientCalls) {
      const normalizedPath = this.normalizePathForComparison(call.url);
      const key = `${call.method}:${normalizedPath}`;

      // Check if endpoint exists in spec or server
      const hasSpec = specMap.has(key);
      const hasServer = serverMap.has(key);

      if (!hasSpec && !hasServer) {
        // Try fuzzy matching for potential path changes
        const suggestion = this.findSimilarEndpoint(call, specMap, serverMap);

        // Deduplicate: check if we already reported this endpoint
        const issueKey = `${call.method}:${normalizedPath}`;
        const existing = issues.find(i => i.endpoint === `${call.method} ${normalizedPath}`);
        if (existing) {
          // Add location to existing issue
          existing.locations.push({
            file: call.location.file,
            line: call.location.line,
            context: call.location.context
          });
        } else {
          issues.push({
            type: 'removed_endpoint',
            severity: 'error',
            endpoint: `${call.method} ${normalizedPath}`,
            message: `Endpoint '${call.method} ${normalizedPath}' not found in API specification or server routes`,
            locations: [{
              file: call.location.file,
              line: call.location.line,
              context: call.location.context
            }],
            suggestion: suggestion ? `Did you mean '${suggestion.method} ${suggestion.path}'?` : undefined
          });
        }
      }
    }

    return issues;
  }

  private checkStatusCodeChanges(
    clientCalls: ClientAPICall[],
    specEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    for (const call of clientCalls) {
      const matchingEndpoints = specEndpoints.filter(ep => 
        this.pathsMatch(ep.path, call.url) && ep.method === call.method
      );

      for (const endpoint of matchingEndpoints) {
        // Check if client expects 200 but endpoint returns different codes
        if (call.responseHandling.includes('json_parsing') || 
            call.responseHandling.includes('promise_then')) {
          
          const has200 = endpoint.statusCodes.includes(200);
          const hasOtherSuccess = endpoint.statusCodes.some(code => code >= 200 && code < 300);

          if (!has200 && hasOtherSuccess) {
            const actualCodes = endpoint.statusCodes.filter(code => code >= 200 && code < 300);
            
            issues.push({
              type: 'status_change',
              severity: 'warning',
              endpoint: `${endpoint.method} ${endpoint.path}`,
              message: `Endpoint returns status code(s) ${actualCodes.join(', ')} instead of expected 200`,
              oldValue: 200,
              newValue: actualCodes,
              locations: [{
                file: call.location.file,
                line: call.location.line,
                context: call.location.context
              }],
              suggestion: 'Update client code to handle the new status code(s)'
            });
          }
        }
      }
    }

    return issues;
  }

  private checkPathChanges(
    clientCalls: ClientAPICall[],
    specEndpoints: APIEndpoint[],
    serverEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];
    const allEndpoints = [...specEndpoints, ...serverEndpoints];

    for (const call of clientCalls) {
      // Check if path has changed (versioning, restructuring)
      const exactMatch = allEndpoints.some(ep => 
        this.pathsMatch(ep.path, call.url) && ep.method === call.method
      );

      if (!exactMatch) {
        // Look for similar paths (version changes, etc.)
        const similarEndpoint = this.findSimilarPath(call.url, call.method, allEndpoints);
        
        if (similarEndpoint && this.calculatePathSimilarity(call.url, similarEndpoint.path) > 0.7) {
          issues.push({
            type: 'path_change',
            severity: 'error',
            endpoint: `${call.method} ${call.url}`,
            message: `Path may have changed from '${call.url}' to '${similarEndpoint.path}'`,
            oldValue: call.url,
            newValue: similarEndpoint.path,
            locations: [{
              file: call.location.file,
              line: call.location.line,
              context: call.location.context
            }],
            suggestion: `Update client to use '${similarEndpoint.path}'`
          });
        }
      }
    }

    return issues;
  }

  private checkFieldCompatibility(
    clientUsages: APIUsage[],
    typeDefinitions: TypeDefinition[],
    specEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    // Group usages by endpoint
    const usageMap = new Map<string, APIUsage[]>();
    for (const usage of clientUsages) {
      const key = `${usage.method}:${this.normalizePathForComparison(usage.endpoint)}`;
      const existing = usageMap.get(key) || [];
      existing.push(usage);
      usageMap.set(key, existing);
    }

    // Check each endpoint's field usage
    for (const [endpointKey, usages] of usageMap) {
      const [method, path] = endpointKey.split(':');
      
      const matchingSpecs = specEndpoints.filter(ep => 
        ep.method === method && this.normalizePathForComparison(ep.path) === path
      );

      for (const spec of matchingSpecs) {
        if (!spec.responseSchema) continue;

        for (const usage of usages) {
          for (const fieldName of usage.usedFields) {
            const fieldExists = this.fieldExistsInSchema(fieldName, spec.responseSchema);
            
            if (!fieldExists) {
              issues.push({
                type: 'removed_field',
                severity: 'error',
                endpoint: `${method} ${spec.path}`,
                field: fieldName,
                message: `Field '${fieldName}' used in client but not defined in API response schema`,
                locations: [{
                  file: usage.location.file,
                  line: usage.location.line,
                  context: usage.location.context
                }]
              });
            }
          }
        }
      }
    }

    return issues;
  }

  private checkRemovedFields(
    clientUsages: APIUsage[],
    specEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    for (const usage of clientUsages) {
      const matchingEndpoints = specEndpoints.filter(ep => 
        this.pathsMatch(ep.path, usage.endpoint) && ep.method === usage.method
      );

      for (const endpoint of matchingEndpoints) {
        if (!endpoint.responseSchema) continue;

        for (const fieldName of usage.usedFields) {
          if (!this.fieldExistsInSchema(fieldName, endpoint.responseSchema)) {
            // Check if field might have been renamed
            const similarField = this.findSimilarField(fieldName, endpoint.responseSchema);

            issues.push({
              type: 'removed_field',
              severity: 'error',
              endpoint: `${endpoint.method} ${endpoint.path}`,
              field: fieldName,
              message: `Field '${fieldName}' is used in client code but not found in response schema`,
              locations: [{
                file: usage.location.file,
                line: usage.location.line,
                context: usage.location.context
              }],
              suggestion: similarField ? `Did you mean '${similarField}'?` : undefined
            });
          }
        }
      }
    }

    return issues;
  }

  private checkTypeChanges(
    typeDefinitions: TypeDefinition[],
    specEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    for (const typeDef of typeDefinitions) {
      // Find matching endpoint responses
      for (const endpoint of specEndpoints) {
        if (!endpoint.responseSchema) continue;

        for (const [fieldName, clientType] of Object.entries(typeDef.properties)) {
          const schemaField = this.findFieldInSchema(fieldName, endpoint.responseSchema);
          
          if (schemaField) {
            const schemaType = this.normalizeType(schemaField.type);
            const normalizedClientType = this.normalizeType(clientType);

            if (schemaType !== normalizedClientType && !this.areTypesCompatible(normalizedClientType, schemaType)) {
              issues.push({
                type: 'type_change',
                severity: 'error',
                endpoint: `${endpoint.method} ${endpoint.path}`,
                field: fieldName,
                message: `Field '${fieldName}' type changed from '${normalizedClientType}' to '${schemaType}'`,
                oldValue: normalizedClientType,
                newValue: schemaType,
                locations: [{
                  file: typeDef.location.file,
                  line: typeDef.location.line,
                  context: `interface ${typeDef.name}`
                }]
              });
            }
          }
        }
      }
    }

    return issues;
  }

  private checkNewRequiredFields(
    clientCalls: ClientAPICall[],
    specEndpoints: APIEndpoint[]
  ): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];

    for (const call of clientCalls) {
      const matchingEndpoints = specEndpoints.filter(ep => 
        this.pathsMatch(ep.path, call.url) && ep.method === call.method
      );

      for (const endpoint of matchingEndpoints) {
        if (!endpoint.requestSchema) continue;

        // Check if API now requires fields that client doesn't send
        const requiredFields = this.getRequiredFields(endpoint.requestSchema);
        
        for (const field of requiredFields) {
          // This is a simplified check - in practice, you'd analyze the actual request body
          if (!call.usedFields.includes(field)) {
            issues.push({
              type: 'new_required',
              severity: 'error',
              endpoint: `${endpoint.method} ${endpoint.path}`,
              field: field,
              message: `Field '${field}' is now required but client code doesn't provide it`,
              locations: [{
                file: call.location.file,
                line: call.location.line,
                context: call.location.context
              }],
              suggestion: `Add '${field}' to the request body`
            });
          }
        }
      }
    }

    return issues;
  }

  // Helper methods
  
  private normalizePathForComparison(path: string): string {
    return path
      .replace(/\/+/g, '/') // normalize multiple slashes
      .replace(/\/$/, '') // remove trailing slash
      .replace(/:(\w+)/g, '{$1}') // convert :param to {param}
      .replace(/\{(\w+)\}/g, ':$1'); // normalize param format
  }

  private pathsMatch(specPath: string, clientPath: string): boolean {
    const normalized1 = this.normalizePathForComparison(specPath);
    const normalized2 = this.normalizePathForComparison(clientPath);
    
    // Exact match
    if (normalized1 === normalized2) return true;
    
    // Pattern match (parameters)
    const pattern1 = normalized1.replace(/:(\w+)/g, '([^/]+)');
    const pattern2 = normalized2.replace(/:(\w+)/g, '([^/]+)');
    
    const regex1 = new RegExp(`^${pattern1}$`);
    const regex2 = new RegExp(`^${pattern2}$`);
    
    return regex1.test(normalized2) || regex2.test(normalized1);
  }

  private findSimilarEndpoint(
    call: ClientAPICall,
    specMap: Map<string, APIEndpoint>,
    serverMap: Map<string, APIEndpoint>
  ): APIEndpoint | null {
    const allEndpoints = [...Array.from(specMap.values()), ...Array.from(serverMap.values())];
    
    let bestMatch: APIEndpoint | null = null;
    let bestScore = 0;

    for (const endpoint of allEndpoints) {
      const score = this.calculateSimilarityScore(call, endpoint);
      if (score > bestScore && score > 0.6) {
        bestScore = score;
        bestMatch = endpoint;
      }
    }

    return bestMatch;
  }

  private findSimilarPath(
    clientPath: string, 
    method: string, 
    endpoints: APIEndpoint[]
  ): APIEndpoint | null {
    let bestMatch: APIEndpoint | null = null;
    let bestScore = 0;

    for (const endpoint of endpoints) {
      if (endpoint.method === method) {
        const score = this.calculatePathSimilarity(clientPath, endpoint.path);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = endpoint;
        }
      }
    }

    return bestMatch;
  }

  private calculateSimilarityScore(call: ClientAPICall, endpoint: APIEndpoint): number {
    let score = 0;

    // Method match
    if (call.method === endpoint.method) {
      score += 0.3;
    }

    // Path similarity
    const pathScore = this.calculatePathSimilarity(call.url, endpoint.path);
    score += pathScore * 0.7;

    return score;
  }

  private calculatePathSimilarity(path1: string, path2: string): number {
    const parts1 = path1.split('/').filter(p => p.length > 0);
    const parts2 = path2.split('/').filter(p => p.length > 0);
    
    if (parts1.length === 0 && parts2.length === 0) return 1;
    if (parts1.length === 0 || parts2.length === 0) return 0;

    let matches = 0;
    const maxLength = Math.max(parts1.length, parts2.length);

    for (let i = 0; i < Math.min(parts1.length, parts2.length); i++) {
      const part1 = parts1[i];
      const part2 = parts2[i];

      if (part1 === part2) {
        matches += 1;
      } else if (this.isParameter(part1) && this.isParameter(part2)) {
        matches += 0.8; // Parameters are similar but not exact
      } else if (this.levenshteinDistance(part1, part2) <= 2) {
        matches += 0.5; // Close strings
      }
    }

    return matches / maxLength;
  }

  private isParameter(part: string): boolean {
    return part.startsWith(':') || part.startsWith('{') || part.startsWith('[');
  }

  private levenshteinDistance(str1: string, str2: string): number {
    const matrix: number[][] = [];

    for (let i = 0; i <= str2.length; i++) {
      matrix[i] = [i];
    }

    for (let j = 0; j <= str1.length; j++) {
      matrix[0][j] = j;
    }

    for (let i = 1; i <= str2.length; i++) {
      for (let j = 1; j <= str1.length; j++) {
        if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }

    return matrix[str2.length][str1.length];
  }

  private fieldExistsInSchema(fieldName: string, schema: APISchema): boolean {
    if (!schema.properties) return false;
    
    // Direct field check
    if (schema.properties[fieldName]) return true;
    
    // Nested object check
    for (const [propName, prop] of Object.entries(schema.properties)) {
      if (prop.properties) {
        const nestedSchema: APISchema = {
          type: 'object',
          properties: prop.properties
        };
        if (this.fieldExistsInSchema(fieldName, nestedSchema)) {
          return true;
        }
      }
    }
    
    return false;
  }

  private findFieldInSchema(fieldName: string, schema: APISchema): APIProperty | null {
    if (!schema.properties) return null;
    
    if (schema.properties[fieldName]) {
      return schema.properties[fieldName];
    }
    
    // Check nested objects
    for (const [propName, prop] of Object.entries(schema.properties)) {
      if (prop.properties) {
        const nestedSchema: APISchema = {
          type: 'object',
          properties: prop.properties
        };
        const nested = this.findFieldInSchema(fieldName, nestedSchema);
        if (nested) return nested;
      }
    }
    
    return null;
  }

  private findSimilarField(fieldName: string, schema: APISchema): string | null {
    if (!schema.properties) return null;
    
    let bestMatch: string | null = null;
    let bestScore = 0;

    for (const propName of Object.keys(schema.properties)) {
      const score = 1 - this.levenshteinDistance(fieldName, propName) / Math.max(fieldName.length, propName.length);
      if (score > bestScore && score > 0.6) {
        bestScore = score;
        bestMatch = propName;
      }
    }

    return bestMatch;
  }

  private normalizeType(type: string): string {
    type = type.trim();
    
    // Handle TypeScript union types with undefined
    type = type.replace(/\s*\|\s*undefined$/, '');
    type = type.replace(/^undefined\s*\|\s*/, '');
    
    // Normalize common type aliases
    const typeMap: { [key: string]: string } = {
      'number': 'number',
      'string': 'string',
      'boolean': 'boolean',
      'object': 'object',
      'array': 'array',
      'integer': 'number',
      'float': 'number',
      'double': 'number',
      'text': 'string',
      'bool': 'boolean'
    };

    return typeMap[type.toLowerCase()] || type;
  }

  private areTypesCompatible(clientType: string, schemaType: string): boolean {
    // Some types are compatible even if not exact
    const compatibleTypes: { [key: string]: string[] } = {
      'number': ['integer', 'float', 'double'],
      'string': ['text'],
      'boolean': ['bool']
    };

    const clientCompatible = compatibleTypes[clientType] || [];
    const schemaCompatible = compatibleTypes[schemaType] || [];

    return clientCompatible.includes(schemaType) || 
           schemaCompatible.includes(clientType);
  }

  private getRequiredFields(schema: APISchema): string[] {
    return schema.required || [];
  }

  private applySeverityConfig(issues: CompatibilityIssue[]): CompatibilityIssue[] {
    return issues.map(issue => ({
      ...issue,
      severity: this.getSeverityForIssueType(issue.type)
    }));
  }

  private getSeverityForIssueType(issueType: string): 'error' | 'warning' | 'info' {
    const severityMap: { [key: string]: keyof APICompatConfig['severity'] } = {
      'removed_field': 'removedField',
      'type_change': 'typeChange',
      'new_required': 'newRequired',
      'removed_endpoint': 'removedEndpoint'
    };

    const configKey = severityMap[issueType];
    return configKey && configKey in this.config.severity ? this.config.severity[configKey] : 'error';
  }
}