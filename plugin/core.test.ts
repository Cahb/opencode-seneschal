import { expect, test } from "bun:test"
import { BACK_TOKENS, HIDDEN, bringBack, cited, outdated, size, stubs, pickBody, picked, pickText, allCalls, apply, due, note, parse, resolve, index, shellWrites, looks, staying, leaving, brief } from "./core"
const tool = (id: string, name: string, text: string, input: any = {}) => ({ type: "tool", id, name, state: { input, content: [{ type: "text", text }] } })
const step = (id: string, ...content: any[]) => ({ type: "assistant", id, content })
const read = "Read file src/a/b.c, lines 1-3\n1: #define A 100\n2: x\n3: case 4:"
const grep = "Found 1 matches\n/w/src/a/m.h:\n  Line 185: #define Z 200\n"

test("asks only when enough old output piled up, and spares the newest steps", () => {
  const big = "x".repeat(3500 * 8), es = [1, 2, 3, 4, 5].map((i) => step("m" + i, tool("c", "read", big)))
  expect(due(es, new Set())?.map((c) => c.key)).toEqual(["m1/c", "m2/c"])
  expect(due(es.slice(0, 4), new Set())).toBeUndefined()
  expect(due(es, new Set(["m1/c"]))).toBeUndefined()
  expect(due([...es, { type: "user", id: "u" }], new Set())?.length).toBe(2)
})
test("copies exact lines, forgives retyped code, does not match similar names", () => {
  const ix = index(allCalls([step("m", tool("1", "read", read), tool("2", "grep", grep))]))
  expect(resolve("a/b.c:1,3", ix)).toEqual(["a/b.c:1: #define A 100", "a/b.c:3: case 4:"])
  expect(resolve("/w/src/a/m.h:185: #define Z 999", ix)).toEqual(["/w/src/a/m.h:185: #define Z 200"])
  expect(resolve("b.c:9", ix)).toBeUndefined()
  expect(resolve("xb.c:1", ix)).toBeUndefined()
})
test("note reports references it could not find", () => {
  const offered = allCalls([step("m", tool("1", "read", read), tool("2", "grep", grep))]).map((c, i) => ({ ...c, n: i + 1 }))
  const r = note({ keep: [2], exact: ["b.c:1", "nope.c:7"], checked: [], learned: "L", still_open: "x.c:5 size mismatch", not_checked: "N" }, offered, [])
  expect(r.gone.map((c) => c.n)).toEqual([1])
  expect(r.missing).toEqual(["nope.c:7"])
  expect(r.text).toContain("b.c:1: #define A 100")
  expect(r.text).toContain("nope.c:7")
  expect(r.text).toContain("x.c:5 size mismatch")
})
test("does not copy lines that stay visible, and says when a swap is not worth it", () => {
  const calls = allCalls([step("m", tool("1", "read", read), tool("2", "read", "Read file big.c, lines 1-1\n1: " + "y".repeat(9000)))]).map((c, i) => ({ ...c, n: i + 1 }))
  const input = { keep: [1], exact: ["b.c:1"], checked: [], learned: "L", still_open: "O", not_checked: "N" }
  const r = note(input, calls, [])
  expect([r.lines, r.missing, r.worth]).toEqual([0, [], true])
  expect(note({ ...input, keep: [2] }, calls, []).worth).toBe(false)
})
test("reads the six headings, and refuses an incomplete reply", () => {
  const a = parse("**KEEP:** 2, 5-7\nEXACT:\n- `a/b.c:1-2`\nnone of the rest\nCHECKED:\n- 12: `37 passed`\nnone\nLEARNED:\nx\nSTILL OPEN:\nb.c:5 size\nNOT CHECKED:\ny")!
  expect(a).toEqual({ keep: [2, 5, 6, 7], exact: ["a/b.c:1-2"], checked: [{ n: 12, quote: "37 passed" }], learned: "x", still_open: "b.c:5 size", not_checked: "y" })
  expect(parse("KEEP: none\nEXACT:\nLEARNED:\nx\nSTILL OPEN:\nnone")!.keep).toEqual([])
  expect(parse("KEEP: 1\nLEARNED: x")).toBeUndefined()
  expect(parse("")).toBeUndefined()
})
const A = (id: string, think: string, ...ids: string[]) => ({ role: "assistant", id, content: [...(think ? [{ type: "reasoning", text: think }] : []), ...ids.map((i) => ({ type: "tool-call", id: i }))] })
const T = (...ids: string[]) => ({ role: "tool", content: ids.map((i) => ({ type: "tool-result", id: i })) })
const U = (text: string) => ({ role: "user", content: [{ type: "text", text }] })
test("swaps single calls for the note, keeps the rest, survives reused ids", () => {
  const msgs = [U("hi"), A("m1", "", "c1", "c2"), T("c1"), T("c2"), A("m2", "", "c3"), T("c3"), A("m3", "", "c1"), T("c1")]
  const drops = [{ id: "d1", note: "N", calls: [{ n: 1, key: "m1/c1" }, { n: 3, key: "m2/c3" }] }]
  const N = { type: "text", text: "N" }, m3 = A("m3", "", "c1")
  const want = [U("hi"), A("m1", "", "c2"), T("c2"), { ...m3, content: [N, ...m3.content] }, T("c1")]
  expect(apply(msgs, drops)).toEqual(want)
  expect(apply(msgs, [])).toEqual(msgs)
  expect(apply(msgs.slice(0, 1), drops)).toEqual([U("hi")]) // reverted: no note left behind
  // partly dropped step: the note waits until all its results are out
  expect(apply(msgs.slice(0, 4), [{ id: "d1", note: "N", calls: [{ n: 1, key: "m1/c1" }] }])).toEqual([U("hi"), A("m1", "", "c2"), T("c2"), { role: "assistant", content: [N] }])
  // never two assistant messages in a row, also when the user speaks next
  expect(apply([...msgs.slice(0, 6), U("more")], drops).map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant", "user"])
})
test("a thought repeated word for word is sent once", () => {
  const long = "z".repeat(400), msgs = [A("m1", long, "a"), T("a"), A("m2", long, "b"), T("b"), A("m3", "short", "c"), T("c"), A("m4", "short", "d"), T("d")]
  expect(apply(msgs, [])).toEqual([A("m1", long, "a"), T("a"), A("m2", "", "b"), T("b"), ...msgs.slice(4)])
})
test("hide mode blanks the output and keeps the call", () => {
  const R = (i: string, value = "big") => ({ role: "tool", content: [{ type: "tool-result", id: i, result: { type: "text", value } }] })
  const msgs = [A("m1", "", "c1", "c2"), R("c1"), R("c2"), A("m2", "", "c1"), R("c1")]
  expect(apply(msgs, [{ id: "d", note: "", hide: true, calls: [{ n: 1, key: "m1/c1" }] }])).toEqual([msgs[0]!, R("c1", HIDDEN), ...msgs.slice(2)])
})
test("a small file the user named is never offered, a big one is", () => {
  const big = "x".repeat(3500 * 8), u = { type: "user", id: "u", text: "read HACKING.md first, then src/core.py. go" }
  const es = [u, step("m1", tool("a", "read", "rules", { path: "/w/HACKING.md" }), tool("b", "shell", "rules", { command: "cat HACKING.md" }), tool("c", "read", "x", { path: "/w/OTHER.md" })),
    ...[2, 3, 4, 5, 6].map((i) => step("m" + i, tool("c", "read", big, { path: "/w/src/core.py" })))]
  expect(due(es, new Set())?.map((c) => c.key)).toEqual(["m1/c", "m2/c", "m3/c"])
})
const ed = (id: string, path: string, status = "completed", name = "edit") => ({ type: "tool", id, name, state: { status, input: { path }, content: [{ type: "text", text: "ok" }] } })
const sh = (id: string, command: string, text = "") => tool(id, "shell", text, { command })
const num = (cs: any[]) => cs.map((c, i) => ({ ...c, n: i + 1 }))
const ans = (o: any) => ({ keep: [], exact: [], checked: [], learned: "L", still_open: "none", not_checked: "none", ...o })
test("own changes and pictures are never offered, failed edits are", () => {
  const big = "x".repeat(3500 * 30), pic = { type: "tool", id: "p", name: "read", state: { input: {}, content: [{ type: "media", data: "" }] } }
  const es = [step("m1", tool("r", "read", big), ed("1", "a.py"), ed("2", "a.py", "error"), ed("3", "b.py", "completed", "write"), sh("4", "sed -i s/a/b/ c.py"), sh("5", "pytest -q"), pic),
    ...[2, 3, 4].map((i) => step("m" + i, tool("c", "read", "x")))]
  expect(due(es, new Set())?.map((c) => c.key)).toEqual(["m1/r", "m1/2", "m1/5"])
})
test("tells shell commands that change files from those that do not", () => {
  for (const c of ["echo hi > a.txt", "cat x >> src/b.c", "sed -i 's/a/b/' c.py", "git checkout -- a.py", "rm old.c", "python3 - <<'P'\nopen('a.py','w').write(x)\nP", "cp /tmp/a src/a.c", "cat > src/n.py <<'E'\nx\nE", "node -e \"fs.writeFileSync('src/a.js', x)\"", 'echo "a" > "b.txt"']) expect([c, !!shellWrites(c)]).toEqual([c, true])
  for (const c of ["pytest -q 2>&1 | tail", "node vm.js > /tmp/out.log 2>&1", "rm -f /tmp/frame.bmp; node vm.js", "grep -n '=> x' a.ts", "ls 2>/dev/null", "awk '$1 > 3' a", "git diff --stat", "python - <<'P'\nprint('<p>ok</p>', 2 > x)\nP", "cat > /tmp/t.py <<'E'\nopen('a.py','r')\nE", "node -e 'a>>>b'", "cp a.c /tmp/a.c", "rm -rf src/__pycache__", "cd /tmp/x && ./a >out", "printf '<b>x</b>' > /tmp/a.html"]) expect([c, shellWrites(c)]).toEqual([c, undefined])
})
test("a result counts as done only if the quote is real and nothing changed since", () => {
  const t1 = sh("1", "pytest a", "== 37 passed in 2s =="), t2 = sh("3", "pytest b", "== 41 passed in 3s ==")
  const all = allCalls([step("m", t1, ed("2", "src/a.py"), t2)]), off = num([all[0], all[2]])
  const r = note(ans({ checked: [{ n: 1, quote: "37 passed" }, { n: 2, quote: "41  Passed" }, { n: 2, quote: "99 passed" }, { n: 7, quote: "made up" }] }), off, all)
  expect([r.holds, r.old, r.unproven]).toEqual([1, 1, 2])
  const [done, later] = [r.text.indexOf("no need to run"), r.text.indexOf("Seen before I changed src/a.py")]
  expect(r.text.indexOf("41 passed in 3s")).toBeGreaterThan(done)
  expect(r.text.indexOf("41 passed in 3s")).toBeLessThan(later)
  expect(r.text.indexOf("37 passed in 2s")).toBeGreaterThan(later)
  expect(r.text.indexOf("99 passed")).toBeGreaterThan(r.text.indexOf("without proof"))
})
test("lines of a file changed after reading are not copied", () => {
  const all = allCalls([step("m", tool("1", "read", read), ed("2", "/w/src/a/b.c"))]), r = note(ans({ exact: ["b.c:1"] }), num([all[0]]), all)
  expect([r.lines, r.missing, r.stale]).toEqual([0, [], ["src/a/b.c"]])
  expect(r.text).not.toContain("100")
  // read again after the change, then removed: current
  const again = allCalls([step("m", ed("2", "/w/src/a/b.c"), tool("3", "read", read))])
  expect(note(ans({ exact: ["b.c:1"] }), num([again[1]]), again).lines).toBe(1)
})
test("speaks as the model, and leaves out empty parts", () => {
  const all = allCalls([step("m", tool("1", "read", read))]), t = note(ans({ learned: "None." }), num(all), all).text
  expect(t).toStartWith("Notes to myself.")
  for (const w of ["harness", "not from the user", "none", "Still open", "without proof"]) expect(t).not.toContain(w)
})

const said = (id: string, text: string, ...c: any[]) => step(id, { type: "reasoning", text }, ...c)
const long = "Read file src/a/b.c, lines 1-200\n" + Array.from({ length: 200 }, (_, i) => `${i + 1}: line number ${i + 1}`).join("\n")
test("finds the places the model wrote down, and not times", () => {
  expect(cited("see a/b.c:10-20 and `b.c:5,9`, then x.h lines 3-7. at 12:30, v1.2 is out")).toEqual(["a/b.c:10-20", "b.c:5,9", "x.h:3-7"])
})
test("stub keeps cited lines word for word, says how to get the rest, and is no message of the model", () => {
  const es = [step("m1", tool("1", "read", long)), said("m2", "the cause is in b.c:12-13", tool("2", "shell", "x\n".repeat(900) + "== 37 passed ==", { command: "pytest" }), tool("3", "read", "short"))]
  const got = stubs(es, num(allCalls(es)))
  expect(got.map((c) => c.n)).toEqual([1, 2])
  expect(got[0]!.stub).toBe("[Removed to save space: 200 lines you already read. The file is not empty. Read it again if you need it]\nlines kept:\nsrc/a/b.c:12: line number 12\nsrc/a/b.c:13: line number 13")
  expect(got[1]!.stub).toStartWith("[Removed to save space: 901 lines of output you already read. Repeat the call if you need it]\nlast lines:")
  expect(got[1]!.stub).toEndWith("== 37 passed ==")
  const R = (i: string, value: string) => ({ role: "tool", content: [{ type: "tool-result", id: i, result: { type: "text", value } }] })
  const msgs = [A("m1", "", "1"), R("1", long), A("m2", "", "2"), R("2", "y")]
  expect(apply(msgs, [{ id: "d", note: "", hide: true, calls: [got[0]!] }])).toEqual([msgs[0]!, R("1", got[0]!.stub), ...msgs.slice(2)])
})
test("stub drops cited lines of a file that changed later, and keeps a line read twice only at its last reading", () => {
  const cite = said("m3", "b.c:12"), a = [step("m1", tool("1", "read", long)), step("m2", ed("2", "/w/src/a/b.c")), cite]
  const [s] = stubs(a, num(allCalls(a)))
  expect(s!.stub).toContain("you edited src/a/b.c after this call")
  expect(s!.stub).not.toContain("number 12")
  const b = [step("m1", tool("1", "read", long)), step("m2", tool("2", "read", long)), cite]
  expect(stubs(b, num(allCalls(b))).map((c) => c.lines)).toEqual([0, 1])
})

test("pick: only the plugin's own question gets the strict form", () => {
  const es = [step("m1", tool("1", "read", long), tool("2", "read", long))], q = num(allCalls(es)), p = pickText(q, "TASK")
  expect(p).toContain("1. read src/a/b.c 1-200 (")
  const b = pickBody({ model: "x", tools: [1], messages: [{ role: "user", content: p }] }, p, 2)
  expect([b.tools, b.response_format.json_schema.schema.properties.keep.items.enum, b.response_format.json_schema.schema.properties.keep.minItems]).toEqual([undefined, [1, 2], 1])
  expect(pickBody({ tools: [1], tool_choice: "auto", messages: [{ role: "system", content: "s" }, { role: "user", content: "the whole session" }, { role: "user", content: p }] }, p, 2).messages).toEqual([{ role: "user", content: p }]) // the session stays out
  expect(pickBody({ messages: [{ role: "user", content: [{ type: "text", text: p }] }] }, p, 2)).toBeDefined()
  expect(pickBody({ messages: [{ role: "user", content: "fix it" }] }, p, 2)).toBeUndefined()
  const m = { messages: [{ role: "user", content: p }], reasoning_effort: "high" }
  expect(pickBody(m, p, 2)).toMatchObject({ reasoning_effort: "minimal" })
  expect(pickBody({ ...m, max_completion_tokens: 9 }, p, 2)).toMatchObject({ max_completion_tokens: 4000 })
  expect(pickBody({ ...m, max_completion_tokens: 9 }, p, 2).max_tokens).toBeUndefined()
})
test("pick: bad, empty and too big answers do no harm", () => {
  const c = num([1, 2, 3].map((n) => ({ key: `k${n}`, name: "read", input: "", text: "x".repeat(n === 2 ? 60000 : 3500) })))
  const why = (a: string) => { const r = picked(a, c); return [r.keep.map((x) => x.n), r.why] }
  expect(why(" ")).toEqual([[], "it was empty"])
  for (const bad of ["keep 1", '{"keep":"1"}', "null"]) expect(why(bad)).toEqual([[], "it was not in the asked form"])
  expect(why('{"keep":[]}')).toEqual([[], "it had no numbers"])
  expect(why('{"keep":[9,0,-1,1.5]}')).toEqual([[], "it had no number from 1 to 3"])
  expect(why("2")[1]).toContain("over the limit")
  expect(why('{"keep":[1,9]}')).toEqual([[1], "some numbers are not on the list"])
  expect(why(" 3, 1\n")).toEqual([[3, 1], undefined])
  expect(why('{"keep":[3,2,3,1]}')).toEqual([[3, 1], undefined]) // 2 is over the limit
  expect(pickText(c, "", "it was empty")).toEndWith("could not be used: it was empty.")
})
test("pick: lines of an output that stays whole are not copied into a stub", () => {
  const es = [step("m1", tool("1", "read", long)), step("m2", tool("2", "read", long)), said("m3", "b.c:12")], [a, b] = num(allCalls(es))
  expect(stubs(es, [a!]).map((c) => c.lines)).toEqual([1])
  expect(stubs(es, [a!], [b!]).map((c) => c.lines)).toEqual([0])
})

test("shell writes: a quoted sed script is not taken for the file", () => {
  expect(shellWrites("sed -i 's/a b/c/' a/b.c")).toBe("a/b.c")
})

// The way back
const SRC = ["#include <x.h>", "static int h2_wake(struct connection *conn);", "", "#define RETRY_SEND 2", "static int h2_wake(struct connection *conn)", "{", "\tint ret = h2_process(conn);", "", "out:", "\treturn ret;", "}", "", "int other_one(void)", "{", "\treturn 1;", "}"]
const file = (ls: string[]) => ls.join("\n"), readOf = (ls: string[], path = "/w/a.c") => `Read file ${path}, lines 1-${ls.length}\n` + ls.map((l, i) => `${i + 1}: ${l}`).join("\n")
const gone = (...keys: string[]) => [{ id: "d", note: "", hide: true, calls: keys.map((key, n) => ({ n, key })) }]
const hunt = (think: string) => [step("m1", tool("r", "read", readOf(SRC))), step("m2", tool("g", "shell", "ok")), said("m3", think, tool("a", "shell", "x"), tool("b", "shell", "y"))]
test("way back: a cleared function or constant comes back when the model names it, whole and without its neighbours", () => {
  const { back } = bringBack(hunt("maybe h2_wake only schedules it, and RETRY_SEND is 1?"), gone("m1/r"), [], () => file(SRC))
  expect([back!.at, back!.names]).toEqual(["m3/b", ["RETRY_SEND", "h2_wake"]])
  expect(back!.text).toContain("/w/a.c, lines 4-4 (RETRY_SEND):\n4: #define RETRY_SEND 2")
  expect(back!.text).toContain("/w/a.c, lines 5-11 (h2_wake):\n5: static int h2_wake(struct connection *conn)\n6: {")
  expect(back!.text).toEndWith("10: \treturn ret;\n11: }")
})
test("way back: nothing comes back that was not cleared, not named, or is still in view", () => {
  const es = hunt("look at h2_wake"), none = (e: any[], d: any[], b: any[] = []) => expect(bringBack(e, d, b, () => file(SRC)).back).toBeUndefined()
  none(es, [])
  none(hunt("the connection should wake up"), gone("m1/r"))
  none([...es.slice(0, 2), step("m2b", tool("r", "read", readOf(SRC))), es[2]!], gone("m1/r")) // read again since
  const { back } = bringBack(es, gone("m1/r"), [], () => file(SRC))
  none([...es, said("m4", "so h2_wake again", tool("c", "shell", "z"))], gone("m1/r"), [back]) // came back a step ago
  expect(bringBack([...es, said("m4", "so h2_wake again", tool("c", "shell", "z"))], gone("m1/r"), [{ ...back!, gone: true }], () => file(SRC)).back!.at).toBe("m4/c") // and can return after a clean-up
})
test("way back: shows the file as it is now, never the old lines", () => {
  const now = ["// new line", ...SRC.map((l) => l.replace("h2_process(conn)", "0; fprintf(stderr, conn)"))], got = (f?: string) => bringBack(hunt("h2_wake"), gone("m1/r"), [], () => f)
  expect(got(file(now)).back!.text).toContain("8: \tint ret = 0; fprintf(stderr, conn);")
  expect(got(file(now)).back!.text).not.toContain("h2_process")
  expect(got(file(now)).back!.text).toContain("/w/a.c, lines 6-12 (h2_wake; this was line 5 when you read it, the file was edited since):")
  expect(got("int main(void) {}")).toEqual({ far: [], skipped: [{ name: "h2_wake", why: "gone" }] })
  expect(got(undefined)).toEqual({ far: [], skipped: [{ name: "h2_wake", why: "unreadable" }] })
})
test("way back: code that is too long gets its place named, once", () => {
  const big = ["int h2_wake(void)", "{", ...Array.from({ length: 900 }, (_, i) => `\tcall_number_${i}(some, arguments);`), "}"], es = [step("m1", tool("r", "read", readOf(big))), said("m2", "h2_wake?", tool("a", "shell", "x"))]
  const { back, far } = bringBack(es, gone("m1/r"), [], () => file(big))
  expect([far, back!.lines.length, back!.text.includes("h2_wake is in /w/a.c, lines 1-903.")]).toEqual([["h2_wake"], 0, true])
  expect(size(back!.text)).toBeLessThan(BACK_TOKENS / 10)
  expect(bringBack([...es, said("m3", "h2_wake", tool("a", "shell", "x"))], gone("m1/r"), [back!], () => file(big)).back).toBeUndefined()
})
test("way back: python and js too", () => {
  const py = ["class Tab:", "    def add_row(self, x):", "        if x:", "            return 1", "", "        return 2", "", "    def next_one(self):", "        pass"]
  const b = bringBack([step("m1", tool("r", "read", readOf(py, "/w/t.py"))), said("m2", "add_row", tool("a", "shell", "x"))], gone("m1/r"), [], () => file(py)).back!
  expect(b.text).toEndWith("(add_row):\n2:     def add_row(self, x):\n3:         if x:\n4:             return 1\n5: \n6:         return 2")
  const js = ["export async function loadAll(", "  a,", ") {", "  return a", "}", "const MAX_ROWS = 5", "x()"]
  const j = bringBack([step("m1", tool("r", "read", readOf(js, "/w/t.js"))), said("m2", "loadAll MAX_ROWS", tool("a", "shell", "x"))], gone("m1/r"), [], () => file(js)).back!
  expect(j.text).toContain("lines 1-5 (loadAll)")
  expect(j.text).toContain("lines 6-6 (MAX_ROWS)")
})
test("way back: the lines sit under the newest output, everything before stays the same, and a clean-up can take them out again", () => {
  const R = (i: string, value: any, type = "text") => ({ role: "tool", content: [{ type: "tool-result", id: i, result: { type, value } }] })
  const msgs = [A("m1", "", "c1"), R("c1", "one"), A("m2", "", "c1", "c2"), R("c1", "two"), R("c2", "three")], b = { at: "m2/c2", names: ["f"], lines: [], text: "BACK" } as any
  expect(apply(msgs, [], [b])).toEqual([...msgs.slice(0, 4), R("c2", "three\n\nBACK")])
  expect(apply(msgs, [], [{ ...b, gone: true }])).toEqual(msgs)
  expect(apply([msgs[2]!, R("c1", "two"), R("c2", [{ type: "text", text: "t" }], "content")], [], [b])[2]).toEqual(R("c2", [{ type: "text", text: "t" }, { type: "text", text: "BACK" }], "content"))
  expect(apply(msgs, [{ id: "d", note: "", hide: true, calls: [{ n: 1, key: "m2/c2", stub: "S" }] }], [b])[4]).toEqual(R("c2", "S\n\nBACK"))
})
test("way back: lines that came back count as old output, once they are no longer near the end", () => {
  const es = [1, 2, 3, 4, 5].map((i) => step("m" + i, tool("c", "shell", "x".repeat(3500 * 5)))), b = (at: string) => ({ at, names: ["f"], lines: [], text: "y".repeat(3500 * 6) }) as any
  expect(outdated(es, [b("m2/c"), b("m4/c"), { ...b("m1/c"), gone: true }]).map((x) => x.at)).toEqual(["m2/c"])
  expect(due(es, new Set())).toBeUndefined() // 10k of old output
  expect(due(es, new Set(), undefined, undefined, [b("m2/c")])?.length).toBe(2) // 16k with the lines that came back
  expect(due(es, new Set(), undefined, undefined, [b("m4/c")])).toBeUndefined()
})
test("way back: pieces of one file come in the order of the file", () => {
  const { back } = bringBack(hunt("other_one, h2_wake, RETRY_SEND"), gone("m1/r"), [], () => file(SRC))
  expect([...back!.text.matchAll(/lines (\d+)-/g)].map((m) => Number(m[1]))).toEqual([4, 5, 13])
  expect(back!.text).not.toContain("edited since")
})

test("runs and looks are told apart, and the unknown counts as a run", () => {
  for (const c of ["git log --oneline -- grid.c | head -30", "cd /src/x && git show ab12 -- a.c", "git -C sub diff", "grep -n 'a; rm b' a.c 2>/dev/null | wc -l", "sed -n '1,20p' a.c", "find . -name '*.c' 2>&1 | sort", "LC_ALL=C ls -la"]) expect([c, looks(c)]).toEqual([c, true])
  for (const c of ["gdb -batch -ex bt -p 12", "python3 hang.py ./tmux 40", "./haproxy -vv | grep TLS", "make -j2 && ls", "cat /tmp/opencode/trace.log", "tail -5 /w/data/opencode/shell/ab/sh_1.out", "find . -name x -exec sh y {} +", "ls $(cat list)", "python3 - <<'P'\nprint(1)\nP", "git bisect run ./t.sh", "frobnicate", ""]) expect([c, looks(c)]).toEqual([c, false])
})
const steps = (...cs: [string, string][]) => [...cs.map(([c, t], i) => step("r" + i, sh("c", c, t))), ...[7, 8, 9].map((i) => step("n" + i, tool("c", "shell", "new")))]
test("small output of a run is never offered, whatever the model thinks of it; looks and big output are", () => {
  const es = steps(["gdb -p 1", "#0 real cause\n".repeat(60)], ["git log", "x\n".repeat(9000)], ["make", "y\n".repeat(9000)]), stay = staying(es, new Set())
  expect(stay.map((c) => c.key)).toEqual(["r0/c"])
  expect(due(es, new Set(), 1000, 3, [], stay)!.map((c) => c.key)).toEqual(["r1/c", "r2/c"])
  expect(due(es, new Set(), 1000)!.length).toBe(3) // the other modes stay as they were
})
test("small runs above the limit leave oldest first, but never from text that would otherwise not be read again", () => {
  const es = steps(["git log", "x"], ...Array.from({ length: 9 }, (_, i): [string, string] => ["./t " + i, "z".repeat(3.5 * 1500)]), ["git show", "x"]), stay = staying(es, new Set()), out = (cut: string[]) => leaving(es, stay, cut).map((c) => c.key)
  expect(stay.length).toBe(9)
  expect(out(["r0/c"])).toEqual(["r1/c", "r2/c", "r3/c"])
  expect(out(["r10/c", "r4/c"])).toEqual(["r5/c", "r6/c", "r7/c"]) // r1 to r3 sit in front of the first change
  expect([out(["r10/c"]), out([])]).toEqual([[], []])
  expect(leaving(es, stay.slice(3), ["r0/c"])).toEqual([])
})
test("the question goes out on its own, so it tells the task, the way so far and what each file holds", () => {
  const es = [{ type: "user", text: "fix the hang" }, said("m1", "t".repeat(9000) + " h2_wake is it", tool("r", "read", readOf(SRC))), { type: "assistant", id: "m2", content: [{ type: "text", text: "I found the loop." }] }], b = brief(es)
  expect(b).toContain("fix the hang"); expect(b).toContain("I found the loop."); expect(b).toContain("h2_wake is it"); expect(size(b)).toBeLessThan(1700)
  expect(pickText(allCalls(es).map((c, i) => ({ ...c, n: i + 1 })), b)).toMatch(/1\. read .*tokens\): .*h2_wake/)
})
test("a big run leaves its last lines and the file that holds the rest; a look does not ask for a file", () => {
  const big = "line\n".repeat(3000) + "FAILED at 7", es = steps(["make check", big], ["git log", big]), asked: string[] = []
  const [run, look] = stubs(es, allCalls(es).slice(0, 2).map((c, i) => ({ ...c, n: i + 1 })), [], (c) => (asked.push(c.key), "/d/opencode/shell/a/sh_1.out"))
  expect(asked).toEqual(["r0/c"])
  expect(run!.stub).toContain("saved in /d/opencode/shell/a/sh_1.out, read or grep it there"); expect(run!.stub).toContain("FAILED at 7"); expect(run!.stub).not.toContain("Repeat the call")
  expect(look!.stub).toContain("Repeat the call")
})
test("the path opencode wrote into a long output is used", () => {
  const c = allCalls([step("m", sh("c", "make", "a\n[output truncated to preview; full output saved to /d/opencode/shell/ab/sh_2.out]"))])[0]!
  expect(c.saved).toBe("/d/opencode/shell/ab/sh_2.out")
})
