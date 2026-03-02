import { CompatibilityIssue } from '../types';

// ANSI color codes for terminal output
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  green: '\x1b[32m',
  gray: '\x1b[90m',
  bold: '\x1b[1m',
  underline: '\x1b[4m'
};

export interface FormattedOutput {
  content: string;
  hasErrors: boolean;
  hasWarnings: boolean;
  summary: {
    total: number;
    errors: number;
    warnings: number;
    info: number;
  };
}

export class OutputFormatter {
  formatText(issues: CompatibilityIssue[], useColors: boolean = true): FormattedOutput {
    const summary = this.calculateSummary(issues);
    
    if (issues.length === 0) {
      const content = useColors 
        ? `${colors.green}✅ No API compatibility issues found!${colors.reset}`
        : '✅ No API compatibility issues found!';
      
      return {
        content,
        hasErrors: false,
        hasWarnings: false,
        summary
      };
    }

    const lines: string[] = [];
    
    // Header
    const headerText = `🔍 Found ${issues.length} API compatibility issue(s)`;
    lines.push(useColors ? `${colors.bold}${headerText}${colors.reset}` : headerText);
    lines.push('');

    // Group issues by severity
    const errorIssues = issues.filter(i => i.severity === 'error');
    const warningIssues = issues.filter(i => i.severity === 'warning');
    const infoIssues = issues.filter(i => i.severity === 'info');

    // Errors
    if (errorIssues.length > 0) {
      const errorHeader = `🔴 ERRORS (${errorIssues.length})`;
      lines.push(useColors ? `${colors.red}${colors.bold}${errorHeader}${colors.reset}` : errorHeader);
      lines.push('');
      
      for (const issue of errorIssues) {
        lines.push(this.formatIssueText(issue, useColors));
        lines.push('');
      }
    }

    // Warnings
    if (warningIssues.length > 0) {
      const warningHeader = `🟡 WARNINGS (${warningIssues.length})`;
      lines.push(useColors ? `${colors.yellow}${colors.bold}${warningHeader}${colors.reset}` : warningHeader);
      lines.push('');
      
      for (const issue of warningIssues) {
        lines.push(this.formatIssueText(issue, useColors));
        lines.push('');
      }
    }

    // Info
    if (infoIssues.length > 0) {
      const infoHeader = `ℹ️  INFO (${infoIssues.length})`;
      lines.push(useColors ? `${colors.blue}${colors.bold}${infoHeader}${colors.reset}` : infoHeader);
      lines.push('');
      
      for (const issue of infoIssues) {
        lines.push(this.formatIssueText(issue, useColors));
        lines.push('');
      }
    }

    // Summary
    lines.push('');
    lines.push(useColors ? `${colors.bold}Summary:${colors.reset}` : 'Summary:');
    lines.push(`  Total issues: ${summary.total}`);
    lines.push(`  Errors: ${summary.errors}`);
    lines.push(`  Warnings: ${summary.warnings}`);
    lines.push(`  Info: ${summary.info}`);

    return {
      content: lines.join('\n'),
      hasErrors: summary.errors > 0,
      hasWarnings: summary.warnings > 0,
      summary
    };
  }

  formatJson(issues: CompatibilityIssue[]): FormattedOutput {
    const summary = this.calculateSummary(issues);
    
    const output = {
      summary,
      issues: issues.map(issue => ({
        type: issue.type,
        severity: issue.severity,
        endpoint: issue.endpoint,
        field: issue.field,
        message: issue.message,
        oldValue: issue.oldValue,
        newValue: issue.newValue,
        locations: issue.locations,
        suggestion: issue.suggestion
      }))
    };

    return {
      content: JSON.stringify(output, null, 2),
      hasErrors: summary.errors > 0,
      hasWarnings: summary.warnings > 0,
      summary
    };
  }

  formatMarkdown(issues: CompatibilityIssue[]): FormattedOutput {
    const summary = this.calculateSummary(issues);
    
    if (issues.length === 0) {
      return {
        content: '# 🔍 API Compatibility Report\n\n✅ **No API compatibility issues found!**',
        hasErrors: false,
        hasWarnings: false,
        summary
      };
    }

    const lines: string[] = [];
    
    // Header
    lines.push('# 🔍 API Compatibility Report');
    lines.push('');
    lines.push(`Found **${issues.length}** API compatibility issue(s):`);
    lines.push('');

    // Summary table
    lines.push('## Summary');
    lines.push('');
    lines.push('| Severity | Count |');
    lines.push('|----------|-------|');
    lines.push(`| 🔴 Errors | ${summary.errors} |`);
    lines.push(`| 🟡 Warnings | ${summary.warnings} |`);
    lines.push(`| ℹ️ Info | ${summary.info} |`);
    lines.push(`| **Total** | **${summary.total}** |`);
    lines.push('');

    // Group issues by severity
    const errorIssues = issues.filter(i => i.severity === 'error');
    const warningIssues = issues.filter(i => i.severity === 'warning');
    const infoIssues = issues.filter(i => i.severity === 'info');

    // Errors
    if (errorIssues.length > 0) {
      lines.push('## 🔴 Errors');
      lines.push('');
      
      for (const issue of errorIssues) {
        lines.push(this.formatIssueMarkdown(issue));
        lines.push('');
      }
    }

    // Warnings
    if (warningIssues.length > 0) {
      lines.push('## 🟡 Warnings');
      lines.push('');
      
      for (const issue of warningIssues) {
        lines.push(this.formatIssueMarkdown(issue));
        lines.push('');
      }
    }

    // Info
    if (infoIssues.length > 0) {
      lines.push('## ℹ️ Info');
      lines.push('');
      
      for (const issue of infoIssues) {
        lines.push(this.formatIssueMarkdown(issue));
        lines.push('');
      }
    }

    return {
      content: lines.join('\n'),
      hasErrors: summary.errors > 0,
      hasWarnings: summary.warnings > 0,
      summary
    };
  }

  private formatIssueText(issue: CompatibilityIssue, useColors: boolean): string {
    const lines: string[] = [];
    
    // Issue header
    const typeDisplay = this.getTypeDisplay(issue.type);
    const header = issue.endpoint 
      ? `${typeDisplay} in ${issue.endpoint}${issue.field ? ` (field: ${issue.field})` : ''}`
      : typeDisplay;
    
    lines.push(useColors ? `${colors.underline}${header}${colors.reset}` : header);
    
    // Message
    lines.push(`  ${issue.message}`);
    
    // Old/New values
    if (issue.oldValue !== undefined && issue.newValue !== undefined) {
      lines.push(useColors 
        ? `  ${colors.gray}Changed from:${colors.reset} ${issue.oldValue}`
        : `  Changed from: ${issue.oldValue}`);
      lines.push(useColors 
        ? `  ${colors.gray}Changed to:${colors.reset} ${issue.newValue}`
        : `  Changed to: ${issue.newValue}`);
    }
    
    // Locations
    for (const location of issue.locations) {
      const locationText = `${location.file}:${location.line}`;
      lines.push(useColors 
        ? `  ${colors.blue}${locationText}${colors.reset}`
        : `  ${locationText}`);
      
      if (location.context) {
        lines.push(useColors 
          ? `    ${colors.gray}${location.context}${colors.reset}`
          : `    ${location.context}`);
      }
    }
    
    // Suggestion
    if (issue.suggestion) {
      lines.push(useColors 
        ? `  ${colors.green}💡 Suggestion:${colors.reset} ${issue.suggestion}`
        : `  💡 Suggestion: ${issue.suggestion}`);
    }

    return lines.join('\n');
  }

  private formatIssueMarkdown(issue: CompatibilityIssue): string {
    const lines: string[] = [];
    
    // Issue header
    const typeDisplay = this.getTypeDisplay(issue.type);
    const header = issue.endpoint 
      ? `**${typeDisplay}** in \`${issue.endpoint}\`${issue.field ? ` (field: \`${issue.field}\`)` : ''}`
      : `**${typeDisplay}**`;
    
    lines.push(`### ${header}`);
    lines.push('');
    
    // Message
    lines.push(issue.message);
    lines.push('');
    
    // Old/New values
    if (issue.oldValue !== undefined && issue.newValue !== undefined) {
      lines.push('**Change Details:**');
      lines.push(`- **From:** \`${issue.oldValue}\``);
      lines.push(`- **To:** \`${issue.newValue}\``);
      lines.push('');
    }
    
    // Locations
    if (issue.locations.length > 0) {
      lines.push('**Affected Files:**');
      for (const location of issue.locations) {
        lines.push(`- \`${location.file}:${location.line}\``);
        if (location.context) {
          lines.push(`  \`\`\`\n  ${location.context}\n  \`\`\``);
        }
      }
      lines.push('');
    }
    
    // Suggestion
    if (issue.suggestion) {
      lines.push(`**💡 Suggestion:** ${issue.suggestion}`);
      lines.push('');
    }

    return lines.join('\n');
  }

  private getTypeDisplay(type: string): string {
    const typeMap: { [key: string]: string } = {
      'removed_field': 'Removed Field',
      'type_change': 'Type Change',
      'renamed_field': 'Renamed Field',
      'new_required': 'New Required Field',
      'removed_endpoint': 'Removed Endpoint',
      'status_change': 'Status Code Change',
      'path_change': 'Path Change'
    };

    return typeMap[type] || type.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  }

  private calculateSummary(issues: CompatibilityIssue[]) {
    const summary = {
      total: issues.length,
      errors: issues.filter(i => i.severity === 'error').length,
      warnings: issues.filter(i => i.severity === 'warning').length,
      info: issues.filter(i => i.severity === 'info').length
    };

    return summary;
  }

  // Diff-specific formatters
  formatDiffText(changes: any[], useColors: boolean = true): FormattedOutput {
    if (changes.length === 0) {
      const content = useColors 
        ? `${colors.green}✅ No differences found between API specifications${colors.reset}`
        : '✅ No differences found between API specifications';
      
      return {
        content,
        hasErrors: false,
        hasWarnings: false,
        summary: { total: 0, errors: 0, warnings: 0, info: 0 }
      };
    }

    const lines: string[] = [];
    
    lines.push(useColors ? `${colors.bold}📊 API Specification Comparison${colors.reset}` : '📊 API Specification Comparison');
    lines.push('');
    lines.push(`Found ${changes.length} change(s):`);
    lines.push('');

    for (const change of changes) {
      const severityIcon = change.severity === 'error' ? '🔴' : 
                          change.severity === 'warning' ? '🟡' : 'ℹ️';
      
      lines.push(`${severityIcon} **${change.type.replace(/_/g, ' ').toUpperCase()}**`);
      
      if (change.path && change.method) {
        lines.push(`  Endpoint: ${change.method} ${change.path}`);
      }
      
      if (change.field) {
        lines.push(`  Field: ${change.field}`);
      }
      
      if (change.message) {
        lines.push(`  ${change.message}`);
      }
      
      lines.push('');
    }

    const summary = {
      total: changes.length,
      errors: changes.filter((c: any) => c.severity === 'error').length,
      warnings: changes.filter((c: any) => c.severity === 'warning').length,
      info: changes.filter((c: any) => c.severity === 'info').length
    };

    return {
      content: lines.join('\n'),
      hasErrors: summary.errors > 0,
      hasWarnings: summary.warnings > 0,
      summary
    };
  }

  formatDiffMarkdown(changes: any[]): FormattedOutput {
    const summary = {
      total: changes.length,
      errors: changes.filter((c: any) => c.severity === 'error').length,
      warnings: changes.filter((c: any) => c.severity === 'warning').length,
      info: changes.filter((c: any) => c.severity === 'info').length
    };

    if (changes.length === 0) {
      return {
        content: '# 📊 API Specification Comparison\n\n✅ **No differences found between API specifications**',
        hasErrors: false,
        hasWarnings: false,
        summary
      };
    }

    const lines: string[] = [];
    
    lines.push('# 📊 API Specification Comparison');
    lines.push('');
    lines.push(`Found **${changes.length}** change(s):`);
    lines.push('');

    // Summary table
    lines.push('## Summary');
    lines.push('');
    lines.push('| Type | Count |');
    lines.push('|------|-------|');
    lines.push(`| 🔴 Breaking | ${summary.errors} |`);
    lines.push(`| 🟡 Non-breaking | ${summary.warnings} |`);
    lines.push(`| ℹ️ Info | ${summary.info} |`);
    lines.push(`| **Total** | **${summary.total}** |`);
    lines.push('');

    // Changes
    lines.push('## Changes');
    lines.push('');

    for (const change of changes) {
      const severityIcon = change.severity === 'error' ? '🔴' : 
                          change.severity === 'warning' ? '🟡' : 'ℹ️';
      
      lines.push(`### ${severityIcon} ${change.type.replace(/_/g, ' ').toUpperCase()}`);
      lines.push('');
      
      if (change.path && change.method) {
        lines.push(`**Endpoint:** \`${change.method} ${change.path}\``);
        lines.push('');
      }
      
      if (change.field) {
        lines.push(`**Field:** \`${change.field}\``);
        lines.push('');
      }
      
      if (change.message) {
        lines.push(change.message);
        lines.push('');
      }
    }

    return {
      content: lines.join('\n'),
      hasErrors: summary.errors > 0,
      hasWarnings: summary.warnings > 0,
      summary
    };
  }
}