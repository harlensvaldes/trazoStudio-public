# Local-use security

This is a local application for trusted operators and trusted documents. Run on 127.0.0.1 only. There is no authentication or untrusted multi-tenant isolation. Do not expose port 8765, the Headless API, or a Docker host to a LAN or the public Internet. Treat imported files as untrusted until reviewed; keep your dependencies current and use a separate user account or container where appropriate. No external API key is required to run the core. Report vulnerabilities through GitHub's private security reporting if enabled; do not post secrets in issues.

The separately reviewed local MCP bridge uses a dedicated authenticated native loopback process and a user-selected workspace. This source edition does not contain its required secure Windows launcher/package; the bridge fails closed without it. This does not change the ordinary source server's lack of authentication. See [the MCP security and setup details](docs/MCP-LOCAL-AGENT.md).
