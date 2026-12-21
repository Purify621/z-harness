# Agent Note: Local library ownership

Status: implemented

English | [中文](2026-12-17-local-material-library.zh.md)

## Problem

Desktop references ordinary files by path, whereas browser uploads and images use immutable attachment identifiers. A directory scan cannot establish who submitted a file, whether it was a deliverable or whether a user already removed it.

## Decision

First intake is independent of later use and archive status. A deliberate snapshot has its own identity, so removing one entry preserves other users of the same bytes. Account migration imports only referenced attachments. Reads never fall back to the shared directory.

The [library](../../../../packages/client/ui-material-library/README.md) accepts human attachments and explicit deliveries from account-local Session history. The desktop shell signs a native selection, and a successful composer submission identifies the file chips to retain. The catalogue binds each reference to the signed-in Host. All read and mutation requests address catalogue entries. Removing a record retains a hashed key and cutoff time for replay.

Manual imports can lack a source Session. The library resolves each item by catalogue key and supplies authorized content to root document factories. Previewing requires neither a new Session nor access to an additional workspace path.

The Host stores the account's view preference. A bounded in-memory cache survives panel changes to avoid repeating document conversion when returning from a chat. Each signed-in library host supplies a fresh scope so a matching path in another account cannot reuse the previous cover. Local references require a current version before display. Changes to search or filters clear selection before removal can include hidden files. Draft selection may span categories because the user reviews attachments before sending.

The reader covers the library without resizing the list. Keeping the underlying browser mounted and inert preserves its position and prevents hidden actions. Images use the same panel bounds so navigation stays available. Only files matching the current filters participate in image navigation.

## Alternatives considered

Indexing every changed workspace file mixes drafts, tool output and source edits with published work. Keeping a copy of each path disconnects the user from subsequent edits and duplicates local storage.

## Consequences

A local reference reflects the latest accessible original and can become unavailable. Users can preserve a snapshot or relink a moved original. Historical plain text cannot distinguish typed paths from deliberate selections. The index omits those ambiguous inputs.
