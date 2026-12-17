# Evidence scripts

These scripts run paseo-pstack on an isolated Paseo daemon, for the evidence runs of the V2 PR. They run on Linux only, because `daemon.sh stop` reads `/proc`.

Each script sources `lib.sh` first. `lib.sh` refuses unless the caller set HOME and PASEO_HOME and both pass `test/temp-home-guard.ts`. It runs the script again under `env -i` with PATH, LANG, HOME, PASEO_HOME, and GITHUB_TOKEN when it is set. Each script refuses port 6767, a port outside 6800 to 6899, and a daemon that does not listen on 127.0.0.1. The proof that the guard and these scripts refuse the real home is in [guard/guard-proof.txt](../guard/guard-proof.txt).

| Script | What it does |
|---|---|
| `daemon.sh start <name> <port> <commit>` | Copies the plugin at `<commit>` into `$PASEO_HOME/../plugin-src-<name>` with `git archive`. It then writes `config.json`: listen on 127.0.0.1:`<port>`, relay off, plugins on, Paseo's tools and MCP on for agents, the web UI on, and dictation and voice mode off. It starts the daemon, installs the plugin from the copy, waits until the plugin runs, and prints the port and the pid. A new PASEO_HOME has no pairing and no hub. |
| `daemon.sh stop <name>` | Stops the daemon, then ends each process whose environment holds this PASEO_HOME or this HOME. |
| `rpc.mjs <method> [json\|@file]` | Calls one plugin RPC of paseo-pstack, such as `install-status`, `check-upstream`, `install-skills` or `apply-settings`, and prints the result as JSON. |
| `settings.mjs read` | Prints the stored settings and their revision. |
| `settings.mjs save <json> [--then apply-settings]` | Does what the settings page does on save. It reads the revision, writes the stored values merged with `<json>`, then calls `apply-settings` when asked. |
| `mcp.mjs <tool> [json\|@file]` | Calls one Paseo MCP tool, such as `list_profiles`, as the owner of that PASEO_HOME. It reads `$PASEO_HOME/local-credential` and never prints it. |
| `treesum.sh <dir>` | Prints one line per entry below `<dir>`: its type, mode, sha256 and path. It does not follow links. Run it before and after a step, then diff the two outputs. |
| `../guard/real-home-snapshot.sh` | Prints the parts of the real home that a run must not change. It only reads. Run it before and after a run, then diff the two outputs. |
| `../guard/run-proof.sh <port> [<earlier snapshot>]` | Writes `guard-proof.txt` again. Run it from the repository root in your normal shell, because its section b checks that the real HOME is refused. |

## Run order

```bash
T=$(mktemp -d /tmp/pstack-evidence.XXXXXX); mkdir "$T/home" "$T/paseo"
E=(env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T/home" PASEO_HOME="$T/paseo")
H=.pr-evidence/design-pstack-plugin-v2-claude/harness
.pr-evidence/design-pstack-plugin-v2-claude/guard/real-home-snapshot.sh > "$T/real-home-before.txt"
"${E[@]}" "$H/daemon.sh" start run1 6850 HEAD
"${E[@]}" "$H/rpc.mjs" install-status
# ... the steps of the run, with rpc.mjs, settings.mjs, mcp.mjs and treesum.sh ...
"${E[@]}" "$H/daemon.sh" stop run1
.pr-evidence/design-pstack-plugin-v2-claude/guard/real-home-snapshot.sh > "$T/real-home-after.txt"
diff "$T/real-home-before.txt" "$T/real-home-after.txt"
```

Agents that the isolated daemon starts get the temp HOME, so they have no provider login unless a run puts one there.
