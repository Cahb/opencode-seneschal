// Pure logic, no opencode imports, so it can be tested on its own.
export type Call = { key: string; name: string; input: string; text: string; changed?: string; image?: boolean; ran?: boolean; saved?: string; time?: [number, number] }
export type Drop = { id: string; note: string; hide?: boolean; calls: { n: number; key: string; stub?: string }[] }
/** Cleared lines that were brought back, shown under the output of call `at`. It is no output of any call, so only this record can remove it again. */
export type Back = { at: string; names: string[]; lines: [path: string, text: string][]; text: string; gone?: boolean }

export const ASK_TOKENS = 15000 // ask once this much old tool output has piled up
export const KEEP_STEPS = 3 // never touch the newest steps
export const MAX_LINES = 400
export const PIN_TOKENS = 2000 // a file the user named stays whole up to this size
export const STUB_TOKENS = 60000 // stub mode: clean up rarely and in one big go
export const STUB_LINES = 40 // most lines kept per call
export const PICK_MAX = 8 // pick mode: most outputs the model may keep whole
export const PICK_TOKENS = 15000 // and how much they may add up to
export const BACK_TOKENS = 4000 // most that comes back in one step
export const RAN_TOKENS = 2000 // what a run printed stays up to this size: files can be read again, a run cannot be repeated exactly
export const RAN_ALL = 10000 // and about this much together
const STUB_MIN = 150 // smaller outputs are not worth a stub
export const HIDDEN = "[old output removed to save space; run the call again if you need it]"
export const size = (s: string) => Math.round(s.length / 3.5)

const isTool = (p: any) => p.type === "tool"
export const outputText = (p: any): string => {
  const c = p.state?.content
  if (typeof c === "string") return c
  if (Array.isArray(c)) return c.filter((x: any) => x?.type === "text").map((x: any) => x.text).join("\n")
  return p.state?.error ? JSON.stringify(p.state.error) : ""
}
const scratch = (f: string) => /^\/(tmp|dev)\//.test(f) || /__pycache__|\.pyc$|\.pytest_cache/.test(f)
/** What a shell command changes, as far as the text shows. Scratch files do not count. */
export function shellWrites(cmd: string): string | undefined {
  // Script bodies and quoted text hold things like "<p>x</p>", which are not redirects.
  const bodies: string[] = []
  const bare = cmd
    .replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n([\s\S]*?)\n\s*\2(?=\s|$)/g, (_, _q, _w, rest, body) => (bodies.push(body), rest))
    .replace(/(["'])((?:\\.|(?!\1)[\s\S])*)\1/g, (_, _q, t) => (/^[\w./~-]+$/.test(t) ? t : (bodies.push(t), " Q ")))
  const counts = (f: string | undefined, at: number) => f && !scratch(f) && !(!f.startsWith("/") && /\bcd\s+\/tmp\//.test(bare.slice(0, at)))
  for (const m of bare.matchAll(/(?<![=<>&-])>{1,2}\s*([\w./~-]*[A-Za-z][\w./-]*)/g)) if (counts(m[1], m.index!)) return m[1]
  for (const m of bare.matchAll(/(?:^|[;|&\n(]|\bxargs\s|\bsudo\s)\s*(sed|perl|tee|patch|mv|cp|rm|git)\b([^;|&\n]*)/g)) {
    const words = m[2]!.trim().split(/\s+/).filter(Boolean), args = words.filter((x, _, all) => !x.startsWith("-") && !/[<>]/.test(x) && !(x === "Q" && all.some((y) => !y.startsWith("-") && y !== "Q")))
    if ((m[1] === "sed" || m[1] === "perl") && !words.some((x) => /^-\w*i/.test(x))) continue
    if (m[1] === "git") { if (/^(apply|checkout|stash|restore|reset|am|revert|merge|pull|cherry-pick)$/.test(args[0] ?? "")) return args.length > 1 ? args.at(-1) : "(git)"; continue }
    const hit = (m[1] === "cp" ? args.slice(-1) : args).filter((x) => counts(x, m.index!))
    if (hit.length) return hit.at(-1)
  }
  for (const t of bodies) for (const m of t.matchAll(/open\(\s*([^,()\n]+),\s*["'][wa]b?["']|([\w.]+)\.write_(?:text|bytes)\(|writeFile(?:Sync)?\(\s*([^,\n]+)/g)) {
    const to = (m[1] ?? m[2] ?? m[3])!.trim().replace(/["'`]/g, "")
    // A path in a variable: count it unless the script works in /tmp.
    if (/[/.]\w/.test(to) && !/^[A-Za-z_]\w*(\.\w+)*$/.test(to) ? counts(to, 0) : !/["'`]\/tmp\//.test(t)) return /[/]/.test(to) ? to : "(script)"
  }
}
const LOOK = /^(cat|sed|grep|egrep|rg|ls|find|head|tail|nl|awk|wc|sort|uniq|cut|tr|column|diff|stat|file|which|pwd|echo|printf|cd|true|tree|du|basename|dirname|realpath)$/
const GIT_LOOK = /^(show|log|diff|blame|status|grep|ls-files|ls-tree|rev-parse|rev-list|branch|tag|describe|cat-file|shortlog)$/
// Logs and traces of runs live here, not project files.
const runFile = (f: string) => /(^|[\s"'=>])\/tmp\//.test(f) || /\/opencode\/shell\//.test(f)
/** A command that only looks at project files. Anything unknown counts as a run: that mistake only keeps a bit too much. */
export function looks(cmd: string): boolean {
  if (runFile(cmd) || /<<|\$\(|`/.test(cmd)) return false
  const bare = cmd.replace(/(["'])(?:\\.|(?!\1)[\s\S])*\1/g, "Q").replace(/\d?>&\d|&?\d?>+\s*\/dev\/null/g, "")
  const parts = bare.split(/&&|\|\||[;|&\n]/).map((x) => x.trim().split(/\s+/).filter((w, i, all) => w && !(/^\w+=/.test(w) && all.slice(0, i).every((v) => /^\w+=/.test(v))))).filter((x) => x.length)
  return parts.length > 0 && parts.every(([first, ...rest]) => {
    if (first === "git") return GIT_LOOK.test(rest.filter((w, i) => !w.startsWith("-") && !/^-[Cc]$/.test(rest[i - 1] ?? ""))[0] ?? "")
    return LOOK.test(first!) && !(first === "find" && rest.some((w) => /^-(exec|ok|delete)/.test(w)))
  })
}
const ran = (p: any): boolean => {
  const i = p.state?.input ?? {}
  return p.name === "shell" ? !looks(String(i.command ?? "")) : (p.name === "read" || p.name === "grep") && runFile(String(i.path ?? i.filePath ?? ""))
}
/** The file a call changed, if it went through. */
const changed = (p: any): string | undefined => {
  const i = p.state?.input ?? {}, s = p.state?.status
  if (s && s !== "completed") return
  if (p.name === "shell") return shellWrites(String(i.command ?? ""))
  if (["edit", "write", "patch", "apply_patch"].includes(p.name)) return i.path ?? i.filePath ?? "(patch)"
}
const toCall = (m: any, p: any): Call => ({
  ran: ran(p), saved: p.name === "shell" ? /\/\S+\/shell\/\S+\.out\b/.exec(outputText(p))?.[0] : undefined,
  time: p.time?.completed ? [p.time.ran ?? p.time.created, p.time.completed] : undefined,
  key: `${m.id}/${p.id}`, name: p.name, text: outputText(p), changed: changed(p),
  image: Array.isArray(p.state?.content) && p.state.content.some((x: any) => x?.type && x.type !== "text"),
  input: (typeof p.state?.input === "string" ? p.state.input : JSON.stringify(p.state?.input ?? {})).slice(0, 140),
})
export const allCalls = (entries: any[]): Call[] =>
  entries.flatMap((m) => (m.type === "assistant" ? m.content.filter(isTool).map((p: any) => toCall(m, p)) : []))

/** Reads of small files the user named ("read HACKING.md first"). These hold the user's rules, so they are never offered. */
export function pinned(entries: any[]): (c: Call) => boolean {
  const said = entries.filter((m) => m.type === "user").map((m) => m.text ?? "").join("\n")
  const files = new Set([...said.matchAll(/[\w./-]*\w\.[A-Za-z]\w{0,9}\b/g)].map((m) => m[0].split("/").at(-1)!))
  return (c) => (c.name === "read" || c.name === "shell") && size(c.text) <= PIN_TOKENS
    && (c.input.match(/[\w.-]+/g) ?? []).some((w) => files.has(w))
}

const toolSteps = (entries: any[]) => entries.filter((m) => m.type === "assistant" && m.content.some(isTool))
/** Brought-back lines that are no longer near the end. They count as old output and leave with the next clean-up. */
export function outdated(entries: any[], backs: Back[], keep = KEEP_STEPS): Back[] {
  const fresh = new Set(allCalls(toolSteps(entries).slice(-keep)).map((c) => c.key))
  return backs.filter((b) => !b.gone && !fresh.has(b.at))
}

/** What runs printed (debugger, traces, tests), if small. Never asked about: asked, nemo keeps what fits its theory and lets go of what speaks against it. */
export function staying(entries: any[], judged: Set<string>, keep = KEEP_STEPS): Call[] {
  const steps = toolSteps(entries)
  return allCalls(steps.slice(0, Math.max(0, steps.length - keep))).filter((c) => c.ran && !c.changed && !c.image && !judged.has(c.key) && size(c.text) <= RAN_TOKENS)
}
/** Which of them leave with this clean-up: the oldest above the limit, but only behind the first output that changes anyway (`cut`).
 * An older one costs next to nothing where it is, while taking it out would have everything after it read again. */
export function leaving(entries: any[], stay: Call[], cut: string[]): Call[] {
  const at = new Map(allCalls(entries).map((c, i) => [c.key, i])), first = Math.min(...cut.map((k) => at.get(k) ?? Infinity))
  let over = stay.reduce((n, c) => n + size(c.text), 0) - RAN_ALL
  return stay.filter((c) => at.get(c.key)! > first && over > 0 && ((over -= size(c.text)), true))
}

/** Calls worth asking about now, or undefined. The model's own changes stay: without them it takes its work for someone else's.
 * Pictures stay too, their content cannot be quoted. `judged` holds the keys that were already offered. */
export function due(entries: any[], judged: Set<string>, min = ASK_TOKENS, keep = KEEP_STEPS, backs: Back[] = [], stay: Call[] = []): Call[] | undefined {
  const steps = toolSteps(entries), pin = pinned(entries), own = new Set(stay.map((c) => c.key))
  const old = allCalls(steps.slice(0, Math.max(0, steps.length - keep))).filter((c) => !judged.has(c.key) && !own.has(c.key) && !pin(c) && !c.changed && !c.image)
  const total = [...old, ...outdated(entries, backs, keep)].reduce((n, c) => n + size(c.text), 0)
  return old.length && total >= min ? old : undefined
}

export const askText = (calls: (Call & { n: number })[]) => `Pause the task for one housekeeping answer. Do not call any tools.
Older calls:
${calls.map((c) => `${c.n}. ${c.name} ${c.input} (${size(c.text)} tokens)`).join("\n")}

Their output is about to be removed from your context to save space. Reply in exactly this form, all six headings:
KEEP: numbers of the calls whose whole output your next steps still need, or none. Leave out dead ends and listings.
EXACT:
path:from-to, one per line, for lines you need word for word (values, sizes, defines, struct fields, switch cases, code your conclusions rest on). They are copied from the original output, so do not retype them.
CHECKED:
results that settle something (tests passed, a program ran, a value printed), so you need not run it again. One per line: call number, colon, a few words copied from its output, for example "12: 37 passed". Or none.
LEARNED:
what you concluded from the rest, at most 5 lines. Leave out what is already under CHECKED.
STILL OPEN:
only two kinds of things, with path:line: parts of the user's request that are not done yet, and suspected causes of the user's problem that are not ruled out, also the ones you set aside earlier. No extra ideas or edge cases the user did not ask about. If there are none, write none.
NOT CHECKED:
facts you rely on but have not read. This is not a to-do list.`

export type Answer = { keep: number[]; exact: string[]; checked: { n: number; quote: string }[]; learned: string; still_open: string; not_checked: string }
/** Reads the six headings; undefined if the reply is not usable, and then nothing gets removed. */
export function parse(text: string): Answer | undefined {
  const at = [...text.matchAll(/^[\s#*]*(KEEP|EXACT|CHECKED|LEARNED|STILL OPEN|NOT CHECKED)[\s*]*:[\s*]*/gim)]
  const part: Record<string, string> = {}
  at.forEach((m, i) => (part[m[1]!.toUpperCase()] = text.slice(m.index! + m[0].length, at[i + 1]?.index ?? text.length).trim()))
  if (part.KEEP === undefined || part.EXACT === undefined || !part.LEARNED || !part["STILL OPEN"]) return
  return {
    keep: (part.KEEP.split("\n")[0]!.match(/\d+(?:\s*-\s*\d+)?/g) ?? []).flatMap((x) => {
      const [a, b] = x.split("-").map(Number) as [number, number?]
      return Array.from({ length: Math.min(200, Math.max(1, (b ?? a) - a + 1)) }, (_, i) => a + i)
    }),
    exact: part.EXACT.split("\n").map((l) => l.replace(/^[\s*`-]+|`/g, "").trim()).filter((l) => /:\d/.test(l)),
    checked: (part.CHECKED ?? "").split("\n").flatMap((l) => {
      const m = /^[\s*`-]*#?(\d+)\s*[:.)]\s*(.+)$/.exec(l)
      return m ? [{ n: Number(m[1]), quote: m[2]!.replace(/^["'`\s]+|["'`\s]+$/g, "") }] : []
    }),
    learned: part.LEARNED, still_open: part["STILL OPEN"], not_checked: part["NOT CHECKED"] ?? "",
  }
}

type Lines = Map<string, Map<number, string>>
/** path -> line number -> text, from read and grep output */
export function index(calls: Call[]): Lines {
  const ix: Lines = new Map()
  for (const c of calls) {
    let cur = /^Read file (.+?), lines \d+-\d+/.exec(c.text)?.[1]
    for (const l of c.text.split("\n")) {
      if (c.name === "grep" && /^\S.*:$/.test(l)) { cur = l.slice(0, -1); continue }
      const x = c.name === "read" ? /^(\d+): ?(.*)$/.exec(l) : /^\s+Line (\d+): ?(.*)$/.exec(l)
      if (!x || !cur) continue
      if (!ix.has(cur)) ix.set(cur, new Map())
      ix.get(cur)!.set(Number(x[1]), x[2]!)
    }
  }
  return ix
}
const same = (a: string, b: string) => {
  const x = a.replace(/^(\.?\/)+/, ""), y = b.replace(/^(\.?\/)+/, "")
  return x === y || x.endsWith("/" + y) || y.endsWith("/" + x)
}
/** "a/b.c:10-20" (also "a/b.c:10,14: code") -> the original lines, or undefined if not found */
export function resolve(ref: string, ix: Lines): string[] | undefined {
  const m = /^\s*([^\s:]+):([\d,\s-]+)/.exec(ref)
  if (!m) return
  const got = new Map<number, string>()
  for (const r of m[2]!.matchAll(/(\d+)(?:\s*-\s*(\d+))?/g)) {
    const a = Number(r[1]), b = Math.min(Number(r[2] ?? r[1]), a + MAX_LINES)
    for (const [path, lines] of ix) if (same(path, m[1]!)) for (let n = a; n <= b; n++) if (lines.has(n)) got.set(n, lines.get(n)!)
  }
  if (got.size) return [...got].sort((x, y) => x[0] - y[0]).map(([n, t]) => `${m[1]}:${n}: ${t}`)
}

const flat = (t: string) => t.replace(/\s+/g, " ").trim().toLowerCase()
const none = (t: string) => !t || /^[\s"'`-]*(none|nothing|n\/a)[\s."'`]*$/i.test(t)

/** `all` is every call of the session in order, so that code can tell what is out of date. */
export function note(input: Answer, offered: (Call & { n: number })[], all: Call[]) {
  const keep = new Set<number>((input.keep ?? []).map(Number)), keys = new Set(offered.map((c) => c.key))
  const gone = offered.filter((c) => !keep.has(c.n)), at = new Map(all.map((c, i) => [c.key, i]))
  const changedAfter = (c: Call) => [...new Set(all.slice((at.get(c.key) ?? all.length) + 1).flatMap((x) => (x.changed ? [x.changed] : [])))]
  // Only copy what is really leaving; lines from kept or recent calls are still visible.
  const ix = index(gone), later = index([...all.filter((c) => !keys.has(c.key)), ...offered.filter((c) => keep.has(c.n))])
  // A file changed after it was read: the old lines would pass for current ones.
  const stale = new Set<string>()
  for (const path of ix.keys()) {
    const reads = gone.filter((c) => index([c]).has(path))
    if (changedAfter(reads.at(-1)!).some((f) => same(f, path))) { stale.add(path); ix.delete(path) }
  }
  const lines = new Set<string>(), missing: string[] = []
  for (const ref of (input.exact ?? []).map(String)) {
    const hit = resolve(ref, ix), file = /^\s*([^\s:]+):/.exec(ref)?.[1] ?? ""
    if (hit) hit.forEach((l) => lines.add(l))
    else if (![...stale].some((p) => same(p, file)) && !resolve(ref, later)) missing.push(ref.slice(0, 120))
  }
  // Proof: the quote has to be in that call's output, and the line is copied from there.
  const holds: string[] = [], old: string[] = [], unproven: string[] = [], since = new Set<string>()
  for (const { n, quote } of input.checked ?? []) {
    const c = offered.find((x) => x.n === n)
    if (c && keep.has(n)) continue
    const line = c && flat(quote).length > 2 ? c.text.split("\n").find((l) => flat(l).includes(flat(quote))) : undefined
    if (!c || !line) { unproven.push(quote); continue }
    const files = changedAfter(c), row = `${c.name} ${c.input}\n  -> ${line.trim().slice(0, 300)}`
    files.length ? (files.forEach((f) => since.add(f)), old.push(row)) : holds.push(row)
  }
  const copied = [...lines], cut = copied.length > MAX_LINES
  const learned = [none(input.learned) ? "" : input.learned, ...unproven].filter(Boolean).join("\n")
  const text = [
    `Notes to myself. I cleared the output of ${gone.length} of my older calls to save space. My changes to files are all still in this conversation, as I made them. If I need one of those outputs, I can repeat the call.`,
    copied.length ? `Lines I read, copied exactly:\n${copied.slice(0, MAX_LINES).join("\n")}${cut ? "\n(more lines were cut)" : ""}` : "",
    holds.length ? `Done and seen. No file changed since, so there is no need to run these again:\n${holds.join("\n")}` : "",
    old.length ? `Seen before I changed ${[...since].slice(0, 8).join(", ")}, so run these again before relying on them:\n${old.join("\n")}` : "",
    stale.size ? `I changed these files after reading them, so I read them again when I need exact lines:\n${[...stale].join("\n")}` : "",
    missing.length ? `Lines I wanted to keep but had not read:\n${missing.join("\n")}` : "",
    learned ? `What I concluded, without proof here (copied lines and results above win):\n${learned}` : "",
    none(input.still_open) ? "" : `Still open in the task:\n${input.still_open}`,
    none(input.not_checked) ? "" : `I rely on this but have not read it:\n${input.not_checked}`,
  ].filter(Boolean).join("\n\n")
  const removed = gone.reduce((n, c) => n + size(c.text), 0)
  return { text, gone, missing, lines: copied.length, holds: holds.length, old: old.length, unproven: unproven.length, stale: [...stale], removed, worth: size(text) < removed / 2 }
}

/** path:line places the model wrote in its own thoughts and answers: "a.c:10-20", "a.c:5,9", "a.c lines 3-7" */
export const cited = (said: string) =>
  [...new Set([...said.matchAll(/([\w./-]*\w\.\w+)(?::|,? lines? )(\d+(?:-\d+)?(?:,\s?\d+(?:-\d+)?)*)/g)].map((m) => `${m[1]}:${m[2]}`))]

type Numbered = Call & { n: number }
const label = (c: Call) => { const r = /^Read file (.+?), lines (\d+-\d+)/.exec(c.text); return r ? `read ${r[1]} ${r[2]}` : `${c.name} ${c.input}` }
const tail = (t: string, tokens: number) => (size(t) <= tokens ? t : "..." + t.slice(-Math.floor(tokens * 3.5)))
/** All that the question knows of the session: the task, what the model told the user on the way, and its latest thoughts. */
export function brief(entries: any[]): string {
  const users = entries.filter((m) => m.type === "user" && m.text).map((m) => m.text as string), parts = (type: string) => entries.flatMap((m) => (m.type === "assistant" ? m.content : [])).filter((p: any) => p.type === type && p.text?.trim()).map((p: any) => p.text.trim())
  const task = [...new Set([users[0], ...users.slice(-2)])].filter(Boolean).map((t) => (size(t!) > 800 ? t!.slice(0, 2800) + "..." : t))
  return `You are in the middle of this task:\n${task.join("\n\n")}\n\nWhat you told the user so far:\n${tail(parts("text").join("\n"), 1000) || "(nothing yet)"}\n\nYour latest thoughts:\n${tail(parts("reasoning").slice(-6).join("\n\n"), 1500) || "(none)"}`
}
/** What a file output is about, as the question does not show the output itself: the definitions in it. */
const holds = (c: Call) => {
  const names = [...index([c]).values()].flatMap((ls) => [...ls.values()].flatMap((t) => DEFS.map((d) => d.exec(t)?.[1]).find(Boolean) ?? []))
  return names.length ? `: ${[...new Set(names)].slice(0, 10).join(", ")}${names.length > 10 ? ", ..." : ""}` : ""
}
/** Pick mode: one closed question. The model only gives numbers, the code does the rest.
 * It goes out on its own, without the session: locking the tools changes the start of the request, so the whole session was read again at full price. */
export const pickText = (offered: Numbered[], about: string, why?: string) => `${about}

Now a housekeeping question, not part of the task. These older outputs will be shortened to save space:
${offered.map((c, i) => `${i + 1}. ${label(c)} (${size(c.text)} tokens)${c.name === "read" ? holds(c) : ""}`).join("\n")}

Pick the ones whose exact text you still need for the task, most needed first, at least 1 and at most ${PICK_MAX}. Anything else can be read again later. Answer with the numbers only, as {"keep": [numbers]}.${why ? `\nYour last answer could not be used: ${why}.` : ""}`
/** Puts the strict form on the plugin's own question and takes the session and the tools out. Any other request comes back as undefined and is left alone. */
// No tools: while they can be called, neither the cloud nor a local server sticks to the form.
export function pickBody(body: any, prompt: string, count: number): any {
  const last = body?.messages?.at(-1), text = typeof last?.content === "string" ? last.content : (last?.content ?? []).map((p: any) => p.text ?? "").join("")
  if (last?.role !== "user" || text !== prompt) return
  const keep = { type: "array", minItems: 1, maxItems: PICK_MAX, items: { type: "integer", enum: Array.from({ length: count }, (_, i) => i + 1) } }
  const { tools: _t, tool_choice: _c, parallel_tool_calls: _p, ...rest } = body
  return { ...rest, messages: [last], ["max_completion_tokens" in body ? "max_completion_tokens" : "max_tokens"]: 4000, reasoning_effort: "minimal",
    response_format: { type: "json_schema", json_schema: { name: "keep", strict: true, schema: { type: "object", additionalProperties: false, required: ["keep"], properties: { keep } } } } }
}
/** The outputs to keep whole. `why` says what was wrong with the answer, also when a part of it could be used. */
export function picked<T extends Numbered>(answer: string, offered: T[]): { keep: T[]; why?: string } {
  let nums: unknown
  // A bare "1, 2" is just as clear.
  try { nums = /^[\s\d,]*\d[\s\d,]*$/.test(answer) ? answer.match(/\d+/g)!.map(Number) : JSON.parse(answer).keep } catch {}
  if (!answer.trim()) return { keep: [], why: "it was empty" }
  if (!Array.isArray(nums)) return { keep: [], why: "it was not in the asked form" }
  if (!nums.length) return { keep: [], why: "it had no numbers" }
  const all = [...new Set(nums)], known = all.map((n) => (Number.isInteger(n) ? offered[(n as number) - 1] : undefined)).filter((c): c is T => !!c)
  let room = PICK_TOKENS
  const keep = known.slice(0, PICK_MAX).filter((c) => size(c.text) <= room && ((room -= size(c.text)), true))
  if (!known.length) return { keep, why: `it had no number from 1 to ${offered.length}` }
  if (!keep.length) return { keep, why: `everything it named is over the limit of ${PICK_TOKENS} tokens` }
  return { keep, why: known.length < all.length ? "some numbers are not on the list" : undefined }
}

/** Stub mode: no model involved. What stays in place of each old output, or nothing if the call is too small to bother.
 * `whole`: outputs that stay as they are, so their lines need no second copy. `saved`: the file that holds all a run printed. */
export function stubs(entries: any[], offered: Numbered[], whole: Call[] = [], saved: (c: Call) => string | undefined = (c) => c.saved) {
  const all = allCalls(entries), at = new Map(all.map((c, i) => [c.key, i]))
  const refs = cited(entries.flatMap((m) => (m.type === "assistant" ? m.content : [])).filter((p: any) => p.type === "text" || p.type === "reasoning").map((p: any) => p.text ?? "").join("\n"))
  const seen = new Set([...index(whole)].flatMap(([p, ls]) => [...ls.keys()].map((n) => `${p}:${n}`)))
  // Newest first: a line that was read twice is kept once, at its last reading.
  return [...offered].reverse().flatMap((c) => {
    const after = all.slice((at.get(c.key) ?? all.length) + 1).flatMap((x) => (x.changed ? [x.changed] : []))
    const ix = index([c]), stale = [...ix.keys()].filter((p) => after.some((f) => same(f, p)))
    stale.forEach((p) => ix.delete(p))
    const lines = new Map<string, string>()
    for (const [path, ls] of ix) for (const ref of refs) for (const l of resolve(ref, new Map([[path, ls]])) ?? []) {
      const n = l.slice(ref.indexOf(":") + 1).split(":")[0]!
      if (!seen.has(`${path}:${n}`) && lines.size < STUB_LINES) { seen.add(`${path}:${n}`); lines.set(`${path}:${n}`, ls.get(Number(n))!) }
    }
    const kept = c.name === "shell" ? c.text.trimEnd().split("\n").slice(-3).map((l) => l.slice(0, 200)) : [...lines].map(([k, t]) => `${k}: ${t}`)
    // Says how much was there: with nothing under it, nemo took the older wordings for an empty file or a broken tool.
    const body = c.text.trimEnd().split("\n").length - (/^Read file .+, lines \d+-\d+/.test(c.text) ? 1 : 0)
    const make = (file?: string) => [
      `[Removed to save space: ${c.name === "read" ? `${body} lines you already read. The file is not empty. Read it again if you need it` : `${body} lines of output you already read. ${file ? `All of it is saved in ${file}, read or grep it there if you need it` : "Repeat the call if you need it"}`}${stale.length ? `; you edited ${stale.slice(0, 3).join(", ")} after this call, your edit is further down` : ""}]`,
      kept.length ? `${c.name === "shell" ? "last lines" : "lines kept"}:\n${kept.join("\n")}` : "",
    ].filter(Boolean).join("\n")
    const worth = (t: string) => size(c.text) >= STUB_MIN && size(t) <= size(c.text) / 2
    // Look for the file only when the output really goes.
    const file = c.name === "shell" && c.ran && worth(make()) ? saved(c) : undefined, text = make(file)
    return !worth(text) ? [] : [{ n: c.n, key: c.key, stub: text, removed: size(c.text) - size(text), lines: lines.size }]
  }).reverse()
}

// What starts a definition: #define, a constant, a function or type with a keyword, a C function at the start of a line.
const DEFS = [
  /^\s*#\s*define\s+(\w+)/, /^\s*(?:(?:export|static|final|public|const|let|var)\s+)*([A-Z][A-Z0-9_]{2,})\s*(?::[^=]+)?=[^=]/,
  /^\s*(?:(?:export|default|async|static|pub|public|private|abstract)\s+)*(?:def|class|function\*?|interface|fn|func)\s+(\w+)/,
  /^\s*(?:typedef\s+)?(?:struct|enum|union)\s+(\w+)\s*\{?\s*$/, /^(?!return\b|else\b|typedef\b)[A-Za-z_][\w\s*]*?[\s*](\w+)\s*\([^;]*$/,
]
const indent = (t: string) => /^\s*/.exec(t)![0].length
/** The definition that starts at ls[i], as far as it was read. */
function block(ls: [number, string][], i: number): [number, string][] {
  const [, first] = ls[i]!, macro = /^\s*#/.test(first)
  if (!macro && (/;\s*$/.test(first) || DEFS[1]!.test(first) && !/[[({]\s*$/.test(first))) return [ls[i]!]
  let j = i
  while (j + 1 < ls.length && ls[j + 1]![0] === ls[j]![0] + 1) {
    const t = ls[j + 1]![1]
    if (macro) { if (!/\\\s*$/.test(ls[j]![1])) break; j++; continue }
    if (t.trim() && indent(t) <= indent(first)) {
      if (/^\s*[}\])]/.test(t)) { j++; if (/^\s*[\])].*[:{]\s*$/.test(t)) continue; break }
      if (!/^\s*(\{|#|\w+:\s*$)/.test(t)) break // an opening brace, a preprocessor line or a jump label is still part of it
    }
    j++
  }
  while (j > i && !ls[j]![1].trim()) j--
  return ls.slice(i, j + 1)
}
/** Names in the model's own words that look like code, newest step only. */
const named = (entries: any[]) => {
  const said = (entries.filter((m) => m.type === "assistant").at(-1)?.content ?? []).filter((p: any) => p.type === "text" || p.type === "reasoning").map((p: any) => p.text ?? "").join("\n")
  return new Set([...said.matchAll(/[A-Za-z_]\w{3,}(\()?/g)].filter((m) => m[1] || /_|\d|[a-z][A-Z]/.test(m[0])).map((m) => m[0].replace("(", "")))
}
const defined = (ls: [number, string][], name: string) =>
  ls.flatMap(([, t], i) => (t.includes(name) && DEFS.some((d) => d.exec(t)?.[1] === name) ? [block(ls, i)] : [])).filter((b) => !/\)[^{}]*;\s*$/.test(b.map(([, t]) => t).join("\n"))) // not a prototype
/** The model names something whose code was cleared: the way back. It does not have to ask, or notice that the text is gone.
 * `current` gives a file as it is now (undefined: cannot be read), so an edit since the read cannot make the lines wrong.
 * `skipped`: "unreadable", or "gone" (no such definition in the file any more). `far`: too big, so only its place is named. */
export function bringBack(entries: any[], drops: Drop[], backs: Back[], current: (path: string) => string | undefined): { back?: Back; far: string[]; skipped: { name: string; why: string }[] } {
  const names = named(entries), all = allCalls(entries), cleared = new Set(drops.flatMap((d) => d.calls.map((c) => c.key))), at = toolSteps(entries).at(-1)
  const skipped: { name: string; why: string }[] = [], far: string[] = [], ix = index(all.filter((c) => cleared.has(c.key) && c.name === "read"))
  if (!names.size || !ix.size || !at) return { far, skipped }
  const keys = new Set(all.map((c) => c.key)), active = backs.filter((b) => !b.gone && keys.has(b.at))
  const seen: [string, string][] = [
    ...[...index(all.filter((c) => !cleared.has(c.key)))].flatMap(([p, ls]) => [...ls.values()].map((t): [string, string] => [p, t])), ...active.flatMap((b) => b.lines),
    ...drops.flatMap((d) => [d.note, ...d.calls.map((c) => c.stub ?? "")]).flatMap((t) => [...t.matchAll(/^(\S+?):\d+: (.*)$/gm)].map((m): [string, string] => [m[1]!, m[2]!])),
  ]
  // By text, not by number: numbers move with every edit.
  const inView = (path: string, ls: [number, string][]) => {
    const have = new Set(seen.filter(([p]) => same(p, path)).map(([, t]) => t.trim())), real = ls.filter(([, t]) => t.trim())
    return real.filter(([, t]) => have.has(t.trim())).length >= real.length * 0.9
  }
  const todo: { name: string; path: string; ls: [number, string][]; text: string }[] = []
  for (const [path, m] of ix) {
    const old = [...m].sort((a, b) => a[0] - b[0]), hits = [...names].flatMap((n) => { const b = defined(old, n)[0]; return b ? [[n, b] as const] : [] })
    if (!hits.length) continue
    const file = current(path)?.split("\n").map((t, i): [number, string] => [i + 1, t.replace(/\r$/, "")])
    for (const [name, was] of hits) {
      if (!file) { skipped.push({ name, why: "unreadable" }); continue }
      const near = (b: [number, string][]) => Math.abs(b[0]![0] - was[0]![0]), ls = defined(file, name).sort((a, b) => near(a) - near(b))[0]
      if (!ls) { skipped.push({ name, why: "gone" }); continue }
      if (inView(path, ls)) continue
      // Said before the model trips over it: an older read, still in view, shows the same code under other numbers.
      const moved = defined(old, name).some((b) => b[0]![0] === ls[0]![0]) ? "" : `; this was line ${was[0]![0]} when you read it, the file was edited since`
      todo.push({ name, path, ls, text: `${path}, lines ${ls[0]![0]}-${ls.at(-1)![0]} (${name}${moved}):\n${ls.map(([n, t]) => `${n}: ${t}`).join("\n")}` })
    }
  }
  const got: typeof todo = [], place: string[] = []
  let room = BACK_TOKENS
  for (const b of todo.sort((x, y) => x.text.length - y.text.length)) {
    if (size(b.text) <= room) { room -= size(b.text); got.push(b) }
    else if (!active.some((a) => a.names.includes(b.name))) { far.push(b.name); place.push(`${b.name} is in ${b.path}, lines ${b.ls[0]![0]}-${b.ls.at(-1)![0]}. Too long to repeat here and you cannot see it now: read it again before you rely on it.`) }
  }
  if (!got.length && !place.length) return { far, skipped }
  got.sort((x, y) => (x.path === y.path ? x.ls[0]![0] - y.ls[0]![0] : x.path < y.path ? -1 : 1)) // reads like the files do
  return { back: { at: allCalls([at]).at(-1)!.key, names: [...got.map((b) => b.name), ...far], lines: got.flatMap((b) => b.ls.map(([, t]): [string, string] => [b.path, t])),
    text: `[Not part of the output above. You named code whose lines had been removed to save space. Here it is again, as it is in the file now:]\n${[...got.map((b) => b.text), ...place].join("\n\n")}` }, far, skipped }
}
const under = (r: any, text: string) =>
  r?.type === "content" && Array.isArray(r.value) ? { ...r, value: [...r.value, { type: "text", text }] }
  : { ...r, type: r?.type === "error" ? "error" : "text", value: `${typeof r?.value === "string" ? r.value : JSON.stringify(r?.value ?? "")}\n\n${text}` }

/** Swaps dropped calls for their note and strips word-for-word repeated thoughts. Never touches real user messages. */
export function apply(messages: any[], drops: Drop[], backs: Back[] = []): any[] {
  const hidden = new Map(drops.filter((d) => d.hide).flatMap((d) => d.calls.map((c) => [c.key, c.stub ?? HIDDEN] as const))), blank = new Map<string, string>()
  const extra = new Map(backs.filter((b) => !b.gone).map((b) => [b.at, b.text])), more = new Map<string, string>()
  drops = drops.filter((d) => !d.hide)
  const owner = new Map(drops.flatMap((d) => d.calls.map((c) => [c.key, d] as const)))
  const out: any[] = [], dead = new Set<string>(), noted = new Set<string>(), thoughts = new Set<string>()
  // A note goes where its last removed call was, so everything before the cut stays the same.
  const last = new Map<string, number>()
  messages.forEach((m, i) => { if (m.role === "assistant") for (const p of m.content) { const d = p.type === "tool-call" && owner.get(`${m.id}/${p.id}`); if (d) last.set(d.id, i) } })
  let due: Drop[] = [], own: any[] = []
  const say = () => { if (own.length) out.push({ role: "assistant", content: own }); own = [] }
  const flush = () => { for (const d of due) if (!noted.has(d.id)) { noted.add(d.id); own.push({ type: "text", text: d.note }) } due = [] }
  messages.forEach((m, i) => {
    if (m.role !== "tool") flush()
    if (m.role === "assistant") {
      const calls = m.content.filter((p: any) => p.type === "tool-call")
      for (const p of calls) { const t = hidden.get(`${m.id}/${p.id}`); t ? blank.set(p.id, t) : blank.delete(p.id) }
      for (const p of calls) { const t = extra.get(`${m.id}/${p.id}`); t ? more.set(p.id, t) : more.delete(p.id) }
      let hit = 0
      for (const p of calls) owner.has(`${m.id}/${p.id}`) ? (dead.add(p.id), hit++) : dead.delete(p.id)
      for (const d of drops) if (last.get(d.id) === i) due.push(d)
      if (hit && hit === calls.length) return
      const content = m.content.filter((p: any) => {
        if (p.type === "tool-call") return !dead.has(p.id)
        if (p.type !== "reasoning" || (p.text ?? "").length < 300) return true
        return thoughts.has(p.text) ? false : (thoughts.add(p.text), true)
      })
      if (!content.length) return
      out.push(own.length ? { ...m, content: [...own, ...content] } : content.length === m.content.length ? m : { ...m, content })
      own = []
      return
    }
    if (Array.isArray(m.content) && m.content.some((p: any) => p.type === "tool-result" && blank.has(p.id)))
      m = { ...m, content: m.content.map((p: any) => (p.type === "tool-result" && blank.has(p.id) ? { ...p, result: { type: "text", value: blank.get(p.id)! } } : p)) }
    if (Array.isArray(m.content) && m.content.some((p: any) => p.type === "tool-result" && more.has(p.id)))
      m = { ...m, content: m.content.map((p: any) => (p.type === "tool-result" && more.has(p.id) ? { ...p, result: under(p.result, more.get(p.id)!) } : p)) }
    if (m.role !== "tool") say()
    const content = Array.isArray(m.content) ? m.content.filter((p: any) => !(p.type === "tool-result" && dead.has(p.id))) : m.content
    if (content.length) out.push(content.length === m.content.length ? m : { ...m, content })
  })
  flush()
  say()
  return out
}
