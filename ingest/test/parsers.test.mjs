import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, splitCode } from '../src/lib/markdown.js';
import { javaApi } from '../src/lib/java-api.js';
import { SOURCES } from '../src/sources/index.js';

test('markdown splits at headings and gives the anchors the site uses', () => {
  const { pageTitle, sections } = parseMarkdown('---\ntitle: "Tuning"\n---\n# Tuning\nIntro.\n## Set `kV`, kA\nText with a [link](x).\n## Set kV, kA\nAgain.');
  assert.equal(pageTitle, 'Tuning');
  assert.deepEqual(sections.map((s) => s.anchor), ['', 'set-kv-ka', 'set-kv-ka-1']);
  assert.equal(sections[1].body, 'Text with a link.');
});

test('page markup is dropped but the text inside it and all code stay', () => {
  const { sections } = parseMarkdown("import A from '@site/a';\n# T\n<Note\n  type=\"x\">\nKeep me.\n</Note>\n:::warning\nCareful.\n:::\n```java\n# not a heading\nList<Motor> m;\n```\n<JavaCode label=\"Drive\">{`a < b`}</JavaCode>");
  const body = sections[0].body;
  for (const kept of ['Keep me.', 'Warning:', 'Careful.', '# not a heading', 'List<Motor> m;', 'a < b']) assert.ok(body.includes(kept), kept);
  for (const gone of ['import A', '<Note', 'type=', ':::']) assert.ok(!body.includes(gone), gone);
  assert.equal(sections.length, 1);
});

test('long code is cut at blank lines into closed fences without losing a line', () => {
  const code = Array.from({ length: 90 }, (_, i) => `line${i} ${'x'.repeat(60)}`).join('\n\n');
  const out = splitCode(code, 'java');
  assert.ok((out.match(/```java/g) || []).length > 1);
  assert.equal((out.match(/```/g) || []).length % 2, 0);
  assert.equal((out.match(/line\d+/g) || []).length, 90);
});

test('the API reference lists public members only, with their docs', () => {
  const [follower, mode] = javaApi(`package a.b;
/** Drives {@code paths}. */
public class Follower<T> extends Base {
    private final List<X> hidden = new ArrayList<>() {{ add(1); }};
    public final ConfigVar<Boolean> holdEnd = ConfigVar.of(true);
    /** Starts. @param p where; not { a brace */
    @Override public void follow(Path p) { if (x) { String s = "}"; } }
    void packagePrivate() {}
    public enum Mode { FOLLOW, HOLD; public boolean busy() { return true; } }
}`);
  assert.equal(follower.doc, 'Drives paths.');
  assert.deepEqual(follower.members.map((m) => m.signature), ['public final ConfigVar<Boolean> holdEnd', 'public void follow(Path p)']);
  assert.match(follower.members[1].doc, /Starts/);
  assert.equal(mode.name, 'Follower.Mode');
  assert.deepEqual(mode.members.map((m) => m.signature), ['FOLLOW, HOLD', 'public boolean busy()']);
});

test('every quotable source names an open licence and links to it', () => {
  for (const [id, { meta }] of Object.entries(SOURCES)) {
    assert.equal(meta.sourceId, id);
    if (!meta.canExcerpt) continue;
    assert.match(meta.license, /^(MIT|BSD|CC BY|Apache)/, id);
    assert.match(meta.licenseUrl, /^https:\/\//, id);
  }
});
