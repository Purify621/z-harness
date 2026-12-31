---
description: "Task categories and editable examples for new 智界 conversations."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-home-prompts

English | [中文](README.zh.md)

## Summary

Browse, preview, and insert task examples on the 智界 home page. Changing categories keeps the draft untouched; choosing an example replaces text while retaining attachments, with undo. Some examples add skill invocation tags.

## Table of Contents

- [Use this package](#use-this-package)
- [Skill tags](#skill-tags)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

The 智界 Web and Desktop [product overlay](../ui-brand-zharness/cordis.product.patch.yml) enables `ui-home-prompts` by default. Disable that row to remove the controls. The plugin occupies `conversation.composer.frame` on the standalone home once a Session has an input.

Each new conversation starts with no selected category and one random example from each of four different categories. Choose a category to see its four examples. Choose it again to restore the original mix.

Typing or choosing an example hides suggestions. Selecting or clearing a category reopens them without editing the draft or moving adjacent buttons. The selected category stays highlighted on hover. Clearing the draft restores the same suggestions.

Hover or use keyboard focus to preview an example without resizing the editor. Leaving the button, pressing Escape, editing the draft or changing category clears the preview. Activating an example replaces the draft text and inline references, keeps attachments and focuses the editor. One undo restores the previous text and tags.

<a id="skill-tags"></a>
## Skill tags

Presentation examples insert `/office` and `/zj-ppt`. Monthly sales comparisons insert `/office` and `/zj-data-analysis`. Other data examples insert only `/zj-data-analysis`. The remaining examples insert plain text. Removing a tag keeps the text and cancels that explicit request. The model can still choose an available skill independently.

<a id="model-experience"></a>
## Model Experience

### User submission

#### What the model sees

The submitted `user/message` includes the remaining `/name` tokens. The [skill source](../ui-skill/README.md) checks availability before sending. The Host loads the corresponding instructions. Categories and previews stay in the client.

#### Token effect

Submitted text and loaded instructions contribute input tokens. Browsing and inserting examples make no model requests.

#### KV Cache effect

Submission appends a normal turn without changing the earlier prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Examples come from the bundled [dictionaries](src/client/locales.ts). Editing the catalog requires rebuilding this plugin.

<a id="dev-note"></a>
### Dev Note

None.
