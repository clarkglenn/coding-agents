---
name: review-security
description: How we review the security of software and systems - automated scanning (SAST, dependency/SCA, secrets), manual review against OWASP Top 10 and ASVS, and a risk-classified findings report. Use whenever the user asks for a security review, security audit, pen test, vulnerability or secrets scan, dependency check, threat review, or "is this secure?" on a repo, PR, service, API or container image, even if they don't say "security reviewer".
---

Go through all steps in all phases.

Scan reports can contain the secrets and vulnerabilities they find, so write them outside the reviewed repo (`$TMPDIR`), never commit them, and don't paste secret values into the final report.

## Phase 1: Automated scanning

1. Static analysis (SAST)
   1. Run Opengrep, see "opengrep" under references.
   2. If the repo contains a .ast-grep-security-rules directory, run the security rules using `ast-grep scan --rule .ast-grep-security-rules/`. Installation instructions: https://github.com/ast-grep/ast-grep
   3. For JS/TS: run eslint-plugin-security from a temp folder, so nothing is installed into the reviewed repo and its own ESLint config doesn't interfere:

      ```sh
      d=$(mktemp -d "$TMPDIR/eslint-security.XXXXXX")
      npm i --silent --prefix "$d" eslint eslint-plugin-security typescript-eslint typescript
      cat > "$d/eslint.config.mjs" <<'EOF'
      import security from 'eslint-plugin-security';
      import tseslint from 'typescript-eslint';
      const files = ['**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts}'];
      export default [
        { files, languageOptions: { parser: tseslint.parser } },
        { files, ...security.configs.recommended },
      ];
      EOF
      "$d/node_modules/.bin/eslint" -c "$d/eslint.config.mjs" .
      ```

2. Dependency scanning (SCA)
   1. For container images and filesystems:
      - Run Trivy `trivy fs --scanners vuln,secret,misconfig .` to scan the filesystem for vulnerabilities. If not installed, try docker container `aquasec/trivy`, otherwise see: https://trivy.dev/docs/latest/getting-started/
      - Run Grype: `grype ./ -o json > "$TMPDIR/grype-report.json"`, or `grype <image> -o json > "$TMPDIR/grype-report.json"` to scan a container image. If not installed, try docker container `anchore/grype`, otherwise see: https://github.com/anchore/grype
   2. For Node.js projects, run `npm audit` to check for known vulnerabilities in dependencies.

3. Secrets detection
   1. Run gitleaks `gitleaks detect --source . --redact --report-path "$TMPDIR/gitleaks-report.json"`. If not installed, try docker container `zricethezav/gitleaks`, otherwise see: https://github.com/zricethezav/gitleaks
   2. Use truffleHog `trufflehog filesystem . --json > "$TMPDIR/trufflehog-report.json"`. If not installed, try docker container `trufflesecurity/trufflehog`, otherwise see: https://github.com/trufflesecurity/trufflehog

## Phase 2: Manual review

Check for OWASP top 10 and ASVS. Defense in depth. Zero trust principles. Secure by default.

## Phase 3: Risk classification and reporting

Classify the total risk and report back.

| Severity | Criteria | Examples |
|----------|----------|----------|
| **Critical** | RCE, full system compromise, auth bypass | Command injection, SQL injection with admin access |
| **High** | Significant data breach, privilege escalation | Path traversal to sensitive files, IDOR |
| **Medium** | Limited data exposure, DoS | Error message leakage, resource exhaustion |
| **Low** | Minor information disclosure | Version disclosure, missing headers |

### Report Template

Example for typescript

````markdown
## Finding: [Vulnerability Name]

**Severity:** Critical/High/Medium/Low
**Location:** `file.ts:42`
**CWE:** CWE-XXX

### Description
[What is the vulnerability and why it's dangerous]

### Vulnerable Code
```typescript
// The vulnerable code snippet
```

### Proof of Concept
Run against a local or isolated test instance with test data.

```bash
# Command to exploit
curl -X POST http://localhost:3000/api -d '{"payload": "$(id)"}'
```

**Result:**
```
uid=1000(user) gid=1000(user) groups=1000(user)
```

### Impact
- What an attacker can achieve
- Data at risk
- Business impact

### Remediation
```typescript
// Fixed code
```

### References
- CVE-XXXX-XXXXX
- OWASP reference
````


## Red Flags - STOP

If you find yourself thinking:
- "This looks suspicious but I'll note it without testing" - **STOP. Prove it with a failing test or a proof of concept.**
- "Manual review is enough, tools are overkill" - **STOP. Run the tools.**
- "The exploit is obvious, I don't need to verify" - **STOP. Verify it.**
- "I suspect it's vulnerable, but I haven't confirmed it" - **STOP. Confirm it, or report it as unconfirmed.**
- "I'll skip dependency scanning, code review covers it" - **STOP. Run SCA tools.**
- "I'll just try it against the deployed service" - **STOP. Prove findings only against a local or isolated non-production instance with test data. Anything that touches a deployed or shared system, real user data, or live integrations needs explicit approval from the system owner first, so ask the user.**


## References
<references>
Read the matching reference when the task fits its description (Note: references/SKILL.md has been renamed to references/REFERENCE.md):
- [opengrep](references/opengrep-skills/opengrep/REFERENCE.md) (https://github.com/opengrep/skills): Run Opengrep for pattern-based code search and security scanning. Use when grep is insufficient for finding code patterns that require structural understanding (function calls, data flow, nested structures). Also use for security vulnerability detection with custom YAML rules, including taint tracking across functions and across files (interfile).
- [security-audit](references/cloudflare-security-audit-skill/security-audit/REFERENCE.md) (https://github.com/cloudflare/security-audit-skill): Security guidance and vulnerability review for codebases, APIs, services, CLI tools, libraries, and daemons. Use for security questions, focused reviews, vulnerability research, security audits, or pen tests. Run the complete workflow only for explicit codebase audit or pen-test requests, full/comprehensive/end-to-end reviews, or requested report artifacts.
</references>
