# Fob MCP Setup

Fob exposes project memory and context tools through a local MCP stdio server.

## Claude Code

From the project you want Fob to use:

```sh
claude mcp add fob --scope local -- fob mcp
```

For an explicit project path:

```sh
claude mcp add fob --scope local -- fob mcp --project /path/to/your-project
```

## JSON Client Example

```json
{
  "mcpServers": {
    "fob": {
      "command": "fob",
      "args": ["mcp", "--project", "/path/to/your-project"]
    }
  }
}
```

## Verify

```sh
cd /path/to/your-project
fob mcp-test
```

The test prints the local project status and confirms the MCP tools can read saved context.
