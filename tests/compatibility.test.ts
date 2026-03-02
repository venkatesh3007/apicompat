import { OpenAPIParser } from '../src/parsers/openapi';
import { ServerRouteParser } from '../src/parsers/server-routes';
import { ClientCodeParser } from '../src/parsers/client-code';
import { CompatibilityChecker } from '../src/checkers/compatibility';
import { OutputFormatter } from '../src/formatters';
import { createDefaultConfig } from '../src/utils/config';
import { APIEndpoint, CompatibilityIssue } from '../src/types';
import * as path from 'path';

describe('API Compatibility Checker', () => {
  const testFixturesPath = path.join(__dirname, '../test-fixtures');
  const config = createDefaultConfig();

  describe('OpenAPI Parser', () => {
    it('should parse OpenAPI v1 spec correctly', async () => {
      const specPath = path.join(testFixturesPath, 'specs/api-v1.yaml');
      const parser = await OpenAPIParser.fromFile(specPath);
      const endpoints = parser.getEndpoints();
      
      expect(endpoints).toHaveLength(5);
      
      const getUsersEndpoint = endpoints.find(e => e.path === '/api/users' && e.method === 'GET');
      expect(getUsersEndpoint).toBeDefined();
      expect(getUsersEndpoint?.statusCodes).toContain(200);
      
      const createUserEndpoint = endpoints.find(e => e.path === '/api/users' && e.method === 'POST');
      expect(createUserEndpoint).toBeDefined();
      expect(createUserEndpoint?.statusCodes).toContain(201);
      
      const getUserByIdEndpoint = endpoints.find(e => e.path === '/api/users/{id}' && e.method === 'GET');
      expect(getUserByIdEndpoint).toBeDefined();
      expect(getUserByIdEndpoint?.responseSchema).toBeDefined();
      expect(getUserByIdEndpoint?.responseSchema?.properties?.id).toBeDefined();
    });

    it('should detect breaking changes between v1 and v2', async () => {
      const v1Parser = await OpenAPIParser.fromFile(path.join(testFixturesPath, 'specs/api-v1.yaml'));
      const v2Parser = await OpenAPIParser.fromFile(path.join(testFixturesPath, 'specs/api-v2.yaml'));
      
      const changes = OpenAPIParser.compareSpecs(v1Parser, v2Parser);
      
      expect(changes.length).toBeGreaterThan(0);
      
      // Should detect removed endpoints
      const removedEndpoint = changes.find(c => c.type === 'removed_endpoint');
      expect(removedEndpoint).toBeDefined();
      
      // Should detect type changes
      const typeChange = changes.find(c => c.type === 'type_change');
      expect(typeChange).toBeDefined();
      
      // Should detect removed fields
      const removedField = changes.find(c => c.type === 'removed_field');
      expect(removedField).toBeDefined();
    });
  });

  describe('Server Route Parser', () => {
    it('should parse Express routes correctly', async () => {
      const routesPath = path.join(testFixturesPath, 'server');
      const parser = new ServerRouteParser('express');
      const endpoints = await parser.parseDirectory(routesPath);
      
      expect(endpoints.length).toBeGreaterThan(0);
      
      const getUsersRoute = endpoints.find(e => e.path === '/api/users' && e.method === 'GET');
      expect(getUsersRoute).toBeDefined();
      expect(getUsersRoute?.source).toBe('server');
      
      const createUserRoute = endpoints.find(e => e.path === '/api/users' && e.method === 'POST');
      expect(createUserRoute).toBeDefined();
      
      const getUserByIdRoute = endpoints.find(e => e.path === '/api/users/:id' && e.method === 'GET');
      expect(getUserByIdRoute).toBeDefined();
    });

    it('should auto-detect Express framework', async () => {
      const routesPath = path.join(testFixturesPath, 'server');
      const parser = new ServerRouteParser('auto');
      const endpoints = await parser.parseDirectory(routesPath);
      
      expect(endpoints.length).toBeGreaterThan(0);
    });
  });

  describe('Client Code Parser', () => {
    it('should parse TypeScript client code correctly', async () => {
      const clientPath = path.join(testFixturesPath, 'clients/web');
      const parser = new ClientCodeParser();
      const { apiCalls, typeDefinitions, apiUsages } = await parser.parseDirectory(clientPath);
      
      expect(apiCalls.length).toBeGreaterThan(0);
      expect(typeDefinitions.length).toBeGreaterThan(0);
      
      // Check for axios calls
      const axiosCall = apiCalls.find(call => call.url.includes('/api/users') && call.method === 'GET');
      expect(axiosCall).toBeDefined();
      
      // Check for fetch calls
      const fetchCall = apiCalls.find(call => call.url.includes('/api/users') && call.responseHandling.includes('json_parsing'));
      expect(fetchCall).toBeDefined();
      
      // Check type definitions
      const userType = typeDefinitions.find(type => type.name === 'User');
      expect(userType).toBeDefined();
      expect(userType?.properties).toHaveProperty('firstName');
      expect(userType?.properties).toHaveProperty('lastName');
    });

    it('should parse React/TSX client code correctly', async () => {
      const clientPath = path.join(testFixturesPath, 'clients/mobile');
      const parser = new ClientCodeParser();
      const { apiCalls, typeDefinitions } = await parser.parseDirectory(clientPath);
      
      expect(apiCalls.length).toBeGreaterThan(0);
      
      // Check for fetch calls in React component
      const fetchCall = apiCalls.find(call => call.url.includes('/api/users'));
      expect(fetchCall).toBeDefined();
      
      // Check for different client patterns
      const httpClientCall = apiCalls.find(call => call.location.context.includes('api.get'));
      expect(httpClientCall).toBeDefined();
    });
  });

  describe('Compatibility Checker', () => {
    let specEndpoints: APIEndpoint[];
    let serverEndpoints: APIEndpoint[];
    let clientCalls: any[];
    let clientUsages: any[];
    let typeDefinitions: any[];

    beforeAll(async () => {
      // Parse test fixtures
      const specParser = await OpenAPIParser.fromFile(path.join(testFixturesPath, 'specs/api-v2.yaml'));
      specEndpoints = specParser.getEndpoints();

      const serverParser = new ServerRouteParser('express');
      serverEndpoints = await serverParser.parseDirectory(path.join(testFixturesPath, 'server'));

      const webClientParser = new ClientCodeParser();
      const webResults = await webClientParser.parseDirectory(path.join(testFixturesPath, 'clients/web'));

      const mobileClientParser = new ClientCodeParser();
      const mobileResults = await mobileClientParser.parseDirectory(path.join(testFixturesPath, 'clients/mobile'));

      clientCalls = [...webResults.apiCalls, ...mobileResults.apiCalls];
      clientUsages = [...webResults.apiUsages, ...mobileResults.apiUsages];
      typeDefinitions = [...webResults.typeDefinitions, ...mobileResults.typeDefinitions];
    });

    it('should detect removed endpoints', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should detect that clients call /api/users but spec only has /api/v2/users
      const removedEndpointIssues = issues.filter(issue => issue.type === 'removed_endpoint');
      expect(removedEndpointIssues.length).toBeGreaterThan(0);
      
      const removedUsersEndpoint = removedEndpointIssues.find(issue => 
        issue.endpoint?.includes('/api/users')
      );
      expect(removedUsersEndpoint).toBeDefined();
      expect(removedUsersEndpoint?.severity).toBe('error');
    });

    it('should detect removed fields', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should detect that clients use firstName/lastName but API only has fullName
      const removedFieldIssues = issues.filter(issue => issue.type === 'removed_field');
      expect(removedFieldIssues.length).toBeGreaterThan(0);
      
      const firstNameIssue = removedFieldIssues.find(issue => issue.field === 'firstName');
      expect(firstNameIssue).toBeDefined();
      expect(firstNameIssue?.severity).toBe('error');
    });

    it('should detect type changes', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should detect that id changed from number to string
      const typeChangeIssues = issues.filter(issue => issue.type === 'type_change');
      expect(typeChangeIssues.length).toBeGreaterThan(0);
      
      const idTypeChange = typeChangeIssues.find(issue => 
        issue.field === 'id' && issue.oldValue === 'number' && issue.newValue === 'string'
      );
      expect(idTypeChange).toBeDefined();
      expect(idTypeChange?.severity).toBe('error');
    });

    it('should detect path changes', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should detect that paths changed from /api/* to /api/v2/*
      const pathChangeIssues = issues.filter(issue => issue.type === 'path_change');
      expect(pathChangeIssues.length).toBeGreaterThan(0);
      
      const apiVersionChange = pathChangeIssues.find(issue => 
        issue.oldValue?.includes('/api/users') && issue.newValue?.includes('/api/v2/users')
      );
      expect(apiVersionChange).toBeDefined();
      expect(apiVersionChange?.severity).toBe('error');
    });

    it('should detect new required fields', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should detect that username is now required but clients don't send it
      const newRequiredIssues = issues.filter(issue => issue.type === 'new_required');
      expect(newRequiredIssues.length).toBeGreaterThan(0);
      
      const usernameRequired = newRequiredIssues.find(issue => issue.field === 'username');
      expect(usernameRequired).toBeDefined();
      expect(usernameRequired?.severity).toBe('error');
    });

    it('should provide helpful suggestions', async () => {
      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        clientCalls,
        clientUsages,
        typeDefinitions
      );

      // Should suggest similar endpoints/fields
      const issuesWithSuggestions = issues.filter(issue => issue.suggestion);
      expect(issuesWithSuggestions.length).toBeGreaterThan(0);
      
      const endpointSuggestion = issuesWithSuggestions.find(issue => 
        issue.suggestion?.includes('v2')
      );
      expect(endpointSuggestion).toBeDefined();
    });
  });

  describe('Output Formatter', () => {
    const mockIssues: CompatibilityIssue[] = [
      {
        type: 'removed_endpoint',
        severity: 'error',
        endpoint: 'GET /api/users',
        message: 'Endpoint removed',
        locations: [{
          file: 'client.ts',
          line: 10,
          context: 'fetch("/api/users")'
        }]
      },
      {
        type: 'removed_field',
        severity: 'error',
        endpoint: 'GET /api/users/1',
        field: 'firstName',
        message: 'Field removed',
        locations: [{
          file: 'types.ts',
          line: 5,
          context: 'firstName: string'
        }],
        suggestion: 'Use fullName instead'
      }
    ];

    it('should format text output correctly', () => {
      const formatter = new OutputFormatter();
      const output = formatter.formatText(mockIssues, false);
      
      expect(output.content).toContain('🔍 Found 2 API compatibility issue(s)');
      expect(output.content).toContain('🔴 ERRORS (2)');
      expect(output.content).toContain('Removed Endpoint');
      expect(output.content).toContain('Removed Field');
      expect(output.content).toContain('client.ts:10');
      expect(output.content).toContain('Use fullName instead');
      expect(output.hasErrors).toBe(true);
      expect(output.summary.total).toBe(2);
      expect(output.summary.errors).toBe(2);
    });

    it('should format JSON output correctly', () => {
      const formatter = new OutputFormatter();
      const output = formatter.formatJson(mockIssues);
      
      const parsed = JSON.parse(output.content);
      expect(parsed.summary.total).toBe(2);
      expect(parsed.summary.errors).toBe(2);
      expect(parsed.issues).toHaveLength(2);
      expect(parsed.issues[0].type).toBe('removed_endpoint');
      expect(parsed.issues[1].suggestion).toBe('Use fullName instead');
    });

    it('should format markdown output correctly', () => {
      const formatter = new OutputFormatter();
      const output = formatter.formatMarkdown(mockIssues);
      
      expect(output.content).toContain('# 🔍 API Compatibility Report');
      expect(output.content).toContain('## 🔴 Errors');
      expect(output.content).toContain('| 🔴 Errors | 2 |');
      expect(output.content).toContain('**Removed Endpoint** in `GET /api/users`');
      expect(output.content).toContain('`client.ts:10`');
      expect(output.content).toContain('**💡 Suggestion:** Use fullName instead');
    });

    it('should handle empty issues list', () => {
      const formatter = new OutputFormatter();
      const output = formatter.formatText([], false);
      
      expect(output.content).toContain('✅ No API compatibility issues found!');
      expect(output.hasErrors).toBe(false);
      expect(output.summary.total).toBe(0);
    });
  });

  describe('Integration Tests', () => {
    it('should run full compatibility check on test fixtures', async () => {
      // This tests the complete flow from parsing to compatibility checking
      const specParser = await OpenAPIParser.fromFile(path.join(testFixturesPath, 'specs/api-v2.yaml'));
      const specEndpoints = specParser.getEndpoints();

      const serverParser = new ServerRouteParser('express');
      const serverEndpoints = await serverParser.parseDirectory(path.join(testFixturesPath, 'server'));

      const clientParser = new ClientCodeParser();
      const { apiCalls, typeDefinitions, apiUsages } = await clientParser.parseDirectory(path.join(testFixturesPath, 'clients'));

      const checker = new CompatibilityChecker(config);
      const issues = checker.checkCompatibility(
        specEndpoints,
        serverEndpoints,
        apiCalls,
        apiUsages,
        typeDefinitions
      );

      // Should find multiple compatibility issues
      expect(issues.length).toBeGreaterThan(5);
      
      // Should have issues of different types
      const issueTypes = new Set(issues.map(i => i.type));
      expect(issueTypes.size).toBeGreaterThan(2);
      
      // Should have error severity issues (breaking changes)
      const errorIssues = issues.filter(i => i.severity === 'error');
      expect(errorIssues.length).toBeGreaterThan(0);
      
      // All issues should have location information
      const issuesWithLocations = issues.filter(i => i.locations.length > 0);
      expect(issuesWithLocations.length).toBe(issues.length);
    });
  });
});