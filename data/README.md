# Data for the haproxy comparison

Five runs on [haproxy #3484](https://github.com/haproxy/haproxy/issues/3484), 2026-12-23 and 24. NemoChonk Nano (Mistral 5 Nano) over OpenRouter, opencode 2.6.6, one message, no internet for the model. One run each. The plugin was changed between its three runs because of what the earlier ones showed, so it was tuned on this bug.

| run | what | requests | peak context | price | result |
|---|---|---|---|---|---|
| `no-plugin` | full 524k window | 74 | 331k | $0.125 | fixed, same fix as upstream |
| `plugin-first` | first version that asks "which do you still need" | 211 | 171k | $0.251 | fixed in another place |
| `plugin-way-back` | cleared code comes back when named | 114 | 152k | $0.121 | fixed in another place |
| `plugin-now` | the version in this repo | 140 | 151k | $0.110 | fixed, same fix as upstream |
| `no-plugin-200k` | window set to 200k, so opencode compacts | 156 | 172k | $0.200 | not fixed when the $0.20 cap stopped it |

"Fixed" means: my own check on a clean tree with only the patch applied, 25 seconds each with 1, 8 and 25 servers, 0 failed health checks.

- `requests.csv`: every request as billed. `input` includes `cached`. It also has the plugin's own questions and opencode's title and compaction requests, so its highest `input` can be above the peak in the table.
- `context.csv`: context size at each step for the three runs in the chart below.
- `patches/`: what each run left in the source tree. `no-plugin-200k` is mostly debug prints.
- `haproxy-3484/`: the message nemo got and the configs. To see the bug, build haproxy at `4721a96f161b` (the commit before the [fix](https://github.com/haproxy/haproxy/commit/55b6e5496)) with `make TARGET=linux-glibc` and run `./haproxy -f ha8.cfg -db`. With `ha1.cfg` it does not show. `ha25.cfg` was only used for my check.

## On my own machine (2026-12-26)

Four more runs of the same bug on an AMD Strix Halo box, full window, two with the plugin version in this repo and two without. The message and the check are the same.

| run | requests | peak context | time | result |
|---|---|---|---|---|
| `no-plugin-1` | 162 | 445k | 23.3 min | fixed, same fix as upstream. Compacted once by opencode, at 16.6 min |
| `no-plugin-2` | 47 | 353k | 9.5 min | fixed in another place |
| `plugin-1` | 49 | 139k | 7.8 min | fixed in another place |
| `plugin-2` | 78 | 141k | 11.9 min | fixed in another place |

- `requests-local.csv`: every request with tokens and measured seconds. `input` includes `cached`.
- `patches/local-*.patch`: what each run left in the source tree.

## Chart

![Context size over time for three of the runs](../docs/context-haproxy.png)
