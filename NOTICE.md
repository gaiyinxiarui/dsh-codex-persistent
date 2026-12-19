# Notices

## Unofficial project and trademarks

`dsh-codex-persistent` is an unofficial community plugin for DeepSeek Harness.
It is **not affiliated with, endorsed by, or sponsored by OpenAI or DeepSeek**.

"OpenAI", "Codex", "DeepSeek", "DeepSeek Harness", and any related names or
marks are trademarks or registered trademarks of their respective owners. They
are used in this repository only to describe intent, an inspired workflow, and
compatibility. No OpenAI or DeepSeek logos or source code are bundled.

"Codex mode" is the name of the permission preset and UI mode this plugin adds.
It describes a Codex-style autonomous workflow; it is not an OpenAI product and
does not provide native model features such as single-request long-running
reasoning or audio/video understanding.

## Optional companion: Impeccable

The operating protocol can mention the `impeccable` Agent Skill when a session's
skill catalog already makes it available. Impeccable is a separate project by
Paul Bakaus / Renaissance Geek, distributed under Apache-2.0:

https://github.com/pbakaus/impeccable

Impeccable is not required, is not bundled with this repository, and is not
redistributed here. This plugin only checks whether a skill with that name is
available before pointing the model at it. Any separate installation of
Impeccable is governed by its own license and notices.

## DeepSeek Harness

This repository is a third-party plugin. DeepSeek Harness is a separate project
with its own code and license. The plugin only uses the public extension APIs
and bundle manifest format of the host; it does not redistribute the host.
