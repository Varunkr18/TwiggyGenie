# Twiggy Genie

Order food from Twiggy by chatting with any AI assistant, through an MCP server and Twiggy's own assistant, Genie.

## Try it live

| | URL |
|---|---|
| **Genie (web chat)** | **https://twiggy-genie-chat.vercel.app** |
| **API + MCP server** | **https://twiggy-api.vercel.app** (MCP at `/mcp`) |

- **Try the demo**: open the web link and press **Try the demo**. You get a fresh guest (vegetarian, peanut
  allergy, Bengaluru, ₹500 budget) with three past orders, so the "Your usual" chip shows at once. Order by chatting,
  say yes to the preview, then watch the live tracker.
- **Test logins** (Log in on the web link). The profiles are read-only.

  | Email | Name | Profile |
  |---|---|---|
  | `demo-veg@twiggy.app` | Asha | vegetarian, peanut allergy, Bengaluru, ₹500 |
  | `demo-jain@twiggy.app` | Rohan | jain, gluten allergy, Mumbai, ₹400 |
  | `demo-nonveg@twiggy.app` | Imran | non-vegetarian, shellfish allergy, Hyderabad, ₹800 |

  Password for all three: `<DEMO_PASSWORD: to be filled in by the developer>`
- **Connect an MCP client** (Claude Desktop, Cursor, MCP Inspector):
  1. Get a token: `POST https://twiggy-api.vercel.app/api/eval/token` with
     `{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}` → `{"token":"..."}`.
  2. Connect to `https://twiggy-api.vercel.app/mcp` (Streamable HTTP) with the header
     `Authorization: Bearer <token>`.
  3. Step-by-step configs: [Connect an MCP client](#connect-an-mcp-client).

## Live API

**https://twiggy-api.vercel.app** (Vercel, region sin1). `GET /` lists the endpoints and `GET /health` returns `{"status":"ok"}`.

### Get a token

`POST /api/eval/token` creates a fresh test user with the profile you send and returns `{"token": "..."}`.

```sh
curl -X POST https://twiggy-api.vercel.app/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

PowerShell:

```powershell
$body = @{ diet = "veg"; allergens = @("peanut"); city = "Bengaluru"; budget = 500 } | ConvertTo-Json
(Invoke-RestMethod -Method Post -Uri "https://twiggy-api.vercel.app/api/eval/token" -ContentType "application/json" -Body $body).token
```

`diet` is one of `veg`, `jain`, `eggetarian` or `nonveg`. `city` is one of Bengaluru, Mumbai, Delhi, Chennai, Hyderabad or Pune.

### Connect an MCP client

- URL: `https://twiggy-api.vercel.app/mcp`
- Transport: Streamable HTTP (stateless, POST only)
- Header: `Authorization: Bearer <token>`

List the 8 tools with MCP Inspector:

```sh
npx @modelcontextprotocol/inspector --cli https://twiggy-api.vercel.app/mcp \
  --transport http --header "Authorization: Bearer <token>" --method tools/list
```

Run `npx @modelcontextprotocol/inspector` without `--cli` to open the web UI. Choose "Streamable HTTP", enter the URL,
and add the `Authorization` header.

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

### Food photos

The web app's dish, cuisine and hero photos are in `apps/web/public/food/` and `apps/web/public/home/` as WebP.
The project owner supplied them; they appear to be AI-generated, and their source and licence are still to be
confirmed (see `apps/web/public/food/CREDITS.md`). The raw files go in `data/images/` (gitignored); rebuild the
WebP files with `node scripts/optimize-images.mjs`.

Coverage: all 46 dataset dishes have a photo (Mysore Masala Dosa reuses the Masala Dosa photo), plus one photo
per cuisine (8). A dish name with a size word ("Gulab Jamun (Large)") uses the base dish's photo. A dish without
a photo falls back to its cuisine's photo, then to a placeholder.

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

## Connect an MCP client

The live MCP server is **https://twiggy-api.vercel.app/mcp** (Streamable HTTP, stateless). Every request needs
`Authorization: Bearer <token>`.

Checked against the live URL: MCP Inspector, both the web UI and the CLI (`tools/list` shows the 8 tools).
The Claude Desktop and Cursor configs below are the standard setups for a remote MCP server with a bearer token.

To use a local API instead, run `pnpm --filter @twiggy/api dev` and replace the URL with `http://localhost:4000`.

### 1. Get a token

The token creates a fresh test user with this profile; the city-centre address is used.

PowerShell:

```powershell
$API = "https://twiggy-api.vercel.app"
$TOKEN = (Invoke-RestMethod -Method Post -Uri "$API/api/eval/token" -ContentType "application/json" `
  -Body '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}').token
$env:AUTH_HEADER = "Bearer $TOKEN"
```

bash:

```sh
API=https://twiggy-api.vercel.app
TOKEN=$(curl -s -X POST "$API/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | sed -E 's/.*"token":"([^"]+)".*/\1/')
export AUTH_HEADER="Bearer $TOKEN"
```

### 2. MCP Inspector

Command line (lists the 8 tools):

```sh
npx @modelcontextprotocol/inspector@latest --cli --transport http --server-url "$API/mcp" \
  --header "Authorization: $AUTH_HEADER" --method tools/list
```

In PowerShell, put the command on one line and use `"Authorization: $env:AUTH_HEADER"`.

Web UI: run `npx @modelcontextprotocol/inspector@latest`, choose transport **Streamable HTTP**, URL
`https://twiggy-api.vercel.app/mcp`, and add the header `Authorization` = `Bearer <token>`. Then Connect → Tools.

### 3. Claude Desktop (through mcp-remote)

Add to `claude_desktop_config.json` (Settings → Developer → Edit Config), then restart Claude Desktop:

```json
{
  "mcpServers": {
    "twiggy": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "https://twiggy-api.vercel.app/mcp",
        "--header",
        "Authorization:${AUTH_HEADER}"
      ],
      "env": { "AUTH_HEADER": "Bearer <token>" }
    }
  }
}
```

There is no space after `Authorization:` on purpose: some clients split arguments on spaces. The space is
inside `AUTH_HEADER` instead.

### 4. Cursor

`.cursor/mcp.json` (or Settings → MCP → Add):

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "https://twiggy-api.vercel.app/mcp",
      "headers": { "Authorization": "Bearer <token>" }
    }
  }
}
```

Tokens expire after 7 days. Each eval token is a new user with an empty cart.
