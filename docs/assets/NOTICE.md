# Third-party files in the diagrams

The diagram generators read these files and inline them into the generated HTML, and so into the PNG files. Each file is unchanged from its package.

| Folder | Files | Source | Version | License |
|---|---|---|---|---|
| `icons/` | `bot`, `calendar-clock`, `file-text`, `folder-tree`, `git-pull-request`, `list`, `refresh-cw`, `shield-check`, `sliders-horizontal`, `terminal`, `user-round`, `users`, `webhook` | [Lucide](https://lucide.dev), npm package `lucide-static` | 1.88.0 | ISC. `terminal` is derived from Feather, MIT. |
| `logos/` | `github.svg` | [Simple Icons](https://simpleicons.org), npm package `simple-icons` | 16.40.0 | CC0-1.0 |
| `logos/` | `claude-color.svg`, `codex-color.svg`, `antigravity-color.svg` | [Lobe Icons](https://github.com/lobehub/lobe-icons), npm package `@lobehub/icons-static-svg` | 1.107.0 | MIT |
| `logos/` | `paseo-favicon-light.svg` | [Paseo](https://github.com/getpaseo/paseo/blob/v0.19.3/packages/app/assets/images/favicon-light.svg), `packages/app/assets/images/favicon-light.svg` | tag `v0.19.3` | Apache-2.0 |

The logos are community renditions from those packages, except the Paseo logo, which comes from the Paseo repository. Each logo is a trademark of its owner: GitHub of GitHub, Inc.; Claude of Anthropic PBC; Codex of OpenAI; Antigravity of Google LLC; Paseo of its authors. The diagrams use them only to name the services this plugin works with. Their use implies no endorsement.

## Simple Icons

Simple Icons is released under CC0 1.0 Universal, a public domain dedication. Its files need no license text.

## Paseo

The Paseo logo is under the Apache License, Version 2.0. The license text and its copyright line are in <https://github.com/getpaseo/paseo/blob/v0.19.3/LICENSE>.

## Lucide

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

Lucide's `terminal` icon is derived from the Feather project:

```text
The MIT License (MIT)

Copyright (c) 2013-present Cole Bemis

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
```

## Lobe Icons

The npm package `@lobehub/icons-static-svg` declares the MIT license in its `package.json` and ships no license file. The license text below is the MIT license with the copyright line of the [Lobe Icons repository](https://github.com/lobehub/lobe-icons/blob/master/LICENSE).

```text
MIT License

Copyright (c) 2023 LobeHub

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
```
