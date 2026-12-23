# Notices

## Unofficial project and trademarks

`dsh-codex-persistent` is an unofficial community plugin for DeepSeek Harness.
It is **not affiliated with, endorsed by, or sponsored by OpenAI or DeepSeek**.

"OpenAI", "Codex", "DeepSeek", "DeepSeek Harness", and any related names or
marks are trademarks or registered trademarks of their respective owners. They
are used in this repository only to describe intent, an inspired workflow, and
compatibility. No OpenAI logos or source code are bundled. The only adapted
DeepSeek Harness code is the small MIT-licensed helper described below.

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

## 3D art-direction study

The protocol's 3D art-direction playbook is original guidance written for this
plugin after studying general real-time rendering practice and a third-party
public 3D scene learning pack (巨构AI / jugou.ai). No source code, shaders,
textures, audio, models, or UI from that project are bundled, copied, or
reproduced here. The reference informed principles only; this plugin is not
affiliated with or endorsed by that project.

## DeepSeek Harness

This repository is a third-party plugin. DeepSeek Harness is a separate project
with its own code and license. The plugin only uses the public extension APIs
and bundle manifest format of the host; it does not redistribute the host.

## DeepSeek Harness tool-result pruning logic

The context guard's tool-result head/marker/tail trimming helper is adapted from
`@deepseek-ai/dsh-compaction-tool-result-pruner` in DeepSeek Harness,
Copyright (c) 2026 DeepSeek, licensed under the MIT License. It follows the
documented `compaction/prune` surface-replacement protocol so DSH's token meter
can price the change. The rest of the plugin is original. This repository does
not redistribute the DSH application or its other source files; the plugin
uses DSH's public APIs and event protocol at runtime.

The MIT License covering that adapted helper:

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
