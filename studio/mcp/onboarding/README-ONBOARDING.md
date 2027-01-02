# Connection-helper source

`Setup.cs` and `app.manifest` are the source of the optional Windows desktop connection assistant. No executable or compatible secure TrazoStudio package is distributed by this public source edition. The helper is deliberately separate from the native application and expects a reviewed matching local package and the companion bridge files (`server.py`, `native.py`, `workspace.py`, `routes.json`). Do not use the ordinary development server to replace the secure launcher.

The helper guides the owner through selecting a local dedicated workspace, host format (TOML or JSON), consent, configuration review and check. It generates configuration text, never edits the host settings, and does not request an API key or password. Adding it to a host does not certify that host or remove its own permissions. The connection is local stdio, not a network MCP listener. See [local MCP adapter guide](../../../docs/MCP-LOCAL-AGENT.md).
