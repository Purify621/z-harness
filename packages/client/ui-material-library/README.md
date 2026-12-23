---
description: "Local file references, attachment reuse and retained copies for the 智界 library."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-material-library

English | [中文](README.zh.md)

## Summary

The [智界 product overlay](../ui-brand-zharness/cordis.product.patch.yml) mounts the library in Web and Desktop. Open **Library** to search names and source chats, filter by workspace, type or source, star an item or start a chat. The folder button beside the composer adds selected files without sending the draft.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The library starts in list view and remembers each account's choice of list or grid. Under Filters, sort by last use (default), date added, modification time, name or size. Unknown modification times sort last. The initial submission, AI delivery or manual import determines the source filter. Later successful submissions and deliveries update recency. Viewing, favoriting or drafting leaves it unchanged. Details list related chats, other names and modification time. Archiving retains the file. Opening an archived chat requires confirmation.

Select a document to read it in the entire library panel. Back, Escape or selecting Library again returns to the current results, scroll position and file. Unsupported formats and unavailable originals open file details with available recovery actions.

Images open over the library. Use the wheel to zoom, drag a magnified image, or double-click to switch between actual size and fit. Left and Right step through available images in the current results. Click the backdrop or close button to return.

Use the row menu or right-click to inspect details, visit the source chat, copy a linked file’s path or remove a file. Secondary labels follow the active sort. Hover over relative dates to see the timestamp. Filter by status to review unavailable originals, retry access or remove their records together. On desktop, locate a moved original by selecting it again. Confirm a different file name before relinking. Changing categories keeps the files selected in the chat picker.

Use the selection circle or Space to select files. Ctrl/Cmd-click toggles one item, Shift-click adds a range, Ctrl/Cmd+A selects the current results and Escape clears the selection. Enter opens a preview. Switching views or sorting preserves the selection. Search and filter changes clear it on the main page. Start one draft, download a file or ZIP, or remove the selection. Download saves one file as is and several as a ZIP. Cancel preparation, retry failed reads or download the readable files and keep failures selected. Confirmation identifies copies that will be deleted. Failed removals stay selected.

After removing references or chat attachment records, select Undo at the bottom of the library within eight seconds. Hovering or focusing the notice pauses the countdown for up to one minute from removal. Opening a preview or leaving the library hides the notice while time continues to run. Return before it expires to undo. Each batch has its own timer. Undoing or dismissing the latest batch reveals the previous one if still available. Deleted copies cannot be restored.

A submitted image or file reuses the [attachment store](../../attachment/attachment-local/README.md). A [presented file](../../deliverables/tool-present/README.md) retains its local path. Delivered files in the system temporary directory outside the project are copied while available. Desktop also records native file chips after successful submission when the picker grant is still available. Pasted text, folders, tool screenshots, intermediate writes and unsubmitted drafts stay out.

Background indexing reads the current account's committed history, skips inherited prefixes and subagent sessions, and merges repeat appearances by path or content. Old text alone cannot establish that a user picked a path. Each item keeps the most recent occurrence per source and chat. A missing chat disables its link. Refresh the list to see new results.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

List and grid mount only the visible rows and nearby rows. Search, sorting and selection cover all matching records. The client restores the last layout while reloading the catalogue. It checks visible references separately from offscreen files in batches of up to 24. Each request checks up to `checkConcurrency` files at once (default 4).

Visible grid cards share a memory cache of up to `thumbnailCacheSize` covers (default 96) and run at most `thumbnailConcurrency` jobs (default 2). Text and images can load alongside document conversions. Cached copies appear with the catalogue. Linked originals require a fresh version check. After 150 ms, pending cards show a placeholder for their file type. After two seconds they show a loading hint. A failed thumbnail can be retried on its card. Unsupported formats keep their type icon.

Removed entries leave the cache when the catalogue refreshes. Changing accounts or restarting the library host starts a new cache. Background Office conversions share the document service. ZIP downloads keep duplicate names distinct and default to a combined `maxArchiveBytes` of 256 MiB including headers.

Saving a separate copy keeps the original reference and adds a distinct entry. Identical snapshots share bytes until the last copy is removed. Opening, refreshing and refocusing the library check linked files. The open reference is checked every `checkIntervalMs` (four seconds by default). A change offers a reload. Starting a chat, downloading or saving a copy from a changed preview asks whether to reload or use the latest original. A linked path can change again before the model reads it.

A reference opens the current original. Locate a moved file or save a separate snapshot before editing the original. Drop files on the library to import copies in a browser. On desktop, release on the left to link the original or on the right to save a copy. In narrow windows the targets stack in that order. The release position selects the action even while the highlight fades. Reduced motion disables these transitions. The library skips folders without reading their contents. If you drop files and folders together, the import summary counts skipped folders separately. Drops during preview leave the library and chat draft unchanged. If a selection has no local path, saving a copy requires confirmation. Removing an entry leaves the original and conversation attachments intact. Removing a retained copy deletes its managed bytes after confirmation. The catalogue keeps a key and removal time to suppress historical reimports.

The product's storage domain scopes metadata to the active account. Configure an absolute private `root` for copy objects. The Host accepts a desktop reference only with a signature issued for that selection by the running shell. The authenticated connection serves content by catalogue ID. The default `maxBytes` is 64 MiB per transfer, subject to connection and attachment limits. Access to a file on disk still follows the operating system and Host filesystem permissions.

-----

<a id="further-exploration"></a>
## Further Exploration

The product disables the library while signed out. Each account has its own attachments and cache. When `legacyAttachments` is configured, startup checks and copies objects referenced by the account catalogue or historical user messages. Other accounts can migrate later from the retained legacy directory. Legacy intake dates use the earliest available evidence.

See [conversation input](../ui-conversation/README.md) for draft acceptance and [local library ownership](../../../.agents/notes/implemented/feature/2026-12-17-local-material-library.md) for storage decisions.

-----

<a id="model-experience"></a>
## Model Experience

### User submission

#### What the model sees

Browsing, filtering and importing add nothing to model requests. On submission the model receives the usual file mention (for example, `@sales.csv`) or attachment.

#### Token effect

A file reference names the path, while an attachment consumes the same request budget as a fresh upload.

#### KV Cache effect

The library does not rewrite earlier messages.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Local files** — The catalogue is local to this device. Search covers metadata.
- **Previews** — Office conversion depends on the local engine and fonts. Spreadsheets show saved values without recalculation. Download unsupported files or open the originals locally.
- **Restart** — Desktop path selections do not survive a restart before submission.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers</summary>

The desktop preload resolves a selected browser file to its native path. The Host validates the signature before recording that path.

</details>
