# ordering-check

A test plugin for the ordering check. Its ID, `ordering-check`, sorts before `paseo-pstack`. Each agent that opens gets this line:

```text
ordering-check: this line comes from the plugin ordering-check.
```

Install it from this folder on a scratch Paseo daemon next to paseo-pstack, with `principles` on. Open an agent. Its instructions show this line first and the paseo-pstack line after it, because Paseo runs `agent.open.before` hooks in plugin-ID order.
