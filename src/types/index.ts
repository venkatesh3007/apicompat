// Core types for API compatibility checking

export interface APIEndpoint {
  path: string;
  method: string;
  requestSchema?: APISchema;
  responseSchema?: APISchema;
  statusCodes: number[];
  deprecated?: boolean;
  source: 'openapi' | 'server' | 'client';
  location?: {
    file: string;
    line: number;
  };
}

export interface APISchema {
  type: string;
  properties?: { [key: string]: APIProperty };
  required?: string[];
  items?: APISchema; // for arrays
}

export interface APIProperty {
  type: string;
  required?: boolean;
  deprecated?: boolean;
  description?: string;
  format?: string;
  enum?: any[];
  items?: APISchema; // for arrays
  properties?: { [key: string]: APIProperty }; // for objects
}

export interface APIUsage {
  endpoint: string;
  method: string;
  usedFields: string[];
  location: {
    file: string;
    line: number;
    context: string; // surrounding code
  };
}

export interface CompatibilityIssue {
  type: 'removed_field' | 'type_change' | 'renamed_field' | 'new_required' | 
        'removed_endpoint' | 'status_change' | 'path_change';
  severity: 'error' | 'warning' | 'info';
  endpoint?: string;
  field?: string;
  oldValue?: any;
  newValue?: any;
  message: string;
  locations: Array<{
    file: string;
    line: number;
    context: string;
  }>;
  suggestion?: string;
}

export interface APICompatConfig {
  spec?: string;
  server?: {
    path: string;
    framework: 'auto' | 'express' | 'fastify' | 'nextjs' | 'rails' | 'django';
  };
  clients: string[];
  exclude: string[];
  severity: {
    removedField: 'error' | 'warning' | 'info';
    typeChange: 'error' | 'warning' | 'info';
    newRequired: 'error' | 'warning' | 'info';
    removedEndpoint: 'error' | 'warning' | 'info';
    addedOptional: 'error' | 'warning' | 'info';
  };
}

export interface CheckOptions {
  spec?: string;
  server?: string;
  clients?: string[];
  format: 'text' | 'json' | 'markdown';
  config?: APICompatConfig;
}

export interface DiffOptions {
  format: 'text' | 'json' | 'markdown';
}

export interface SnapshotOptions {
  spec: string;
  output: string;
}

// OpenAPI types
export interface OpenAPISpec {
  openapi: string;
  info: {
    title: string;
    version: string;
  };
  paths: { [path: string]: PathItem };
  components?: {
    schemas?: { [name: string]: Schema };
  };
}

export interface PathItem {
  get?: Operation;
  post?: Operation;
  put?: Operation;
  patch?: Operation;
  delete?: Operation;
  options?: Operation;
  head?: Operation;
}

export interface Operation {
  summary?: string;
  operationId?: string;
  parameters?: Parameter[];
  requestBody?: RequestBody;
  responses: { [statusCode: string]: Response };
  deprecated?: boolean;
}

export interface Parameter {
  name: string;
  in: 'query' | 'header' | 'path' | 'cookie';
  required?: boolean;
  schema: Schema;
}

export interface RequestBody {
  required?: boolean;
  content: { [mediaType: string]: MediaTypeObject };
}

export interface Response {
  description: string;
  content?: { [mediaType: string]: MediaTypeObject };
}

export interface MediaTypeObject {
  schema: Schema;
}

export interface Schema {
  type?: string;
  properties?: { [key: string]: Schema };
  required?: string[];
  items?: Schema;
  $ref?: string;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  enum?: any[];
  format?: string;
  description?: string;
  deprecated?: boolean;
}

// Server route detection types
export interface ServerRoute {
  method: string;
  path: string;
  handler: string;
  middleware?: string[];
  location: {
    file: string;
    line: number;
  };
}

// Client code detection types
export interface ClientAPICall {
  method: string;
  url: string;
  usedFields: string[];
  responseHandling: string[];
  location: {
    file: string;
    line: number;
    context: string;
  };
}

export interface TypeDefinition {
  name: string;
  properties: { [key: string]: string };
  location: {
    file: string;
    line: number;
  };
}