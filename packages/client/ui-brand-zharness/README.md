---
description: "Sidebar and home mark for the fork product identity."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-brand-zharness

English | [中文](README.zh.md)

## Summary

智界4.0 branding appears on the sidebar and home page. The account entry opens Settings and sign-out, while Zhibian embeds the business page. The product composition keeps workspaces separate by account and retains the branded model and navigation features.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

This package occupies the sidebar brand slots and the blank-home mark with the product logo and the name 智界4.0. The home headline uses the wide wordmark, with the letter height matched to the 26px title. The sidebar keeps the square mark. The brand plugin starts loading and decoding both marks during activation. Neither image blocks startup. The product patch lets the existing boot page wait up to 2.5 seconds for Workspace navigation and the initial picker. Opening Zhibian collapses the sidebar. The existing caption button expands it again, and New Session stays visible; choosing it returns to the conversation. The embedded page follows the column while the sidebar track moves instead of hiding first. The first load appears at the rectangle measured when the document is ready. It also occupies the sidebar settings launcher with the signed-in product user. Choosing that row opens a menu with Settings and Sign out. Sign out clears the stored session and relaunches into the login window. Each signed-in user has a separate workspace list under that user's directory. Workspaces that had no conversations are dropped, and workspaces that had conversations are rebuilt from that user's sessions. The sidebar lists Zhibian above Material library; that entry embeds the COS web app in the main column. Desktop signs that page in with the stored token and does not store the password. Switching back to the conversation hides both surfaces without reloading them. A dialog that covers the window hides the embedded page until the dialog closes. The `web` and `desktop` launchers add `cordis.patch.yml`, which disables `ui-brand-official`, and `cordis.product.patch.yml`, which keeps the official DeepSeek account routes and account UI off, hides the Plugins panel and the More menu, keeps the scheduled-task panel, and registers the bundled Qwen provider. That route keeps at most 8 images in one request, matching the server MM_IMAGE limit. The composer also admits at most 8 images in one message; further images stay out of the draft. Older turns or tool-read images can still push a request past 8, and each extra image then replaces the oldest one with placeholder text. Upstream compositions stay unchanged until those overlays are applied.

None from this package's code. The product overlay names the bundled Qwen route. The selector shows zhibian-3.8-flash-next, and requests still use the model id qwen3.8-flash-next. One request is capped at 8 images. The composer admits at most 8 images in one message; further images stay out of the draft. Older turns or tool-read images can still push a request past 8. Past that, the route's adapter replaces the oldest image with placeholder text before sending.

-----

<a id="model-experience"></a>
## Model Experience

None, as this package itself does not assemble model requests.

#### KV Cache effect

None while the request stays within 8 images. Past that, provider-cache reuse stops at the message whose image was replaced.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Launch overlay** — the package is not a row of the upstream `dsh-web-app` bundle. A profile that does not receive `cordis.patch.yml` keeps the official brand.

<a id="dev-note"></a>
### Dev Note

None.
