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

On Windows (PowerShell), create the env file with:

```powershell
Copy-Item .env.example .env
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
the repo. Set it up for Claude Code with:

```sh
npx @21st-dev/cli@latest init --client claude
```

Get a new API key at 21st.dev/mcp; old Magic keys no longer work. Never commit the key.
