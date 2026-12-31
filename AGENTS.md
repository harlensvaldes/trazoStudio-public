# TrazoStudio operator guidance

## Mandatory bootstrap — before any productive Headless run

- First read [studio/headless/ENGINE-CONTRACT.md](studio/headless/ENGINE-CONTRACT.md). Use the actual authorized local service; obtain its current manifest and fresh challenge at GET /api/headless/discovery/contract.
- Read relevant installed references from the live manifest via their advertised links and verify the returned text against each advertised SHA-256. Do not claim unavailable references were loaded. Request a fresh challenge if reading takes longer than its lifetime.
- Acknowledge the exact returned challenge and contract_digest using POST /api/headless/discovery/contract/ack. Present the returned receipt as X-Trazo-Contract on every operation marked required. Check X-Trazo-Contract-Mode: required and X-Trazo-Contract-Digest against the acknowledged manifest on successful protected responses. Renew on expiry, invalidation, or service restart. Do not use legacy mode to bypass the mandatory production handshake.
- Read the live Discovery API and exact operation metadata/schemas. The handshake proves acknowledgment, not artistic comprehension or validation. Studio handles its own handshake; do not assume any AI provider automatically reads this file. Keep service local and do not expose credentials or public ports.
- For AI production, apply the relevant skills and native evidence checks described below. Independently resolve reversible decisions, retain editable work, record decisions and verified evidence, and submit results for human acceptance. Never claim an unavailable capability or unperformed verification.

This public snapshot uses the same editable document and evaluation logic for Studio and Headless. Use the existing structured operations; do not invent operations, reconstruct missing strokes or bypass guarded mutations.

- Read docs/aceptacion-producciones.md, docs/politica-modalidades-tinta.md and docs/produccion-autonoma.md for the production workflow.
- Load only relevant skills from .agents/skills. Verify the official ink mask before extraction. Use actual stroke IDs and reversible operations. Simulate geometry alternatives after organization; apply only the accepted state. Preserve the editable project and inspect real outputs.
- For Advanced Doodles, use the owner-approved robust line hierarchy decision in docs/closures/ADVANCED-DOODLE-STROKE-HIERARCHY-001/DECISION.md, and preserve expressive local exceptions when the actual mask and extraction support them.
- Use studio/headless/OPERATOR.md and the live Discovery API to learn the current HTTP operations. Keep services local and handle only trusted inputs; do not expose credentials or public ports.
- Historical reports, videos and private examples referenced by some source contracts are intentionally not bundled. Do not treat inaccessible evidence as a pass. The original source policies and pins are maintained for operational compatibility; public edition differences are documented in PUBLIC-EDITION.md.

For audiovisual briefs, use `.agents/skills/produccion-audiovisual/SKILL.md` and `.agents/skills/validacion-entregables/SKILL.md`. When appropriate, use the installed optional `agents/director-audiovisual/CORE.md` profile. The public contract includes these references; do not infer automatic client loading or artistic correctness.
