const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function startEditor({ rejectSave = false, search = "" } = {}) {
  const html = fs.readFileSync(require.resolve("./index.html"), "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  const elements = Object.fromEntries(ids.map((id) => [id, {
    value: "", textContent: "", hidden: false,
    replaceChildren() {}, append() {}, showModal() {}, close() {}, addEventListener() {}, hasAttribute() { return false; },
  }]));
  const calls = [];
  const location = { href: "/__editor", search };
  const draft = { id: "draft-1", revision: 0, title: "", body: "", tags: [], date: "2026-12-24" };
  let releaseSave;
  const saveGate = new Promise((resolve) => { releaseSave = resolve; });
  const fetch = async (url, options = {}) => {
    const data = options.body && JSON.parse(options.body);
    calls.push({ url, data });
    if (url === "/api/save") {
      await saveGate;
      return { ok: !rejectSave, json: async () => rejectSave ? { error: "저장 실패" } : { revision: 1 } };
    }
    const result = url === "/api/open" ? draft : url === "/api/list" ? { drafts: [], posts: [] } : {};
    return { ok: true, json: async () => result, text: async () => "" };
  };
  const context = {
    document: { getElementById: (id) => elements[id] || null, createElement: () => ({}), documentElement: { classList: { contains: () => true } } },
    location, URLSearchParams, fetch, setTimeout, clearTimeout, console, syncTheme() {},
    localStorage: { setItem(key, value) { this[key] = value; } },
  };
  vm.runInNewContext(script, context);
  return { elements, location, calls, releaseSave, context };
}

test("theme toggle stores the opposite preference and applies it", () => {
  const editor = startEditor();
  let applied = 0;
  editor.context.syncTheme = () => { applied++; };
  editor.elements['theme-toggle'].onclick();
  assert.equal(editor.context.localStorage['pref-theme'], 'light');
  editor.context.document.documentElement.classList.contains = () => false;
  editor.elements['theme-toggle'].onclick();
  assert.equal(editor.context.localStorage['pref-theme'], 'dark');
  assert.equal(applied, 2);
});

test("preview updates its document without navigating the iframe again", async () => {
  const editor = startEditor();
  await waitFor(() => editor.calls.some(({ url }) => url === "/api/preview"));
  let loads = 0;
  let children;
  const frame = editor.elements.preview;
  frame.hasAttribute = () => loads > 0;
  Object.defineProperty(frame, "srcdoc", { set() { loads++; }, configurable: true });
  const tags = {};
  let movedTags;
  let dark;
  frame.contentDocument = { body: { replaceChildren(...nodes) { children = nodes; }, classList: { toggle(name, value) { dark = value; } } }, importNode: node => node,
    querySelector(selector) { return selector === '.post-footer .post-tags' ? tags : { append(node) { movedTags = node; } }; } };
  frame.contentWindow = { scrollX: 0, scrollY: 23, scrollTo(x, y) { assert.equal(y, 23); } };
  editor.context.DOMParser = class { parseFromString(html) { return { body: { childNodes: [html] } }; } };
  vm.runInNewContext('previewReady = false; renderPreview("first"); previewReady = true; renderPreview("second")', editor.context);
  assert.equal(loads, 1);
  assert.deepEqual(children, ["second"]);
  assert.equal(movedTags, tags);
  assert.equal(dark, true);
  editor.context.document.documentElement.classList.contains = () => false;
  vm.runInNewContext('renderPreview("third")', editor.context);
  assert.equal(dark, false);
});

test("opens the draft selected on the home page", async () => {
  const editor = startEditor({ search: "?id=selected-draft" });
  await waitFor(() => editor.calls.some(({ url }) => url === "/api/preview"));
  assert.equal(editor.calls.find(({ url }) => url === "/api/open").data.id, "selected-draft");
});

async function waitFor(predicate) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("Timed out waiting for editor");
}

for (const rejectSave of [false, true]) {
  test(rejectSave ? "back keeps the editor open when saving fails" : "back saves the current draft before navigating", async () => {
    const editor = startEditor({ rejectSave });
    await waitFor(() => editor.calls.some(({ url }) => url === "/api/preview"));
    editor.elements.title.value = "새 제목";
    editor.elements.body.value = "작성 중인 본문";
    editor.elements.tags.value = "하나, 둘";
    const pending = editor.elements.back.onclick();
    await waitFor(() => editor.calls.some(({ url }) => url === "/api/save"));
    assert.equal(editor.location.href, "/__editor");
    const save = editor.calls.find(({ url }) => url === "/api/save").data;
    assert.equal(save.title, "새 제목");
    assert.equal(save.body, "작성 중인 본문");
    assert.deepEqual(save.tags, ["하나", "둘"]);
    assert.equal(save.date, "2026-12-24");
    editor.releaseSave();
    await pending;
    assert.equal(editor.location.href, rejectSave ? "/__editor" : "/");
    if (rejectSave) assert.equal(editor.elements.notice.textContent, "저장 실패");
  });
}
