---
description: "Sidebar and home mark for the fork product identity."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-zharness

English | [中文](README.zh.md)

## Summary

This package occupies the sidebar brand slots and the blank-home mark with the product logo and the name 智界4.0. It also occupies the sidebar settings launcher with the signed-in product user. Choosing that row opens a menu with Settings and Sign out. Sign out clears the stored session and relaunches into the login window. The `web` and `desktop` launchers add `cordis.patch.yml`, which disables `ui-brand-official`, and `cordis.product.patch.yml`, which keeps the official DeepSeek account routes and account UI off and registers the bundled Qwen provider. Upstream compositions stay unchanged until those overlays are applied.

## Model Experience

None from this package's code. The product overlay names the bundled Qwen route; that route's adapter owns the model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Launch overlay** — the package is not a row of the upstream `dsh-web-app` bundle. A profile that does not receive `cordis.patch.yml` keeps the official brand.
