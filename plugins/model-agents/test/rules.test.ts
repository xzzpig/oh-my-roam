import test from "node:test";
import assert from "node:assert/strict";
import { compile, defaults, editPatch, renderer } from "../rules.ts";
test("full case insensitive AND, literal punctuation, unicode and first slash", () => {
  for (const bad of ["", "abc", "/x", "x/", "/"])
    assert.equal(compile(bad), undefined);
  const matches = compile("axon*-?/Org/GPT-6.3+[x]?")!;
  assert.ok(matches("AXON-1", "org/gpt-6.3+[x]😀"));
  for (const name of ["taxon-1", "axon-12"])
    assert.ok(!matches(name, "org/gpt-6.3+[x]x"));
  assert.ok(!matches("axon-1", "org/gpt-6X3+[x]x"));
  assert.ok(compile("*/*a**b*")!("Hub", "abaabb"));
  assert.ok(!compile("*/gpt")!("Hub", "gpt-6"));
});
test("depth before priority, id ties, no duplicates or stale text", () => {
  const render = renderer();
  const make = (id: string, depth = 0, priority = 100) => ({
    ...defaults,
    id,
    depth,
    priority,
    text: id,
  });
  const a = make("a"),
    b = make("b"),
    c = make("c", 0, 1),
    g = make("global", 3, 900);
  const rows = [
    b,
    c,
    a,
    g,
    a,
    { ...make("off"), enabled: false },
    make(""),
    make("child", 1),
    make("parent", 2),
  ];
  const expected =
    "# Model instructions\n\nglobal\n\nparent\n\nchild\n\nc\n\na\n\nb";
  assert.equal(render(rows, "x", "m"), expected);
  assert.equal(render(rows.reverse(), "x", "m"), expected);
  a.pattern = "*/other";
  assert.equal(render([a], "x", "m"), undefined);
  a.text = "**code**\n<test>& ";
  assert.equal(render([a], "x", "other"), "# Model instructions\n\n" + a.text);
  assert.equal(render([], "x", "other"), undefined);
});

test("reverting a switch and priority leaves only the text write after a concurrent disable", () => {
  const a = editPatch(defaults, {}, { enabled: false, priority: "300" });
  const b = editPatch(defaults, a, { enabled: true, priority: "100.0" });
  const patch = editPatch(defaults, b, { text: "new" });
  assert.deepEqual(patch, { text: "new" });
  assert.equal({ ...defaults, enabled: false, ...patch }.enabled, false);
});
