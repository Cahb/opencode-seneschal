import { Plugin } from "@opencode/plugin"
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { allCalls, apply, askText, brief, bringBack, due, leaving, note, parse, size, pickBody, outdated, picked, pickText, staying, stubs, STUB_TOKENS, type Back, type Call, type Drop } from "./core"

const log = (o: any) => { if (process.env.SENESCHAL_LOG) appendFileSync(process.env.SENESCHAL_LOG, JSON.stringify({ t: Date.now(), ...o }) + "\n") }
// There is nothing to set up: installed = on, in the one mode below. The switches exist only so that test scripts can run older versions for comparison.
const MODE = process.env.SENESCHAL_MODE
const NOTES = MODE === "notes" // v3: the model writes notes. Known faults, see RESULTS.md
const HIDE = MODE === "hide" // baseline: blank old output, no notes
const PICK = !NOTES && !HIDE && MODE !== "stub" // the default: code shortens old output, the model says which outputs stay whole, by number only
const STUB = PICK || MODE === "stub" // the same without the question
const BLOCK = process.env.SENESCHAL_BLOCK === "1" // v3 only: wait for each note instead of writing it in the background
const MIN = Number(process.env.SENESCHAL_MIN) || (STUB ? STUB_TOKENS : undefined)
const WAIT = 4 // after an unusable answer, leave it alone for this many steps

// Adds no tools and no instructions, runs no commands. The model only sees shortened old output (stub, pick) or its own notes (v3),
// and cleared code again when it names it. For that the plugin reads files, but only ones the model has read in this session, and opencode's saved command output.
const current = (path: string) => { try { return readFileSync(path, "utf8") } catch { return undefined } }
const SHELL = join(process.env.XDG_DATA_HOME || join(homedir(), ".local/share"), "opencode/shell")
/** opencode saves what every shell command printed, but tells the model where only for long and background ones. Found by time and text. */
const savedFile = (c: Call): string | undefined => {
  if (c.saved && existsSync(c.saved)) return c.saved
  if (!c.time) return
  try {
    for (const dir of readdirSync(SHELL)) for (const f of readdirSync(join(SHELL, dir))) {
      const path = join(SHELL, dir, f), at = statSync(path).mtimeMs
      if (at < c.time[0] - 100 || at > c.time[1] + 100) continue
      const text = readFileSync(path, "utf8").trimEnd()
      if (text && c.text.startsWith(text)) return path // the result may add "Exit code: 1" below it
    }
  } catch {}
}
export default Plugin.define({
  id: "seneschal",
  async setup(ctx) {
    const drops = async (sid: string) => (await ctx.storage.scan({ prefix: `drop/${sid}/` })).entries.map((x: any) => x.value as Drop & { judged: string[]; next: number })
    const backs = async (sid: string) => (await ctx.storage.scan({ prefix: `back/${sid}/` })).entries.map((x: any) => x.value as Back)
    /** Lines that came back earlier leave together with a clean-up: it changes the text around them anyway, so it costs hardly any extra re-reading. */
    const retire = async (sid: string, old: Back[]) => {
      for (const b of old) await ctx.storage.set(`back/${sid}/${b.at}`, { ...b, gone: true, lines: [], text: "" } as any)
      if (old.length) log({ ev: "retire", names: old.flatMap((b) => b.names), tokens: old.reduce((n, b) => n + size(b.text), 0) })
    }
    const retryAt = new Map<string, number>(), busy = new Set<string>(), asking = new Map<string, { prompt: string; count: number; sent: boolean }>()

    for (const kind of ["context", "generate", "compaction"] as const)
      await ctx.session.hook(kind, async (e: any) => {
        const before = e.messages.length
        e.messages = apply(e.messages, await drops(e.sessionID), await backs(e.sessionID))
        log({ ev: "hook", kind, before, after: e.messages.length })
      })

    if (PICK) await ctx.session.hook("http.request", async (e: any) => {
      const q = e.kind === "generate" && asking.get(e.sessionID)
      if (!q) return
      const body = pickBody(await e.request.clone().json(), q.prompt, q.count)
      if (!body) return
      q.sent = true
      const headers = new Headers(e.request.headers)
      headers.delete("content-length")
      e.request = new Request(e.request.url, { method: "POST", headers, body: JSON.stringify(body) })
    })
    /** Which old outputs stay whole. A bad answer gets one repair try that says what was wrong. If that fails too, the session goes on
     * as in stub mode, but it counts as a failure of this plugin: logged as "fail", and the run scripts print it. */
    const choose = async <T extends Call & { n: number }>(sid: string, offered: T[], about: string): Promise<T[]> => {
      const whys: string[] = []
      for (const attempt of [1, 2]) {
        const t = Date.now(), prompt = pickText(offered, about, whys.at(-1))
        asking.set(sid, { prompt, count: offered.length, sent: false })
        const r: any = await ctx.session.generate({ sessionID: sid, prompt } as any).catch((err: unknown) => ({ err: String(err) }))
        const locked = asking.get(sid)!.sent, { keep, why } = r.err ? { keep: [] as T[], why: "the request failed" } : picked(r.text ?? "", offered)
        asking.delete(sid)
        log({ ev: "pick", attempt, why, locked, ms: Date.now() - t, tokens: r.tokens, err: r.err, text: (r.text ?? "").slice(0, 600), kept: keep.map((c) => `${c.name} ${c.input}`), keptTokens: keep.reduce((n, c) => n + size(c.text), 0) })
        if (!locked) log({ ev: "fail", what: "the strict form was not added to the question" })
        if (keep.length) return keep
        whys.push(why!)
      }
      log({ ev: "fail", what: "no usable pick", whys })
      return []
    }

    const tidy = async (sid: string) => {
      const es = [...(await ctx.session.context({ sessionID: sid } as any))] as any[], steps = es.filter((m) => m.type === "assistant").length
      if (steps < (retryAt.get(sid) ?? 0)) return
      const past = await drops(sid), shown = await backs(sid), gone = new Set(past.flatMap((d) => d.judged)), stay = STUB ? staying(es, gone) : [], calls = due(es, gone, MIN, undefined, shown, stay)
      if (!calls) return
      const old = outdated(es, shown)
      const from = Math.max(1, ...past.map((d) => d.next)), offered = calls.map((c, i) => ({ ...c, n: from + i })), t = Date.now()
      const before = offered.reduce((n, c) => n + size(c.text), 0)
      log({ ev: "ask", step: steps, calls: offered.length, tokens: before })
      const id = `d${String(from).padStart(5, "0")}`, judged = offered.map((c) => c.key), next = from + offered.length
      if (STUB) {
        // What stays whole is offered again next time, so it cannot pile up.
        const whole = PICK ? await choose(sid, offered, brief(es)) : [], keep = new Set(whole.map((c) => c.key))
        let found = 0, own = 0
        const file = (c: Call) => {
          const f = savedFile(c)
          if (f) return found++, f
          // A safeguard only: no file of opencode's matched, so the output is saved here. Counts as a failure of this plugin.
          const mine = join(tmpdir(), "opencode", "seneschal", sid, `${c.key.replace(/\W+/g, "-")}.txt`)
          mkdirSync(dirname(mine), { recursive: true }); writeFileSync(mine, c.text); own++
          log({ ev: "fail", what: "no saved output found for a run", input: c.input, time: c.time })
          return mine
        }
        const cut = stubs(es, offered.filter((c) => !keep.has(c.key)), whole, file)
        const out = leaving(es, stay, [...cut.map((c) => c.key), ...old.map((b) => b.at)]).map((c, i) => ({ ...c, n: next + i }))
        const s = [...cut, ...stubs(es, out, whole, file)], sum = (k: "removed" | "lines") => s.reduce((n, c) => n + c[k], 0)
        await ctx.storage.set(`drop/${sid}/${id}`, { id, note: "", hide: true, calls: s.map(({ n, key, stub }) => ({ n, key, stub })), judged: [...judged.filter((k) => !keep.has(k)), ...out.map((c) => c.key)], next: next + out.length } as any)
        await retire(sid, old)
        log({ ev: "stub", id, step: steps, ms: Date.now() - t, offered: offered.length, dropped: s.length, lines: sum("lines"), before, removed: sum("removed"), staying: stay.length - out.length, left: out.length, stayTokens: stay.reduce((n, c) => n + size(c.text), 0) - out.reduce((n, c) => n + size(c.text), 0), found, own })
        return
      }
      if (HIDE) {
        await ctx.storage.set(`drop/${sid}/${id}`, { id, note: "", hide: true, calls: offered.map(({ n, key }) => ({ n, key })), judged, next } as any)
        await retire(sid, old)
        log({ ev: "hide", id, step: steps, offered: offered.length, removed: before })
        return
      }
      const write = async () => {
        const r: any = await ctx.session.generate({ sessionID: sid, prompt: askText(offered) } as any)
        const input = parse(r.text ?? "")
        if (!input) { retryAt.set(sid, steps + WAIT); log({ ev: "unusable", step: steps, text: (r.text ?? "").slice(0, 600) }); return }
        const n = note(input, offered, allCalls(es))
        await ctx.storage.set(`drop/${sid}/${id}`, { id, note: n.text, calls: n.worth ? n.gone.map(({ n, key }) => ({ n, key })) : [], judged, next } as any)
        if (n.worth) await retire(sid, old)
        log({ ev: "tidy", id, step: steps, ms: Date.now() - t, tokens: r.tokens, offered: offered.length, dropped: n.gone.length, lines: n.lines, missing: n.missing, holds: n.holds, old: n.old, unproven: n.unproven, stale: n.stale,
          before, removed: n.removed, worth: n.worth, noteTokens: size(n.text), input, note: n.text })
      }
      return write
    }
    /** The way back: what the model just named and can no longer see. No model call, works in every mode. */
    const wayBack = async (sid: string) => {
      const past = await drops(sid)
      if (!past.length) return
      const es = [...(await ctx.session.context({ sessionID: sid } as any))] as any[], t = Date.now(), { back, far, skipped } = bringBack(es, past, await backs(sid), current)
      if (back) await ctx.storage.set(`back/${sid}/${back.at}`, back as any)
      if (back || skipped.length) log({ ev: "back", step: es.filter((m) => m.type === "assistant").length, ms: Date.now() - t, at: back?.at, names: back?.names, lines: back?.lines.length, tokens: back ? size(back.text) : 0, far, skipped })
    }
    // Never break the session over housekeeping.
    const failed = (sid: string) => (err: unknown) => { retryAt.set(sid, Infinity); log({ ev: "error", err: String(err) }) }
    await ctx.session.hook("experimental.step", async (e: any) => {
      const sid = e.sessionID
      if (!busy.has(sid)) {
        busy.add(sid)
        const write = await tidy(sid).catch(failed(sid))
        const job = Promise.resolve(write?.()).catch(failed(sid)).finally(() => busy.delete(sid))
        if (BLOCK || !write) await job
      }
      await wayBack(sid).catch((err: unknown) => log({ ev: "error", what: "way back", err: String(err) }))
    })
    log({ ev: "loaded" })
  },
})
