# opencode-seneschal

**Merely an experiment: I watch how a model's behaviour changes in long sessions with concrete tasks, and how small effects add up. A bit of a butterfly effect, I guess.**

![A cat king studies one glowing scroll while his seneschal carries the old ones away](docs/scene.jpg)

> **Work in progress, still being tested. Please don't expect it to help you.**
> This is an experiment, and I'm sharing the story more than the tool. One small model, about 100 test sessions, but mostly one run per comparison, and never used for real daily work. Most of what I hoped for turned out wrong.

An [opencode](https://opencode.ai) 2 plugin that clears old tool output out of the context **while** a small local model works, instead of waiting for compaction.

A seneschal ran the household so the lord only had to decide. Same split here: code does the bookkeeping, the model makes the judgement calls.

## Not a new idea, I know

Clearing old tool output has been done before, by people with more data than me:

- **[DCP](https://github.com/Opencode-DCP/opencode-dynamic-context-pruning)** is an opencode plugin that is much further along. It gives the model a tool to compress old parts of the session. If you want something to really use, look there first. Its authors now point new users to their newer tool, Sleev.
- **[Claude's API](https://platform.claude.com/docs/en/build-with-claude/context-editing)** can clear old tool results on the server (beta).
- **[JetBrains Research](https://arxiv.org/abs/2508.21433)** measured it: just hiding old output more than halved the cost and solved about as many tasks as LLM summaries. I got nowhere near that saving.
- **[The Hidden Costs of Forgetting](https://arxiv.org/abs/2610.35496)** may explain why. In 9,400 coding runs, none of 42 ways to delete old content saved money once cached tokens were billed at their lower price.
- **[SelfCompact](https://arxiv.org/abs/2606.23525)** got this working with open models, some of them small. A clean-up tool alone was used at bad moments or not at all, which is what I saw too. With a short rule for when to use it, the models got better and cheaper, on math and search tasks.

What I wanted to find out: does it help a **small local model on coding tasks**, if the model doesn't have to manage anything itself? No clean-up tool, no reminders. Code picks the moment, the model answers one short question and carries on, and cleared code comes back by itself. And if it goes wrong, how exactly? That second part turned out to be the interesting one.

## What I hoped for, and what I got

A long agent session fills up with file reads, greps and build logs nobody needs any more. Take them out as it goes, I thought, and the model stays focused, gets faster and costs less.

| Hoped for | Got |
|---|---|
| Faster | **Maybe.** Slower in my first 3 comparisons, faster on average in the 2 newest ones. Only one or two runs each |
| Cheaper | **Barely.** 11 cents against 12.5 on the bug below |
| Smarter | **No sign of it.** Without the plugin it already solved 8 of 9 benchmark tasks |
| Smaller context | **Yes.** A half to two thirds less at the peak in bug hunts, 18-30% less in coding tasks |

So if your session fits into the window, you don't need this. Mine didn't always, see [further down](#on-my-own-machine).

The model is NemoChonk Nano 95B-A7B, sold as Mistral 5 Nano. I call it nemo below.

## The one case where it might matter

What if the session does *not* fit? I gave nemo a real haproxy bug ([#3484](https://github.com/haproxy/haproxy/issues/3484)) three ways:

![Context size over time for the same bug. Without the plugin in the full window it climbs to 331k and the bug is fixed. With a 200k limit it is compacted ten times and not fixed when the cost cap stops it. With the plugin it peaks at 151k and is fixed](docs/context-haproxy.png)

Before you read too much into it:

- **It's one run each,** and luck alone can double the time of a run. Getting the plugin this far took a lot more: about 100 agent sessions in three days (5,800 model steps, with and without the plugin), plus about 200 single-question tests. But those were spread over many tasks and plugin versions, so they don't make this one comparison any firmer.
- **I tuned the plugin on this very bug.** I read its first, slow run, changed the plugin because of what I saw, and ran it again. On a bug it has never seen it may do worse.
- **The 200k limit is artificial.** I set it to force compaction, after I had seen the plugin run peak at 151k. The real window is 524k, the bug fits into it, and there the plain run was the best of the three.
- **The compaction run was cut off by my 20 cent limit.** It had just started to work out a possible fix. It might have got there.

## On my own machine

The runs above went over OpenRouter. On 2026-12-26 I ran the same bug on my own machine (AMD Strix Halo, 128 GB), full window, twice with the plugin and twice without. A day later came one run each of a private task the plugin was never tuned on: write a local server for a program, by reading its scrambled code. These times are measured, not calculated:

| own machine, measured | solved? | whole run | of it model time | written | highest context | compacted |
|---|---|---|---|---|---|---|
| haproxy, no plugin, run 1 | yes, same fix as upstream | 23.3 min | 20.7 min | 60k | 445k | **once** |
| haproxy, no plugin, run 2 | yes, in another place | 9.5 min | 7.5 min | 19k | 353k | no |
| **haproxy, plugin, run 1** | yes, in another place | 7.8 min | **6.8 min** | 16k | **139k** | no |
| **haproxy, plugin, run 2** | yes, in another place | 11.9 min | **10.7 min** | 25k | **141k** | no |
| private task, no plugin | yes | 37.5 min | 37.1 min | 116k | 448k | **once** |
| **private task, plugin** | yes | 30.8 min | **29.3 min** | 85k | **237k** | no |

"Model time" is only the time nemo was reading or writing, without the commands it ran.

All six solved it. What I take from these six:

- **Sessions do reach the real limit.** Two of the three runs without the plugin filled up to about 446k of the 524k window, and opencode compacted them. With the plugin that never happened. Both compacted runs still got there, so this cost time, not the result.
- **The plugin cost no extra time here.** I would not call it faster yet: the two haproxy runs without it are 14 minutes apart, so luck is bigger than the difference. The time follows how much nemo writes, at about 70 tokens per second in every run.

On 2026-12-27 I ran the private task six more times, **all with the plugin**, with other prompts and partly with a fine-tune of nemo that thinks less. **Three of the six were solved: exactly the three where the prompt told the model to test its work.** So the prompt looks like the reason, not the plugin. I can't rule the plugin out, because I have no runs of these prompts without it. What they do show: the plugin cleaned up 38 times, got a usable answer every time, and no session was compacted. The highest context was 326k. Details in [RESULTS.md](RESULTS.md#six-more-runs-all-with-the-plugin-2026-12-27).

## What I found interesting

- **Let the model write its own summary notes, and it starts faking them.** It wrote notes in the plugin's style when nothing had been cleared. One of them repeated the same line of code 748 times.
- **Tell it that something was removed, and it fills the gap from memory,** often wrongly. I spent 156 test requests on the wording of that marker, all on moments from one session. No wording fixed it.
- **What did help: show the code again as soon as the model names it.** I took two moments where it had made a wrong claim about cleared code and let it answer each one six times again. Without the code coming back, 4 of the 12 answers were wrong. With it, none were. A small test, but the most promising thing here.
- **Giving it a clean-up tool didn't help.** It found the bug in 6 of 8 runs with the tool, and in 8 of 8 without.
- **It is good at one small closed question.** "Which 8 of these do you still need? Numbers only" works. But it keeps what fits its current theory, and once it let go of the very output that held the clue.
- **Passing tests hide a lot.** Several of the plugin's faults only showed when reading the model's thinking.

Every idea I tried, with the result and how sure I am: **[RESULTS.md](RESULTS.md)**.

## How it works

1. Once 60k tokens of old tool output have piled up, it clears them in one go. The 60k is a fixed number, whatever your window size. It only counts what may be cleared, so not the last 3 steps, the model's own edits, small outputs of test runs or small files you named yourself.
2. Before that, it asks the model one short question on the side: which 8 of these do you still need?
3. Small outputs of test runs stay. Big ones keep their last lines and the name of the file with the rest.
4. When the model names a function, type or constant whose code was cleared, the code is shown again.

It never touches your messages, the model's own edits or the thinking level. The session that opencode saves keeps everything.

## If you want to try it anyway

Tested on opencode 2.6.6 only, with an OpenAI-compatible provider. It uses an experimental hook, so an update may break it.

```sh
git clone https://github.com/Cahb/opencode-seneschal
mkdir -p ~/.config/opencode/plugins/seneschal
cp opencode-seneschal/plugin/{index,core}.ts ~/.config/opencode/plugins/seneschal/
```

There is nothing to set up. It is on for every model and every session until you delete that folder.

Good to know:

- With a window under about 100k tokens, opencode will probably compact before the plugin ever clears anything. I haven't tested that.
- The extra question goes to the same model and provider as your session.
- It reads files the model has already read, and the command output that opencode saves.
- If something goes wrong it stays quiet and lets the session go on. To see what it does, start opencode with `SENESCHAL_LOG=/some/file.jsonl`.

`bun test plugin` runs the 35 unit tests.

## Data

The numbers behind the haproxy comparison are in [`data/`](data/): every request with tokens and price, the context size at each step, the patches nemo wrote, and what you need to reproduce the bug. The other tests are only summed up in RESULTS.md.

## Credits

Plugin, tests and texts were written together with Claude Code. The picture was made with FLUX 3.1. License: [MIT](LICENSE).
