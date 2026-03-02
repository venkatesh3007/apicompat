# ApiCompat - API Contract Verification CLI

**Catch breaking API changes before your users do.**

ApiCompat is a CLI tool that verifies API contracts between your server implementation, OpenAPI specifications, and client code. It detects breaking changes, schema mismatches, and contract violations before they reach production, ensuring your APIs remain compatible across all layers of your application.

## 🚀 Quick Start

```bash
# Install globally
npm install -g apicompat

# Initialize configuration
apicompat init

# Check your API contracts
apicompat check

# Compare API versions
apicompat diff v1.0.0 v1.1.0

# Create a baseline snapshot
apicompat snapshot create
```

**First run example:**
```bash
$ apicompat check
🔍 Found OpenAPI spec: api/openapi.yaml
🚀 Found Express server: src/server.js  
💻 Found client code: src/api/userService.ts

❌ BREAKING: Server route missing
   Expected: POST /users/{id}/avatar
   Found in: OpenAPI spec, client code
   Missing in: Express server

✅ 8 endpoints verified successfully
💥 Contract check failed with 1 breaking change
```

## 📋 Commands

### `apicompat check`
Verify compatibility between server, spec, and client code.

```bash
# Check all contracts
apicompat check

# Check specific components
apicompat check --server-only
apicompat check --client-only  
apicompat check --spec-only

# Output formats
apicompat check --format json
apicompat check --format markdown
apicompat check --format junit

# Exit with error code on failures (for CI)
apicompat check --exit-code

# Show suggested fixes
apicompat check --fix
```

### `apicompat diff`
Compare two API specification versions.

```bash
# Compare spec versions
apicompat diff v1.0.0 v1.1.0

# Compare against remote
apicompat diff current origin/main

# Show only breaking changes
apicompat diff --breaking-only

# Compare specific endpoints
apicompat diff --endpoints /users,/orders

# Output detailed change report
apicompat diff --verbose
```

### `apicompat snapshot`
Manage API contract baselines.

```bash
# Create snapshot
apicompat snapshot create
apicompat snapshot create --name "v1.0.0-release"

# Compare against snapshot
apicompat snapshot check
apicompat snapshot check --name "v1.0.0-release"

# List snapshots
apicompat snapshot list

# Update current snapshot
apicompat snapshot update

# Delete snapshot
apicompat snapshot delete --name "old-snapshot"
```

### `apicompat init`
Initialize ApiCompat configuration.

```bash
# Create default config
apicompat init

# Interactive setup
apicompat init --interactive

# Create with specific options
apicompat init --spec api/openapi.yaml --server src/routes
```

## ⚙️ Configuration

ApiCompat uses `.apicompatrc.json` for configuration:

```json
{
  "spec": {
    "path": "api/openapi.yaml",
    "format": "openapi3",
    "validate": true
  },
  "server": {
    "framework": "express",
    "routes": [
      "src/routes/**/*.js",
      "src/api/**/*.ts"
    ],
    "exclude": [
      "src/routes/internal/**",
      "**/*.test.js"
    ]
  },
  "client": {
    "patterns": [
      "src/api/**/*.ts",
      "src/services/**/*.js"
    ],
    "httpClients": ["fetch", "axios"],
    "typeDefinitions": "src/types/api.ts"
  },
  "rules": {
    "breaking": {
      "removedEndpoints": "error",
      "changedSchemas": "error", 
      "removedFields": "error",
      "changedFieldTypes": "error"
    },
    "warnings": {
      "deprecatedFields": "warn",
      "unusedSchemas": "warn",
      "missingExamples": "info"
    }
  },
  "output": {
    "format": "text",
    "verbose": false,
    "showSuggestions": true
  },
  "snapshots": {
    "directory": ".apicompat/snapshots",
    "autoCreate": false,
    "retention": 10
  }
}
```

### Configuration Options

#### Spec Configuration
- `path`: Path to OpenAPI/Swagger specification file
- `format`: Specification format (`openapi3`, `swagger2`, `jsonSchema`)
- `validate`: Validate spec syntax before processing
- `refs`: Resolve external references (`true`/`false`)

#### Server Configuration  
- `framework`: Server framework (`express`, `fastify`, `nextjs`, `koa`, `nestjs`)
- `routes`: Glob patterns for route files
- `exclude`: Patterns to exclude from analysis
- `baseUrl`: Base URL for server endpoints
- `middleware`: Middleware patterns to recognize

#### Client Configuration
- `patterns`: Glob patterns for client code files
- `httpClients`: HTTP client libraries to detect (`fetch`, `axios`, `superagent`)
- `typeDefinitions`: Path to TypeScript API type definitions
- `frameworks`: Client frameworks (`react`, `vue`, `angular`)

#### Rules Configuration
Configure severity levels for different types of changes:
- `error`: Fails the check and exits with error code
- `warn`: Shows warning but continues
- `info`: Shows informational message only
- `ignore`: Ignores the issue completely

## 🔧 CI/CD Integration

### GitHub Actions

```yaml
name: API Contract Check
on: 
  pull_request:
    branches: [main, develop]

jobs:
  apicompat:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          # Fetch history for diff comparison
          fetch-depth: 0
          
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '18'
          cache: 'npm'
          
      - name: Install dependencies
        run: npm ci
        
      # Check API contracts
      - name: Check API compatibility
        run: npx apicompat check --format json --exit-code
        
      # Compare against main branch
      - name: Check for breaking changes
        run: npx apicompat diff origin/main HEAD --breaking-only --exit-code
        
      # Create snapshot for main branch merges
      - name: Update snapshot
        if: github.ref == 'refs/heads/main'
        run: npx apicompat snapshot update --auto-commit
```

### GitLab CI

```yaml
api_compatibility:
  stage: test
  image: node:18
  script:
    - npm install -g apicompat
    - apicompat check --format junit --exit-code
  artifacts:
    reports:
      junit: apicompat-results.xml
  only:
    - merge_requests
    - main
```

### Jenkins Pipeline

```groovy
pipeline {
    agent any
    stages {
        stage('API Compatibility') {
            steps {
                sh 'npx apicompat check --format json --exit-code'
                
                script {
                    if (env.CHANGE_ID) {
                        sh 'npx apicompat diff origin/main HEAD --format json > diff-results.json'
                        archiveArtifacts artifacts: 'diff-results.json'
                    }
                }
            }
        }
    }
}
```

## 🤖 MCP Integration

ApiCompat provides an MCP (Model Context Protocol) server that enables AI coding agents to check API contracts automatically.

### Setup

Add to your MCP client configuration:

```json
{
  "mcpServers": {
    "apicompat": {
      "command": "npx",
      "args": ["apicompat", "mcp"]
    }
  }
}
```

### Available Tools

#### `apicompat_check`
Check API contract compatibility.

```json
{
  "name": "apicompat_check",
  "parameters": {
    "path": ".",
    "format": "json",
    "components": ["server", "client", "spec"]
  }
}
```

#### `apicompat_diff`
Compare API specifications.

```json
{
  "name": "apicompat_diff", 
  "parameters": {
    "from": "v1.0.0",
    "to": "v1.1.0",
    "breakingOnly": true
  }
}
```

#### `apicompat_snapshot`
Manage API snapshots.

```json
{
  "name": "apicompat_snapshot",
  "parameters": {
    "action": "create",
    "name": "baseline-v1"
  }
}
```

### AI Agent Benefits

- **Automatic checking**: AI agents can run compatibility checks before code commits
- **Breaking change detection**: Agents identify breaking changes during code review
- **Fix suggestions**: AI can suggest specific fixes for contract violations
- **Documentation updates**: Agents can update API docs when contracts change

## 🚀 Supported Frameworks

### Server Frameworks

| Framework | Detection | Route Analysis | Schema Validation |
|-----------|-----------|----------------|------------------|
| Express.js | ✅ | ✅ | ✅ |
| Next.js API | ✅ | ✅ | ✅ |
| Fastify | ✅ | ✅ | ✅ |
| Koa | ✅ | ✅ | ⚠️ Basic |
| NestJS | ✅ | ✅ | ✅ |
| Hapi | ⚠️ Basic | ⚠️ Basic | ⚠️ Basic |

### Client Libraries

| Library | Detection | Request Analysis | Type Checking |
|---------|-----------|------------------|---------------|
| fetch() | ✅ | ✅ | ✅ |
| axios | ✅ | ✅ | ✅ |
| superagent | ✅ | ✅ | ⚠️ Basic |
| node-fetch | ✅ | ✅ | ⚠️ Basic |
| got | ⚠️ Basic | ⚠️ Basic | ❌ |
| request | ⚠️ Basic | ⚠️ Basic | ❌ |

### Client Frameworks

| Framework | Integration | Component Analysis | Hook Detection |
|-----------|-------------|-------------------|----------------|
| React | ✅ | ✅ | ✅ (useEffect, custom hooks) |
| React Query | ✅ | ✅ | ✅ (useQuery, useMutation) |
| SWR | ✅ | ✅ | ✅ (useSWR) |
| Vue.js | ⚠️ Basic | ⚠️ Basic | ❌ |
| Angular | ⚠️ Basic | ⚠️ Basic | ❌ |

### API Specifications

| Format | Support | Features |
|--------|---------|----------|
| OpenAPI 3.x | ✅ Full | All features, components, refs |
| Swagger 2.0 | ✅ Full | Full compatibility |
| JSON Schema | ✅ Partial | Schema validation only |
| GraphQL | 🚧 Planned | Future release |
| gRPC | 🚧 Planned | Future release |

## 🔍 Detection Capabilities

### Server Route Detection

```javascript
// Express.js
app.get('/users/:id', (req, res) => { ... });
app.post('/users', userController.create);

// Next.js API Routes  
// pages/api/users/[id].js
export default function handler(req, res) { ... }

// app/api/users/[id]/route.ts
export async function GET(req) { ... }
```

### Client API Usage

```typescript
// fetch() calls
const response = await fetch('/api/users/123');
const user = await response.json();

// axios usage
const { data } = await axios.get<User>('/api/users/123');

// React Query
const { data } = useQuery(['user', id], () => 
  fetch(`/api/users/${id}`).then(r => r.json())
);
```

### Type Definition Analysis

```typescript
// API type definitions
interface User {
  id: string;
  name: string; 
  email: string;
  createdAt: Date;
}

interface CreateUserRequest {
  name: string;
  email: string;
}

// Service layer
class UserService {
  async getUser(id: string): Promise<User> {
    return fetch(`/api/users/${id}`).then(r => r.json());
  }
}
```

## 🐛 Troubleshooting

### Common Issues

**"No OpenAPI spec found"**
- Ensure spec file exists at configured path
- Check file permissions
- Verify spec format (YAML/JSON)

**"Server routes not detected"**  
- Verify framework detection in config
- Check route file patterns in `server.routes`
- Ensure files are not excluded by patterns

**"Client code analysis failed"**
- Update client patterns in configuration
- Check for TypeScript compilation errors
- Verify HTTP client library detection

**"Breaking changes not detected"**
- Ensure proper semantic versioning
- Check rule configuration severity levels  
- Verify diff comparison targets

### Debug Mode

Run with debug logging:

```bash
DEBUG=apicompat* apicompat check
```

Enable verbose output:

```bash
apicompat check --verbose --debug
```

Generate detailed report:

```bash
apicompat check --format json --output report.json
```

## 🤝 Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md).

### Development Setup

```bash
# Clone repository
git clone https://github.com/apicompat/apicompat.git
cd apicompat

# Install dependencies
npm install

# Run tests
npm test

# Build project
npm run build

# Test CLI locally
npm link
apicompat --version
```

### Testing

```bash
# Run all tests
npm test

# Watch mode
npm run test:watch

# Integration tests
npm run test:integration

# Test with fixtures
npm run test:fixtures
```

## 📄 License

ApiCompat is released under the MIT License. See [LICENSE](LICENSE) for details.

## 🚀 Roadmap

- **v1.1**: GraphQL schema support
- **v1.2**: gRPC service definitions  
- **v1.3**: WebSocket API contracts
- **v1.4**: Postman collection integration
- **v1.5**: Visual diff reports
- **v2.0**: Real-time monitoring integration

---

**Ready to prevent breaking changes?** [Get started with ApiCompat →](docs/getting-started.md)