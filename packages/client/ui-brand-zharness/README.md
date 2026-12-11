---
description: "Sidebar and home mark for the fork product identity."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-zharness

English | [中文](README.zh.md)

## Summary

This package occupies the sidebar brand slots and the blank-home mark with the product logo and the name 智界4.0. The home headline uses the wide wordmark, with the letter height matched to the 26px title. The sidebar keeps the square mark. Opening Zhibian collapses the sidebar. The existing caption button expands it again, and New Session stays visible; choosing it returns to the conversation. The embedded page follows the column while the sidebar track moves instead of hiding first. The first load appears at the rectangle measured when the document is ready. It also occupies the sidebar settings launcher with the signed-in product user. Choosing that row opens a menu with Settings and Sign out. Sign out clears the stored session and relaunches into the login window. Each signed-in user has a separate workspace list under that user's directory. Workspaces that had no conversations are dropped, and workspaces that had conversations are rebuilt from that user's sessions. The sidebar also has a Zhibian entry that embeds the COS web app in the main column. Desktop signs that page in with the stored token and does not store the password. Switching back to the conversation hides both surfaces without reloading them. A dialog that covers the window hides the embedded page until the dialog closes. The `web` and `desktop` launchers add `cordis.patch.yml`, which disables `ui-brand-official`, and `cordis.product.patch.yml`, which keeps the official DeepSeek account routes and account UI off, hides the Plugins panel, the scheduled-task panel, and the More menu, and registers the bundled Qwen provider. Upstream compositions stay unchanged until those overlays are applied.

## Model Experience

None from this package's code. The product overlay names the bundled Qwen route; that route's adapter owns the model request.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

- **Launch overlay** — the package is not a row of the upstream `dsh-web-app` bundle. A profile that does not receive `cordis.patch.yml` keeps the official brand.
