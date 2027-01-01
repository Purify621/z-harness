# Built-in Zhibian capabilities

English | [中文](README.zh.md)

The `enabled` field in `capabilities.json` determines whether a module participates in the build and startup. Each enabled module resides in its matching directory; the `id` in `manifest.json` matches the directory name. The manifest specifies a name, version, and at least one capability. It may supply `skills`, `mcp`, or both.

| Module | Server name | Skill count | Service path |
| --- | --- | ---: | --- |
| Cost center | cos-cost | 7 | 18008/mcp |
| Supply chain | cos-sc | 27 | 18009/mcp |
| Product | cos-product | 1 | 18010/mcp |
| Equipment management | cos-equ | 6 | 18011/mcp |
| Work orders | cos-order | 1 | 18024/mcp |
| Production planning | cos-plan | 1 | 18012/mcp |

## Add or update

1. Copy the business project's `skills` directory into the corresponding module, keeping each skill's `SKILL.md`, `agents/openai.yaml`, and references. The YAML provides the Chinese `display_name` and `kind` (`query`, `analysis`, or `write`). Set `whenToUse` in `SKILL.md`. Directory and skill names match, and names are unique across enabled modules. This version accepts regular Markdown and YAML files only. Do not copy project roots, deployment files, tokens, customer data, or database configuration.
2. Use the [cost center manifest](cos-cost/manifest.json) as a reference. The skill directory is `./skills` with automatic discovery enabled. Servers use Streamable HTTP, and `endpoint` refers to a key in `mcpEndpoints` in [services.json](../services.json) or the supplemental credential-free [mcp-endpoints.json](../mcp-endpoints.json). Supplemental keys must not duplicate base keys. Server names must be unique. `toolLoading` can be `on-demand` or `eager`.
3. Register the module in the master manifest. Update the module version. Run `pnpm --dir packages/client/ui-capabilities bundle` to validate manifests and `pnpm --dir packages/client/ui-capabilities test:host` to check distribution contents, then package through the root `zharness.ps1 pack`. The installer uses repository resource snapshots, not external development projects.

## Package by module

Set switches only in the `packages` array of `brand/capabilities/capabilities.json` using JSON booleans. Enabled manifests reject unknown fields including `enabled`; unregistered directories are excluded. Run `.\zharness.ps1 pack --print` to preview module selection and skill/MCP counts. The installed distribution flattens the selected endpoint mappings into its service configuration and contains only enabled module manifests, resources, and referenced endpoints; if all modules are disabled, the distributed package list and MCP endpoints are empty. Personal skills and manual configuration remain available. The packaging pipeline checks every staged file and the final `win-unpacked/resources/brand` against the captured immutable snapshot, and rejects stale or altered output. Use a clean packaging output directory to retry.

## Runtime and upgrades

Desktop reads `brand/capabilities` from installed resources, and development reads the repository brand directory. The Zhibian source in Settings supports viewing, disabling, and copying personal skills but not editing modules directly or opening built-in skill folders. A personal copy has a new name ending in `-personal` to avoid shadowing by its built-in counterpart, and rewrites its own `$` invocation references. Disabled preferences are stored in local configuration by module and skill name, or by server name. An existing same-name manual MCP configuration takes precedence, including a disabled one. After removing it, the built-in server returns on configuration reload or restart. Built-in MCP startup times out after eight seconds, reconnects at most three times, then retries every thirty seconds; the page supports immediate reconnection.

MCP uses the login credential reference `${credential:COS_TOKEN}`; it waits for login if the credential is absent. Deployment administrators should restrict service-address configuration. The current configuration uses intranet HTTP, so tokens and business content are not encrypted by TLS. Use a trusted HTTPS endpoint before production deployment. Skill instructions do not grant business authorization; writes must obey server authorization, preflight, and confirmation requirements.

### Module and skill dependency policy

Modules with MCP declare `metadata.zharnessModule` in skill frontmatter. Personal copies retain ownership metadata; copies of excluded modules are not eligible for listing or invocation. The legacy index matches old name and file SHA-256 fingerprints using LF normalization; known obsolete unmarked copies are hidden, but independent same-name personal skills remain available. When a dependency is disabled or shadowed, associated skills become read-only and cannot be re-enabled individually or in bulk. Releasing the dependency restores existing personal preferences. Connection retries and login-wait states only change status notices; this association does not replace server-side authorization.
