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

Manage Skills and MCP in product Settings. The Host serves `/dsh-plugin-capabilities/*` routes; the Client registers Skills and MCP tabs plus a separate Memory settings entry in `settings.section`. After an MCP patch is written, the Host uses `hmr.runExclusive()` and `hmr.reconcileProfile()` to recompose online. If HMR is unavailable or requires restart, the page reports that changes take effect after restart.

The product overlay in `ui-brand-zharness` inserts this package and disables `ui-plugin-manager`, including the sidebar Plugins entry and third-party plugin installation entry. Toast messages provide feedback without shifting layout.

With `product` enabled, the manager loads only enabled modules and reads [brand/capabilities](../../../brand/capabilities/README.md), mounts business skills from read-only directories, and registers MCP using the current login credential. Zhibian skill disable state is keyed by module and skill name; server disable state is keyed by server name and same-name manual configurations take precedence. Built-in MCP uses a shorter reconnect budget and eight-second startup timeout. The page explains failures and updates only the tested row. Built-in skills cannot open their source directory, but users can make a personal `-personal` copy and edit it; the copy rewrites its name and its own `$` invocation references. The skills list shows a separate status when related MCP is unavailable.

Settings labels package-supplied skills as built-in. [Enterprise presentations](skills/zj-ppt/SKILL.md) includes checks for page count, blank pages and placeholder text. [Data analysis](skills/zj-data-analysis/SKILL.md) includes read-only spreadsheet checks. Both allow user and model invocation by default. Scripts run through existing tools when needed: PPTX needs python-pptx, Excel needs openpyxl, and CSV only needs the Python standard library.

The Skills tab supports list and card views, source and invocation filters, detail views, and batch toggles. A workspace switch retains the previous list until loading succeeds, with separate filters and scroll positions. Details offer a manual invocation command and a default model-catalog preview. Usage guidance affects AI skill selection; availability depends on session configuration. Disabled state is recorded by local skill path in `$DSH_HOME/dsh-plugin-capabilities/disabled-skills.json` and affects workspaces sharing the registry. Batch operations validate all items before one write. Re-enabling restores file invocation permissions; older permissions are not automatically rewritten.

Skill sources are filtered before duplicate-name precedence and direct lookup. External sources are off by default and can be enabled by directory without importing another application’s tools or login. Source preferences and successful invocation counts/time are stored locally in `sources.json` and `usage.json` under the plugin state directory; the latter does not store skill body content. The source view preserves list search, scroll and focus, respects reduced motion, and supports folder or Markdown file selection; browser files and directories are uploaded through ZIP staging (up to 1,000 files and 32 MiB before upload). Detail view scrolls its body. Modules and their MCP dependencies control invocation independently of personal preferences: disabled or shadowed services lock associated skills, and enabling the dependency restores prior choices. See [module packaging](../../../brand/capabilities/README.md).

When the Zhibian source is selected, the skills page can filter by business module. Lists hide source prefixes already identified by the active filter. The MCP tab counts connected, reconnecting, and failed servers, showing connection tests or retry actions according to state.

Paste, manual configuration, and import modes share the MCP page. Format a single JSON configuration, check it, and save it. Closing or switching Settings can preserve an unsaved draft. The list displays the most recently read runtime status and refreshes during connection or retry. Connection testing opens an independent connection using the effective configuration and lists tools; a local command starts another process. Stopped, disabled, or shadowed configurations cannot be tested.

<a id="local-memory"></a>
### Local memory

After signing in, open Settings → Memory. Memory is enabled by default. Search, filter by category or project, add, edit, pin, or delete saved facts. Sources indicate manual edits or chat confirmation. Chat requests to save, correct or forget facts show an approval with the content and scope before writing. Each fact is limited to 300 UTF-16 code units. Do not enter credentials; detection rejects common credential formats but cannot identify every secret.

Data resides in `$DSH_HOME/users/<userId>/memory/memory.sqlite`. Schema version 2 preserves version 1 entries and adds summaries and custom instructions. Global facts are shared within the account; project facts match the active working directory only. Settings can manage all projects for the current account. Turning memory off disables recall, summarization and adding or editing facts, while viewing, deletion and clearing remain available. Clearing removes the current account's stored facts and summaries, not history, previously recorded model context, or custom instructions.

Memory summaries default to the global scope, or a selected project. The first enabled view, a stale cache, or manual refresh sends saved facts in the selected scope to the configured default model. Summaries are cached locally by category with expandable sources. Changes invalidate the relevant scope. If the model is unavailable and there is no cache, grouped original facts are shown. A correction sends the correction request and selected scope to the default model; only one fact is changed after preview and confirmation. `memory.summaryTimeoutMs` defaults to 60,000 ms.

When a root conversation receives user input, keyword and adjacent Chinese character retrieval may send relevant and pinned facts to the configured model. `memory.hits` defaults to 10, and `memory.budgetBytes` defaults to 3,000 UTF-8 bytes. Repeated recall is deduplicated until compaction resets the state. Models can query with `memory_search` and propose changes with `memory_save`, `memory_update` and `memory_forget`. Stale edits or clear requests are rejected; reload and review before retrying.

After building, `node --test apps/web/tests/product-memory.smoke.mjs` runs a temporary account and local mock model to verify cross-chat recall, summary caching and fallback, correction approval and custom instructions. Playwright Chromium can be selected with `DSH_MEMORY_CHROMIUM`.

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
