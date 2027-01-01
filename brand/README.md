# 智界4.0 product brand layer

English | [中文](README.zh.md)

This directory owns the 智界 4.0 product identity, service environment, and [built-in business capabilities](capabilities/README.md). The module manifests and skills ship with the product; the app and plugins own loading, connection, authentication, and tool permissions.

`skill-sources.json` controls defaults: built-in, personal, and workspace sources are enabled, while external applications and user-level `.agents/skills` are disabled. The Skill sources settings allow all or selected external skills; preferences stay local. Setting `external.allowUserOverride` to false enforces `external.defaultEnabled`. Business modules remain governed by `capabilities/capabilities.json`.

`product.json` provides the display name, slogan, installer name, and app ID. `services.json` contains service root addresses and the bundled model credential. `logo.png` is the square mark. The UI plugin is in `packages/client/ui-brand-zharness`; the `web` and `desktop` launchers automatically apply its overlay and disable the official brand plugin.

When upgrading upstream, retain this directory and its plugin, then check the sidebar, home mark, welcome page, About screen, tray and Windows installer. The system prompt continues to use DeepSeek Harness. Commands and protocols remain `dsh`; repository npm package names remain `@deepseek-ai/dsh-*`.

Desktop packaging uses the installer name `zharness`, product display name and logo when `product.json` exists. If `DSH_DESKTOP_APP_ID` is unset, the app ID is `app.zharness.desktop`.

Local startup and packaging use root `zharness.ps1` (or `pnpm zharness -- <command>`). In PowerShell, use `.\zharness.ps1 dev` or `.\zharness.ps1 pack`. The dev command runs `pnpm run dev:desktop`. Pack builds an unsigned Windows installer, using the shared product version from root and `apps/desktop` followed by the local date and daily sequence; e.g. product version `0.3.0-alpha.1` on 2026-12-15 first becomes `0.3.0-alpha.1.20261215.1`, and then `0.3.0-alpha.1.20261215.2`. The sequence is recorded in `apps/desktop/.desktop-build/pack-record.json` and considers local installer filenames. It does not change the product version. To change the prefix, set both `package.json` versions to the same new value; the next pack starts with `.date.1`. `pack --print` previews the planned version, included/excluded business modules, and skill and MCP counts without packaging. Successful pack prints `version`, installer `sha256` (uppercase), and the file path. Installed Desktop checks COS for a newer product version using the login token at startup, foreground activation, and roughly every ten minutes. A new version displays an update button on the sidebar account row; the user starts the background download and confirms restart afterward. Signed-out and development modes do not check.
