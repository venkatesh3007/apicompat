// Jest setup file
// Add any global test setup here

// Extend expect matchers if needed
expect.extend({
  toHaveCompatibilityIssue(issues, type) {
    const hasIssue = issues.some((issue: any) => issue.type === type);
    return {
      message: () => `expected to have compatibility issue of type "${type}"`,
      pass: hasIssue
    };
  }
});

// Mock console methods in tests to avoid noise
global.console = {
  ...console,
  log: jest.fn(),
  warn: jest.fn(),
  error: jest.fn()
};