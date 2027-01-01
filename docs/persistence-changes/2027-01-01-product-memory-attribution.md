---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2027-01-01-product-memory-attribution

English | [中文](2027-01-01-product-memory-attribution.zh.md)

## Summary

Adds the product-memory attribution kind for advisory saved facts recorded as an existing user-message context snapshot.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2027-01-01-product-memory-attribution
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "d0a18e687e10a782f54315b10297d87a8534353e8d7a5c0613fbfcf36ca05f07"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "375a749bf17b0190ad12205c15f424dacda0e1b6e7c64fadbb0965ef932eb1d3"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "30a2d42574e4d21f3db0494437f70eaf8c2668fa999da704e385ea6c702d3be2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "0699261a12962457980c9468412030e6a38da8e8cc39b02046035de9cbb645a9"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing messages and their source union alternatives remain unchanged. The released V4 reader accepts non-retired producer-owned source kinds, preserving their JSON metadata in user and developer messages, inbox insertions, and title-request messages even when the producer is not installed. Restoring a log with product-memory therefore retains the original text and snapshot sections; the kind does not authorize tool use, trigger a database mutation or require a new event envelope, and older readers do not need the memory database to derive recorded messages. New readers accept old records unchanged. Memory recall deduplication only inspects its own source; disabling the feature prevents new recall, not erasure of past recorded context.

<a id="verification"></a>
## Verification

The released V4 codec and source-admission tests, plus product memory store host tests, passed 22/22; cases include exact product-memory snapshots for both user and developer roles, all four source slots, prior account database migration, account/project isolation and stale edit rejection. The keyless real Chromium and mock-model product smoke passed after runtime integration, saving with approval, recalling in a new chat, verifying recorded source sections, and disabling new recall.

<a id="dev-note"></a>
## Dev Note

None.
