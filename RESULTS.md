# What I tried, and what came out

2026-12-22 to 2026-12-27. The model is NemoChonk Nano 95B-A7B, "nemo" for short. Some runs were on a local machine, most went over OpenRouter.

"Clearing" below means: old tool output (a file the model read, a search, a build log) is swapped for a short line like "removed to save space". The model can always read the file again.

**How much testing:** about 100 agent sessions with 5,800 model steps, plus about 200 single-question tests, spread over many tasks and versions of the plugin.

**How sure:** not very. Most comparisons are one run each, and luck alone can double the time of a run. Where I write "maybe", the evidence is thin. Only the haproxy numbers can be checked with the files in [`data/`](data/), for the rest you have to take my word.

## Did it do what I hoped?

| Hoped for | Result | In short |
|---|---|---|
| Faster | **Maybe** | Slower in the first 3 comparisons. Faster on average in the 2 newest ones, on my own machine: 9.9 against 16.4 min (two runs each and far apart) and 30.8 against 37.5 min (one run each) |
| Cheaper | **Barely** | About 1 cent less on the haproxy bug, about the same on other tasks. On your own machine it saves no money at all |
| Smaller context | **Yes** | A half to two thirds less at the highest point in the longer tasks, 18-30% lower in small coding tasks |
| Solves more | **No sign of it** | It didn't get lost in the first place: 8 of 9 benchmark tasks solved without the plugin |
| Helps with hard tasks | **Probably not** | It failed 3 of 3 hard tasks without the plugin (one was cut off by my time limit), and a full context was probably not the reason. It had the right idea early, then dropped or misread it after a weak or missing test |
| Better than opencode's compaction | **Maybe** | One run each, and I set the small window myself. See [the haproxy runs](#the-haproxy-runs) |

The numbers behind "faster" and "smaller context", one run each except the fourth row:

| | time without | time with | highest context without | with |
|---|---|---|---|---|
| Benchmark task (Terminal-Bench) | 18 min | 25 min | 223k | 128k |
| Custom task from a real workflow | 16 min | 19 min | 239k | 136k |
| haproxy bug (time is calculated) | 15 min | 21 min | 331k | 151k |
| haproxy bug, own machine, measured, 2 runs each | 23.3 and 9.5 min | 7.8 and 11.9 min | 445k and 353k | 139k and 141k |
| Private task, own machine, measured | 37.5 min | 30.8 min | 448k | 237k |

**Why I don't expect much speed:** a full context does slow the model down, from 70 tokens per second at 30k to 54 at 226k. But after each clean-up the server has to read a big part of the session again, and in the first runs that cost more than it gained. In the newest runs the reading took 3.3 and 5.1 minutes with the plugin, 6.4 and 3.3 without. What decides the time is how much nemo writes, and that changes a lot from run to run.

## Who decides what to clear?

| What I tried | Works? | What happened |
|---|---|---|
| Give nemo a clean-up tool | **No** | Found the bug in 6 of 8 runs with the tool, in 8 of 8 without |
| Remind it in the system prompt to clean up | **No** | I had marked 6 good moments for it. It used none of them |
| Notice when nemo gives up on an idea, and clear just that | **Not solved** | This was the original plan. I found no reliable sign of that moment, so the plugin goes by amount |
| Let code guess what is still needed | **No** | Of the lines nemo came back to later, only about 20% had been kept |
| Ask nemo one short question: "which 8 of these do you still need?" | **Yes** | Kept 53% of those lines, in about the same space |
| Allow only numbers as the answer | **Yes** | In the last runs every answer was usable |
| Ask without sending the whole session along | **Yes** | The choices were just as good, with 3-5k tokens to read instead of 100-170k |
| Trust nemo's choice | **Only partly** | It keeps what fits the theory it has right now. In a tmux bug hunt it let go of the very output that held the real clue |

## What should be left in place of the cleared text?

| What I tried | Works? | What happened |
|---|---|---|
| A summary written by nemo | **Dropped** | Slow, and wrong ideas got written down as facts. Then nemo began to write fake summaries on its own, one of them with the same line of code 748 times |
| Only a short "removed" line | **Not enough** | Still solved the task, but with almost 3 times as many tool calls (380 instead of 134) |
| A better wording for that line | **No** | 156 single requests, all on three moments from one session. Whatever the line says, nemo often fills the gap with what it thinks was there, and that is often wrong |
| Show the cleared code again as soon as nemo mentions it | **Maybe** | The most promising of all, explained below |
| Never clear nemo's own edits | **Probably** | When they were cleared, nemo sometimes found its own changes and thought someone else had made them: 5 of 20 runs. Since they stay: 0 of 3 |
| Keep small outputs of test runs | **Don't know yet** | Added after the tmux miss, haven't seen it make a difference |
| For big outputs, name the file with the full text | **Don't know yet** | Works, but nemo never opened one |

**Showing cleared code again.** Example: nemo read a function, the plugin cleared it, and some steps later nemo writes "that function probably only does X". Now the plugin puts the real code back in front of it.

I took two moments where nemo had made a wrong claim about cleared code, and let it answer each one 6 times again:

| 12 answers each | wrong | right | looked it up | said nothing about it |
|---|---|---|---|---|
| code stays cleared | 4 | 1 | 2 | 5 |
| **code comes back** | **0** | **7** | 0 | 5 |

In both haproxy runs after that, the code that came back is what led nemo to the cause. The catch: both moments are from one session, and I built this because of that same haproxy bug. It needs a test on bugs it has never seen.

## What I learned about testing

| | |
|---|---|
| **Passing tests hide a lot** | Several faults only showed when I read nemo's thinking. The result looked fine |
| **Small tests lie** | The best wording of one round was wrong in 3 of 12 answers, and in 9 of 12 in the next round |
| **Telling nemo "I checked this, take it as given" seems to help** | It stopped trying to go online and stopped suspecting a planted bug. The tasks were different ones than before, so this isn't a clean comparison |
| **Compiling automatically after each edit didn't help** | Both runs fixed the bug, but no faster |

## The haproxy runs

I changed the plugin between these runs because of what the earlier ones showed. So this is the bug it was tuned on, not a fair test on a new one.

In the run with compaction, nemo found the cause and lost it again 4 times. The fifth time, my 20 cent limit stopped it just as it was working out a possible fix.

| one run each | fixed? | highest context | price | time on my machine (calculated) |
|---|---|---|---|---|
| **no plugin, full 524k window** | yes, same fix as upstream | 331k | 12.5 cents | **15 min** |
| plugin, first version | yes, in another place | 171k | 25 cents | 49 min |
| plugin, cleared code comes back | yes, in another place | 152k | 12 cents | 24 min |
| **plugin now** | yes, same fix as upstream | **151k** | **11 cents** | 21 min |
| no plugin, 200k window, compaction | not when my limit stopped it | 172k | 20 cents (limit) | 51 min, unfinished |

### On my own machine (2026-12-26 and 27)

The same haproxy bug with the same message, plus a private task the plugin was never tuned on: write a local server for a program, by reading its scrambled code. Full 524k window, the plugin version in this repo. No tuning between these runs.

| own machine, measured | solved? | whole run | of it model time | written | highest context | compacted |
|---|---|---|---|---|---|---|
| haproxy, no plugin, run 1 | yes, same fix as upstream | 23.3 min | 20.7 min | 60k | 445k | **once** |
| haproxy, no plugin, run 2 | yes, in another place | 9.5 min | 7.5 min | 19k | 353k | no |
| **haproxy, plugin, run 1** | yes, in another place | 7.8 min | **6.8 min** | 16k | **139k** | no |
| **haproxy, plugin, run 2** | yes, in another place | 11.9 min | **10.7 min** | 25k | **141k** | no |
| private task, no plugin | yes | 37.5 min | 37.1 min | 116k | 448k | **once** |
| **private task, plugin** | yes | 30.8 min | **29.3 min** | 85k | **237k** | no |

"Model time" is only the time nemo was reading or writing, without the commands it ran.

- **All six solved it.** haproxy was checked the same way as before: 0 failed health checks with 1, 8 and 25 servers. The private task was checked by using the real program, including a restart.
- **The context is the solid part.** The plugin runs peak at a third (haproxy) and half (private task) of the others. It cleared 3, 4 and 6 times, and every short question got a usable answer.
- **Two of the three runs without the plugin hit the limit** and were compacted by opencode, at 445k and 448k. After that nemo started again from a summary and had to read much of the code a second time. It still solved both. No run with the plugin was compacted.
- **The time is not.** For haproxy on average 9.9 against 16.4 minutes, but the two runs without the plugin are 14 minutes apart. The fastest one without the plugin beats the slower one with it.
- **"Slower" is not confirmed either.** The calculated 21 against 15 minutes came from one cloud run each, where the plugin run happened to write more.

### Six more runs, all with the plugin (2026-12-27)

The same private task again, to try out prompts and a fine-tune of nemo that thinks less ("Concise"). When a check failed, the model was told what was wrong and could try again, up to 3 rounds.

| model | prompt | solved? | highest context | clean-ups |
|---|---|---|---|---|
| nemo | vague, no details about the task | no, stopped after 2 rounds | 237k | 8 |
| nemo | detailed, plus "report your own choices" | no, 3 rounds | 252k | 11 |
| Concise | detailed | no, 3 rounds | 185k | 5 |
| Concise | detailed, plus "plan, list guesses, test the whole thing" | yes, round 1 | 212k | 5 |
| Concise | detailed, plus "plan, test, report your own choices" | yes, round 1 | 212k | 3 |
| Concise | detailed, plus "test against the real program, no mock-ups" and the report | yes, round 2 | 326k | 6 |

- **This says nothing about solving more or less with the plugin.** None of these prompts ran without it, and model and prompt changed from run to run.
- **The plugin itself held up.** 38 clean-ups, a usable answer to every short question at the first try, and no compaction. With the runs above that makes 9 runs on my machine with the plugin and none compacted, against 2 of 3 without it.
- **It is not a hard limit.** The longest of these sessions still reached 326k.
- **What seems to decide it is the prompt.** All three runs that were told to test their work solved it, the three without that line did not. All three solved ones were also Concise, so the model could play a part too. The first plugin run, with nemo, solved it without such a line.

## Still open

- Real daily work with the plugin on. Everything above is a test run.
- Small windows. The plugin waits for 60k of old output, so with a window under about 100k opencode probably compacts first.
- Very long sessions, with many tasks in a row. That is where the savings could be: [Sleev](https://sleev.ai/performance) reports $3.50 instead of $3.71 with one task per session, but $4 instead of $18 with six in one session, using GPT-5.5 and 5.6. My longest comparison was a single bug.
- How much one compaction at the real window (about 446k of 524k) costs. Two sessions got there, both recovered, and I can't separate that from luck yet.
- Noticing that an idea is settled, the original plan.
- Other models.
