# Screenshots of the settings page

These PNGs show the paseo-pstack settings page in the Paseo web UI of an isolated daemon, before and after an install from the page and after a save from the page.

Rerun them from the repository root, in any shell:

```bash
.pr-evidence/design-pstack-plugin-v2-claude/screenshots/run-screenshots.sh
```

The script makes a new folder `T` under /tmp and runs every command with `HOME=$T/home` and `PASEO_HOME=$T/paseo`, through `../settings-common.sh`. It installs playwright-core 1.61.0 in `$T/pw`. It starts an isolated daemon at HEAD on 127.0.0.1:6852 with the scripts in `../harness/`. Then `shoot.mjs` drives the Chromium headless shell 1228 from the real `~/.cache/ms-playwright`, which it only reads, with a browser profile in `$T/browser`. The install button fetches pstack from GitHub, so the run needs network. The script replaces the outputs in this folder.

`shoot.mjs` aborts every request and WebSocket that goes anywhere other than 127.0.0.1:6852, and logs each one in `network.txt`. The web UI first tries `ws://localhost:6852/ws` and `ws://localhost:6767/ws`. The script aborts both, then connects with Direct connection to 127.0.0.1:6852. It allows the plugin in the web UI, skips the welcome guide, and opens Settings, Plugins, paseo-pstack.

The PNGs:

1. `1-before-install.png` shows the pstack skills section before the install. It has the rows Newest upstream commit, Reviewed commit and Installed commit, and the Install button.
2. `2-after-install.png` shows the same section after a press of Install. The installed commit is aa9d1df and the button reads Reinstall.
3. `3-child-agents.png` shows the Child agents section after the script picks Full access, which saves the settings.
4. `4-written-by-this-page.png` shows the Written by this page section after that save. It has the role models file and both profiles. `poteto-agent` is in `bypassPermissions` and `comment-sicko` in `plan`.

`page-text.txt` has the text of each section as the page showed it. `output.txt` is the log, with the PASS and FAIL lines at the end. At 409963b the run gave 7 PASS and 0 FAIL.

The real home before and after the runs is in `../settings-real-home.txt`.
