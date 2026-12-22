# Twiggy Genie

Order food from Twiggy by chatting with any AI assistant, through an MCP server and Twiggy's own assistant, Genie.

Work in progress.

## Dev setup

Requirements: Node 22.13+ and pnpm 12 (the version is pinned in `package.json` → `packageManager`).

```sh
pnpm install
cp .env.example .env    # then fill in the values
pnpm check              # typecheck + lint + test
```

### Agent skills

`project-memory` is committed in `.claude/skills/` and `.agents/skills/`. The third-party skills are
gitignored and pinned in `skills-lock.json`. Reinstall them from the repo root:

```sh
npx -y skills add https://github.com/nutlope/hallmark --skill hallmark --agent claude-code
npx -y skills add ksprashu/agent-skill-forge --skill unslop --agent claude-code
```

The installer writes to `.claude/skills/`. Copy each folder to `.agents/skills/` as well, for Antigravity.

### MCP servers for coding agents

`.mcp.json` configures Astryx, context7 and Playwright. 21st.dev needs a personal API key, so it is not in
the repo. Add it to your user-level config instead, for example with Claude Code:

```sh
claude mcp add --scope user magic --env API_KEY=<YOUR_KEY> -- npx -y @21st-dev/magic@latest
```

On Windows, use `-- cmd /c npx -y @21st-dev/magic@latest`. Check the 21st.dev docs for the current
package name before running this. Never commit the key.
