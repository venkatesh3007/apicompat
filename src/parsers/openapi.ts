import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'yaml';
import { 
  OpenAPISpec, 
  APIEndpoint, 
  APISchema, 
  APIProperty, 
  Schema 
} from '../types';

export class OpenAPIParser {
  private spec: OpenAPISpec;
  private resolvedSchemas: Map<string, Schema> = new Map();

  constructor(spec: OpenAPISpec) {
    this.spec = spec;
    this.resolveReferences();
  }

  static async fromFile(filePath: string): Promise<OpenAPIParser> {
    const content = fs.readFileSync(filePath, 'utf-8');
    const ext = path.extname(filePath).toLowerCase();
    
    let spec: OpenAPISpec;
    if (ext === '.yaml' || ext === '.yml') {
      spec = yaml.parse(content);
    } else if (ext === '.json') {
      spec = JSON.parse(content);
    } else {
      throw new Error(`Unsupported file type: ${ext}. Use .yaml, .yml, or .json`);
    }

    return new OpenAPIParser(spec);
  }

  getEndpoints(): APIEndpoint[] {
    const endpoints: APIEndpoint[] = [];

    for (const [path, pathItem] of Object.entries(this.spec.paths)) {
      const methods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const;
      
      for (const method of methods) {
        const operation = pathItem[method];
        if (!operation) continue;

        const endpoint: APIEndpoint = {
          path,
          method: method.toUpperCase(),
          statusCodes: Object.keys(operation.responses).map(code => 
            code === 'default' ? 200 : parseInt(code)
          ).filter(code => !isNaN(code)),
          deprecated: operation.deprecated,
          source: 'openapi'
        };

        // Parse request schema
        if (operation.requestBody) {
          const requestSchema = this.extractSchemaFromRequestBody(operation.requestBody);
          if (requestSchema) {
            endpoint.requestSchema = requestSchema;
          }
        }

        // Parse response schema (use first successful response)
        const successResponse = Object.entries(operation.responses).find(
          ([code]) => code.startsWith('2') || code === 'default'
        );
        
        if (successResponse && successResponse[1].content) {
          const responseSchema = this.extractSchemaFromResponse(successResponse[1]);
          if (responseSchema) {
            endpoint.responseSchema = responseSchema;
          }
        }

        endpoints.push(endpoint);
      }
    }

    return endpoints;
  }

  private resolveReferences(): void {
    if (!this.spec.components?.schemas) return;

    // Pre-resolve all schema references
    for (const [name, schema] of Object.entries(this.spec.components.schemas)) {
      this.resolvedSchemas.set(`#/components/schemas/${name}`, schema);
    }
  }

  private resolveRef(ref: string): Schema | null {
    return this.resolvedSchemas.get(ref) || null;
  }

  private extractSchemaFromRequestBody(requestBody: any): APISchema | null {
    const content = requestBody.content;
    if (!content) return null;

    // Look for JSON content first
    const jsonContent = content['application/json'] || 
                       content['application/vnd.api+json'] ||
                       Object.values(content)[0];

    if (!jsonContent?.schema) return null;

    return this.convertSchema(jsonContent.schema);
  }

  private extractSchemaFromResponse(response: any): APISchema | null {
    const content = response.content;
    if (!content) return null;

    // Look for JSON content first
    const jsonContent = content['application/json'] || 
                       content['application/vnd.api+json'] ||
                       Object.values(content)[0];

    if (!jsonContent?.schema) return null;

    return this.convertSchema(jsonContent.schema);
  }

  private convertSchema(schema: Schema): APISchema {
    // Handle $ref
    if (schema.$ref) {
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.convertSchema(resolved);
      }
    }

    // Handle allOf, oneOf, anyOf
    if (schema.allOf) {
      // Merge all schemas
      const merged: APISchema = { type: 'object', properties: {} };
      for (const subSchema of schema.allOf) {
        const converted = this.convertSchema(subSchema);
        if (converted.properties) {
          merged.properties = { ...merged.properties, ...converted.properties };
        }
        if (converted.required) {
          merged.required = [...(merged.required || []), ...converted.required];
        }
      }
      return merged;
    }

    if (schema.oneOf || schema.anyOf) {
      // Use the first schema as primary, mark others as alternatives
      const schemas = schema.oneOf || schema.anyOf || [];
      return schemas.length > 0 ? this.convertSchema(schemas[0]) : { type: 'any' };
    }

    const apiSchema: APISchema = {
      type: schema.type || 'any',
      required: schema.required
    };

    // Handle object properties
    if (schema.properties) {
      apiSchema.properties = {};
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        apiSchema.properties[propName] = this.convertProperty(
          propSchema, 
          schema.required?.includes(propName)
        );
      }
    }

    // Handle array items
    if (schema.items) {
      apiSchema.items = this.convertSchema(schema.items);
    }

    return apiSchema;
  }

  private convertProperty(schema: Schema, isRequired = false): APIProperty {
    // Handle $ref
    if (schema.$ref) {
      const resolved = this.resolveRef(schema.$ref);
      if (resolved) {
        return this.convertProperty(resolved, isRequired);
      }
    }

    const property: APIProperty = {
      type: schema.type || 'any',
      required: isRequired,
      deprecated: schema.deprecated,
      description: schema.description,
      format: schema.format,
      enum: schema.enum
    };

    // Handle nested objects
    if (schema.properties) {
      property.properties = {};
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        property.properties[propName] = this.convertProperty(
          propSchema,
          schema.required?.includes(propName)
        );
      }
    }

    // Handle arrays
    if (schema.items) {
      property.items = this.convertSchema(schema.items);
    }

    return property;
  }

  getInfo() {
    return {
      title: this.spec.info.title,
      version: this.spec.info.version,
      openapi: this.spec.openapi
    };
  }

  // Compare with another OpenAPI spec
  static compareSpecs(oldSpec: OpenAPIParser, newSpec: OpenAPIParser): any[] {
    const changes: any[] = [];
    
    const oldEndpoints = oldSpec.getEndpoints();
    const newEndpoints = newSpec.getEndpoints();
    
    // Create lookup maps
    const oldEndpointMap = new Map(
      oldEndpoints.map(ep => [`${ep.method}:${ep.path}`, ep])
    );
    const newEndpointMap = new Map(
      newEndpoints.map(ep => [`${ep.method}:${ep.path}`, ep])
    );

    // Check for removed endpoints
    for (const [key, oldEndpoint] of oldEndpointMap) {
      if (!newEndpointMap.has(key)) {
        changes.push({
          type: 'removed_endpoint',
          path: oldEndpoint.path,
          method: oldEndpoint.method,
          severity: 'error'
        });
      }
    }

    // Check for added endpoints
    for (const [key, newEndpoint] of newEndpointMap) {
      if (!oldEndpointMap.has(key)) {
        changes.push({
          type: 'added_endpoint',
          path: newEndpoint.path,
          method: newEndpoint.method,
          severity: 'info'
        });
      }
    }

    // Check for changes in existing endpoints
    for (const [key, newEndpoint] of newEndpointMap) {
      const oldEndpoint = oldEndpointMap.get(key);
      if (!oldEndpoint) continue;

      // Compare schemas
      if (oldEndpoint.responseSchema && newEndpoint.responseSchema) {
        const schemaChanges = this.compareSchemas(
          oldEndpoint.responseSchema,
          newEndpoint.responseSchema,
          `${newEndpoint.method} ${newEndpoint.path}`
        );
        changes.push(...schemaChanges);
      }
    }

    return changes;
  }

  private static compareSchemas(
    oldSchema: APISchema, 
    newSchema: APISchema, 
    context: string
  ): any[] {
    const changes: any[] = [];

    if (!oldSchema.properties || !newSchema.properties) {
      return changes;
    }

    // Check for removed properties
    for (const [fieldName, oldProp] of Object.entries(oldSchema.properties)) {
      if (!newSchema.properties[fieldName]) {
        changes.push({
          type: 'removed_field',
          field: fieldName,
          endpoint: context,
          severity: 'error',
          message: `Field '${fieldName}' removed from ${context}`
        });
      }
    }

    // Check for type changes
    for (const [fieldName, newProp] of Object.entries(newSchema.properties)) {
      const oldProp = oldSchema.properties[fieldName];
      if (oldProp && oldProp.type !== newProp.type) {
        changes.push({
          type: 'type_change',
          field: fieldName,
          endpoint: context,
          oldValue: oldProp.type,
          newValue: newProp.type,
          severity: 'error',
          message: `Field '${fieldName}' type changed from ${oldProp.type} to ${newProp.type} in ${context}`
        });
      }
    }

    // Check for new required fields
    const oldRequired = new Set(oldSchema.required || []);
    const newRequired = new Set(newSchema.required || []);
    
    for (const field of newRequired) {
      if (!oldRequired.has(field)) {
        changes.push({
          type: 'new_required',
          field: field,
          endpoint: context,
          severity: 'error',
          message: `Field '${field}' is now required in ${context}`
        });
      }
    }

    return changes;
  }
}