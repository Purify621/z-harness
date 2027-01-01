---
description: "Manage skills and MCP servers in 智界 product Settings."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-capabilities

English | [中文](README.zh.md)

## Summary

Browse, import, edit, and disable skills in 智界 Settings, and manage MCP servers and connection status. Product capabilities load from read-only resources; copy a skill before editing it personally. The Host recomposes configuration changes, and the page reports when restart is needed.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Manage Skills and MCP in product Settings. The Host serves `/dsh-plugin-capabilities/*` routes; the Client registers two tabs in `settings.section`. After an MCP patch is written, the Host uses `hmr.runExclusive()` and `hmr.reconcileProfile()` to recompose online. If HMR is unavailable or requires restart, the page reports that changes take effect after restart.

The product overlay in `ui-brand-zharness` inserts this package and disables `ui-plugin-manager`, including the sidebar Plugins entry and third-party plugin installation entry. Toast messages provide feedback without shifting layout.

With `product` enabled, the manager loads only enabled modules and reads [brand/capabilities](../../../brand/capabilities/README.md), mounts business skills from read-only directories, and registers MCP using the current login credential. Zhibian skill disable state is keyed by module and skill name; server disable state is keyed by server name and same-name manual configurations take precedence. Built-in MCP uses a shorter reconnect budget and eight-second startup timeout. The page explains failures and updates only the tested row. Built-in skills cannot open their source directory, but users can make a personal `-personal` copy and edit it; the copy rewrites its name and its own `$` invocation references. The skills list shows a separate status when related MCP is unavailable.

Settings labels package-supplied skills as built-in. [Enterprise presentations](skills/zj-ppt/SKILL.md) includes checks for page count, blank pages and placeholder text. [Data analysis](skills/zj-data-analysis/SKILL.md) includes read-only spreadsheet checks. Both allow user and model invocation by default. Scripts run through existing tools when needed: PPTX needs python-pptx, Excel needs openpyxl, and CSV only needs the Python standard library.

The Skills tab supports list and card views, source and invocation filters, detail views, and batch toggles. A workspace switch retains the previous list until loading succeeds, with separate filters and scroll positions. Details offer a manual invocation command and a default model-catalog preview. Usage guidance affects AI skill selection; availability depends on session configuration. Disabled state is recorded by local skill path in `$DSH_HOME/dsh-plugin-capabilities/disabled-skills.json` and affects workspaces sharing the registry. Batch operations validate all items before one write. Re-enabling restores file invocation permissions; older permissions are not automatically rewritten.

Skill sources are filtered before duplicate-name precedence and direct lookup. External sources are off by default and can be enabled by directory without importing another application’s tools or login. Source preferences and successful invocation counts/time are stored locally in `sources.json` and `usage.json` under the plugin state directory; the latter does not store skill body content. The source view preserves list search, scroll and focus, respects reduced motion, and supports folder or Markdown file selection; browser files and directories are uploaded through ZIP staging (up to 1,000 files and 32 MiB before upload). Detail view scrolls its body. Modules and their MCP dependencies control invocation independently of personal preferences: disabled or shadowed services lock associated skills, and enabling the dependency restores prior choices. See [module packaging](../../../brand/capabilities/README.md).

When the Zhibian source is selected, the skills page can filter by business module. Lists hide source prefixes already identified by the active filter. The MCP tab counts connected, reconnecting, and failed servers, showing connection tests or retry actions according to state.

Paste, manual configuration, and import modes share the MCP page. Format a single JSON configuration, check it, and save it. Closing or switching Settings can preserve an unsaved draft. The list displays the most recently read runtime status and refreshes during connection or retry. Connection testing opens an independent connection using the effective configuration and lists tools; a local command starts another process. Stopped, disabled, or shadowed configurations cannot be tested.

After a source change, run:

```sh
pnpm --filter @deepseek-ai/dsh-client-ui-capabilities run bundle
```

<a id="model-experience"></a>
## Model Experience

### Skill and tool catalogs

#### What the model sees

`ctx.skills` exposes enabled skills; usage guidance affects model selection. Enabled MCP services expose their tools. Settings itself does not submit a chat message.

#### Token effect

Skill instructions and tool descriptions included in later model requests contribute input tokens; browsing Settings does not send a model request.

#### KV Cache effect

Changing available skills or tools may change the catalog content of later requests; it does not rewrite prior conversation records.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Built-in product skills cannot be edited directly; connection testing may start another local process, and live service authorization depends on deployment configuration.

<a id="dev-note"></a>
### Dev Note

None.
