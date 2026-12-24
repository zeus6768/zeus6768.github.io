import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { randomUUID, createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import YAML from "yaml";
import TOML from "@iarna/toml";
import { parse as csv } from "csv-parse/sync";
const exec = promisify(execFile);
const root = process.cwd(),
  state = path.join(root, ".local-editor");
const port = Number(process.env.PORT || 3000),
  origin = `http://127.0.0.1:${port}`;
const run = async (command, args, cwd = root) =>
  (
    await exec(command, args, { cwd, maxBuffer: 16 * 1024 * 1024 })
  ).stdout.trim();
const hash = (text) => createHash("sha256").update(text).digest("hex");
const fail = (message) => {
  throw new Error(message);
};
await fs.mkdir(state, { recursive: true });
// One server owns the local draft store and publishing journal.
let lock;
try {
  lock = await fs.open(path.join(state, "lock"), "wx");
  await lock.writeFile(String(process.pid));
} catch {
  fail(
    "로컬 편집기가 실행 중이거나 lock 파일이 남아 있습니다. 실행 중인 프로세스를 확인하세요.",
  );
}
process.on("exit", () => {});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await lock.close();
    await fs.unlink(path.join(state, "lock"));
    process.exit();
  });
const safe = async (relative) => {
  if (
    typeof relative !== "string" ||
    path.isAbsolute(relative) ||
    relative.split(/[\\/]/).includes("..")
  )
    fail("잘못된 경로");
  const full = path.resolve(root, relative);
  if (!full.startsWith(root + path.sep)) fail("잘못된 경로");
  let current = root;
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    try {
      if ((await fs.lstat(current)).isSymbolicLink())
        fail("심볼릭 링크를 사용할 수 없습니다.");
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  return full;
};
const atomic = async (file, value) => {
  const temp = file + "." + randomUUID();
  await fs.writeFile(temp, value);
  await fs.rename(temp, file);
};
const draftPath = (id) => {
  if (!/^[a-f0-9-]{36}$/.test(id)) fail("잘못된 초안 ID");
  return path.join(state, id + ".json");
};
const load = async (id) => JSON.parse(await fs.readFile(draftPath(id), "utf8"));
function parse(text) {
  const match = text.match(/^(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1\r?\n?/);
  if (!match)
    fail(
      "지원하는 front matter는 YAML과 TOML입니다. 원본 파일을 보존했습니다.",
    );
  const format = match[1],
    raw = match[2];
  const metadata = format === "---" ? YAML.parse(raw) : TOML.parse(raw);
  return { metadata, body: text.slice(match[0].length), format, raw };
}
function serialize(d, publish = false) {
  const values = { title: d.title, date: d.date, tags: d.tags };
  if (publish) {
    values.draft = false;
    if (!d.source) values.url = d.url;
  }
  if (d.format === "+++")
    return (
      "+++\n" +
      TOML.stringify({ ...TOML.parse(d.raw), ...values }) +
      "+++\n\n" +
      d.body
    );
  const doc = YAML.parseDocument(d.raw);
  for (const [key, value] of Object.entries(values)) doc.set(key, value);
  return "---\n" + doc.toString() + "---\n\n" + d.body;
}
const walk = async (dir, base = "") => {
  let result = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const relative = path.posix.join(base, entry.name);
    if (entry.isDirectory())
      result.push(...(await walk(path.join(dir, entry.name), relative)));
    else if (/\.md$/.test(relative) && !/(^|\/)_(index)\.md$/.test(relative))
      result.push(relative);
  }
  return result;
};
let journal;
try {
  journal = JSON.parse(await fs.readFile(path.join(state, "job.json"), "utf8"));
  if (journal.active) {
    journal.active = false;
    journal.message = "서버가 재시작되었습니다. 배포 상태를 확인하세요.";
  }
} catch {}
const persist = async () =>
  atomic(path.join(state, "job.json"), JSON.stringify(journal));
let busy = false;
const saving = new Set();
async function publish(id, remove) {
  if (
    busy ||
    journal?.active ||
    (journal?.pushed && journal.run?.status !== "completed")
  )
    fail("배포 작업이 진행 중입니다.");
  const d = await load(id);
  if (remove && !d.source) fail("공개 글만 삭제할 수 있습니다.");
  if (d.published) fail("이미 처리한 초안입니다. 글 목록에서 다시 여세요.");
  if (!remove && !d.title.trim()) fail("제목을 입력하세요.");
  busy = true;
  journal = {
    id: randomUUID(),
    active: true,
    message: "발행 준비 중",
    draft: id,
    remove,
  };
  await persist();
  const step = async (message) => {
    journal.message = message;
    await persist();
  };
  (async () => {
    let work;
    try {
      await step("Git 상태 확인 중");
      if ((await run("git", ["branch", "--show-current"])) !== "main")
        fail("main 브랜치에서 실행하세요.");
      if (await run("git", ["diff", "--cached", "--name-only"]))
        fail("스테이징된 변경을 먼저 정리하세요.");
      await run("git", ["fetch", "origin", "main"]);
      const head = await run("git", ["rev-parse", "HEAD"]);
      if (head !== (await run("git", ["rev-parse", "origin/main"])))
        fail("로컬 main과 원격 main을 먼저 동기화하세요.");
      if (d.source) {
        const file = await safe(d.source);
        if (hash(await fs.readFile(file, "utf8")) !== d.original)
          fail("원본 글이 변경되었습니다. 다시 열어주세요.");
        if (await run("git", ["status", "--porcelain", "--", d.source]))
          fail("대상 글에 별도 변경이 있습니다. 먼저 정리하세요.");
      }
      const slug = d.title
        .normalize("NFC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "");
      if (!d.source && !slug) fail("주소를 만들 수 있는 제목을 입력하세요.");
      d.url = d.source ? undefined : `/${slug}/`;
      const relative = d.source || `content/posts/${slug}.md`;
      if (!d.source) {
        try {
          await fs.access(await safe(relative));
          fail("동일한 파일이 있습니다.");
        } catch (e) {
          if (e.code !== "ENOENT") throw e;
        }
      }
      work = await fs.mkdtemp(path.join(os.tmpdir(), "blog-publish-"));
      await run("git", ["worktree", "add", "--detach", work, head]);
      if (remove) await fs.unlink(path.join(work, relative));
      else {
        let body = d.body;
        const images = [
          ...body.matchAll(/\/__images\/([a-f0-9-]+\.(?:png|jpg|webp|gif))/g),
        ].map((m) => m[1]);
        for (const name of new Set(images)) {
          await fs.mkdir(path.join(work, "static", "uploads"), {
            recursive: true,
          });
          await fs.copyFile(
            path.join(state, "images", name),
            path.join(work, "static", "uploads", name),
          );
          body = body.replaceAll("/__images/" + name, "/uploads/" + name);
        }
        await fs.mkdir(path.dirname(path.join(work, relative)), {
          recursive: true,
        });
        await fs.writeFile(
          path.join(work, relative),
          serialize({ ...d, body }, true),
        );
      }
      await step("Hugo 빌드와 주소 충돌 확인 중");
      await run("hugo", ["--minify", "--panicOnWarning"], work);
      // Hugo lists resolved permalinks including existing URL overrides.
      const listing = await run("hugo", ["list", "all"], work);
      const rows = csv(listing, { columns: true, skip_empty_lines: true });
      const seen = new Set();
      const canonical = (value) =>
        decodeURI(new URL(value, "https://local.invalid").pathname).replace(
          /\/$/,
          "",
        );
      for (const row of rows) {
        const urls = [row.permalink];
        if (row.path.endsWith(".md")) {
          const parsed = parse(
            await fs.readFile(path.join(work, row.path), "utf8"),
          );
          for (const alias of parsed.metadata.aliases || [])
            urls.push(new URL(alias, row.permalink).href);
        }
        for (const url of urls) {
          const key = canonical(url);
          if (seen.has(key)) fail("중복 글 주소 또는 별칭이 있습니다.");
          seen.add(key);
        }
      }
      await run("git", ["add", "--", relative], work);
      try {
        await fs.access(path.join(work, "static/uploads"));
        await run("git", ["add", "--", "static/uploads"], work);
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      await run(
        "git",
        ["commit", "-m", `${remove ? "Delete" : "Publish"} post: ${d.title}`],
        work,
      );
      journal.sha = await run("git", ["rev-parse", "HEAD"], work);
      journal.files = (
        await run(
          "git",
          [
            "-c",
            "core.quotepath=false",
            "diff-tree",
            "--no-commit-id",
            "--name-only",
            "-r",
            "HEAD",
          ],
          work,
        )
      ).split("\n");
      await persist();
      await step("main에 푸시 중");
      await run("git", ["push", "origin", "HEAD:main"], work);
      journal.pushed = true;
      await persist();
      // Update only files owned by this publication; unrelated local work is preserved.
      if ((await run("git", ["rev-parse", "HEAD"])) !== head)
        fail("푸시 완료. 로컬 HEAD가 변경되어 수동 동기화가 필요합니다.");
      for (const file of journal.files) {
        if (await run("git", ["status", "--porcelain", "--", file]))
          fail("푸시 완료. 로컬 변경이 있어 수동 동기화가 필요합니다.");
        if (
          file === d.source &&
          hash(await fs.readFile(await safe(file), "utf8")) !== d.original
        )
          fail("푸시 완료. 로컬 글에 새 변경이 있어 수동 동기화가 필요합니다.");
      }
      for (const file of journal.files) {
        const target = await safe(file);
        if (remove && file === relative) await fs.unlink(target);
        else {
          await fs.mkdir(path.dirname(target), { recursive: true });
          await fs.copyFile(path.join(work, file), target);
        }
      }
      await run("git", ["update-ref", "refs/heads/main", journal.sha, head]);
      await run("git", [
        "reset",
        "--quiet",
        journal.sha,
        "--",
        ...journal.files,
      ]);
      d.published = true;
      await atomic(draftPath(id), JSON.stringify(d));
      await step("GitHub Actions 배포 대기 중");
    } catch (e) {
      journal.error = e.message;
      journal.message = e.message;
    } finally {
      if (work)
        await run("git", ["worktree", "remove", "--force", work]).catch(
          () => {},
        );
      journal.active = false;
      busy = false;
      await persist();
    }
  })();
  return journal;
}
async function publishHome(data) {
  if (busy || journal?.active || (journal?.pushed && journal.run?.status !== "completed"))
    fail("배포 작업이 진행 중입니다.");
  const title = String(data.title || "").trim();
  const content = String(data.content || "").trim();
  const github = String(data.github || "").trim();
  if (!title) fail("제목을 입력하세요.");
  let url;
  try { url = new URL(github); } catch { fail("올바른 GitHub 주소를 입력하세요."); }
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.username || url.password)
    fail("https://github.com/으로 시작하는 주소를 입력하세요.");
  const original = await fs.readFile(path.join(root, "hugo.toml"), "utf8");
  if (hash(original) !== data.revision) fail("설정이 변경되었습니다. 다시 열어주세요.");
  if (await run("git", ["status", "--porcelain", "--", "hugo.toml"]))
    fail("hugo.toml에 저장되지 않은 Git 변경이 있습니다. 먼저 커밋하거나 정리하세요.");
  const config = TOML.parse(original);
  const icons = config.params?.socialIcons;
  const githubs = Array.isArray(icons) ? icons.filter(icon => icon.name?.toLowerCase() === "github") : [];
  if (githubs.length !== 1) fail("GitHub 링크 설정을 확인하세요.");
  const replaceSection = (text, section, field, value) => {
    const header = section.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = text.match(new RegExp(`(^[ \\t]*${header}[ \\t]*\\r?\\n)([\\s\\S]*?)(?=^[ \\t]*\\[|$(?![\\s\\S]))`, "m"));
    if (!match) fail("홈 소개 설정 형식을 확인하세요.");
    const key = new RegExp(`^([ \\t]*${field}[ \\t]*=[ \\t]*).*$`, "m");
    if (!key.test(match[2])) fail("홈 소개 설정 항목을 확인하세요.");
    return text.replace(match[0], match[1] + match[2].replace(key, (_, prefix) => prefix + JSON.stringify(value)));
  };
  let updated = replaceSection(original, "[params.homeInfoParams]", "Title", title);
  updated = replaceSection(updated, "[params.homeInfoParams]", "Content", content);
  const iconPattern = /(^[ \t]*\[\[params\.socialIcons\]\][ \t]*\r?\n)([\s\S]*?)(?=^[ \t]*\[|$(?![\s\S]))/gm;
  updated = updated.replace(iconPattern, (all, header, body) => {
    if (!/^\s*name\s*=\s*["']github["']\s*$/im.test(body)) return all;
    if (!/^\s*url\s*=.*$/im.test(body)) fail("GitHub 링크 설정을 확인하세요.");
    return header + body.replace(/^([ \t]*url[ \t]*=[ \t]*).*$/im, (_, prefix) => prefix + JSON.stringify(github));
  });
  TOML.parse(updated);
  if (updated === original) fail("변경된 내용이 없습니다.");
  busy = true;
  journal = { id: randomUUID(), active: true, message: "홈 소개 발행 준비 중", kind: "home" };
  await persist();
  const step = async message => { journal.message = message; await persist(); };
  (async () => {
    let work;
    try {
      await step("Git 상태 확인 중");
      if ((await run("git", ["branch", "--show-current"])) !== "main") fail("main 브랜치에서 실행하세요.");
      if (await run("git", ["diff", "--cached", "--name-only"])) fail("스테이징된 변경을 먼저 정리하세요.");
      await run("git", ["fetch", "origin", "main"]);
      const head = await run("git", ["rev-parse", "HEAD"]);
      if (head !== await run("git", ["rev-parse", "origin/main"])) fail("로컬 main과 원격 main을 먼저 동기화하세요.");
      if (hash(await fs.readFile(path.join(root, "hugo.toml"), "utf8")) !== data.revision || await run("git", ["status", "--porcelain", "--", "hugo.toml"]))
        fail("홈 설정이 변경되었습니다. 다시 열어주세요.");
      work = await fs.mkdtemp(path.join(os.tmpdir(), "blog-home-publish-"));
      await run("git", ["worktree", "add", "--detach", work, head]);
      await fs.writeFile(path.join(work, "hugo.toml"), updated);
      await step("Hugo 빌드 확인 중");
      await run("hugo", ["--minify", "--panicOnWarning"], work);
      await run("git", ["add", "--", "hugo.toml"], work);
      await run("git", ["commit", "-m", "Update home introduction"], work);
      journal.sha = await run("git", ["rev-parse", "HEAD"], work);
      journal.files = ["hugo.toml"];
      await persist();
      await step("main에 푸시 중");
      await run("git", ["push", "origin", "HEAD:main"], work);
      journal.pushed = true;
      await persist();
      if ((await run("git", ["rev-parse", "HEAD"])) !== head || hash(await fs.readFile(path.join(root, "hugo.toml"), "utf8")) !== data.revision || await run("git", ["status", "--porcelain", "--", "hugo.toml"]))
        fail("푸시 완료. 로컬 변경이 있어 수동 동기화가 필요합니다.");
      await fs.writeFile(path.join(root, "hugo.toml"), updated);
      await run("git", ["update-ref", "refs/heads/main", journal.sha, head]);
      await run("git", ["reset", "--quiet", journal.sha, "--", "hugo.toml"]);
      await run("hugo", ["-D", "--destination", path.join(state, "site"), "--baseURL", origin + "/"]);
      await step("GitHub Actions 배포 대기 중");
    } catch (e) { journal.error = e.message; journal.message = e.message; }
    finally {
      if (work) await run("git", ["worktree", "remove", "--force", work]).catch(() => {});
      journal.active = false; busy = false; await persist();
    }
  })();
  return journal;
}
const previewRoot = await fs.mkdtemp(path.join(os.tmpdir(), "blog-preview-"));
let previewQueue = Promise.resolve();
async function preview(d) {
  await fs.cp(path.join(root, "themes"), path.join(previewRoot, "themes"), {
    recursive: true,
  });
  await fs.copyFile(
    path.join(root, "hugo.toml"),
    path.join(previewRoot, "hugo.toml"),
  );
  await fs.mkdir(path.join(previewRoot, "content", "posts"), {
    recursive: true,
  });
  const rendered = serialize(
    { ...d, raw: d.raw || "{}", format: d.format || "---" },
    false,
  );
  const parsed = parse(rendered);
  parsed.metadata.url = "/posts/preview/";
  parsed.metadata.draft = false;
  await fs.writeFile(
    path.join(previewRoot, "content", "posts", "preview.md"),
    "---\n" + YAML.stringify(parsed.metadata) + "---\n" + parsed.body,
  );
  await run("hugo", ["-D", "--baseURL", origin + "/"], previewRoot);
  return fs.readFile(
    path.join(previewRoot, "public", "posts", "preview", "index.html"),
    "utf8",
  );
}
const site = path.join(state, "site");
await run("hugo", ["-D", "--destination", site, "--baseURL", origin + "/"]);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};
const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host;
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`)
      fail("허용되지 않은 Host");
    const origin = `http://${host}`;
    const url = new URL(req.url, origin),
      route = url.pathname;
    const send = (value, type = "application/json") => {
      res.setHeader("Content-Type", type);
      res.end(type === "application/json" ? JSON.stringify(value) : value);
    };
    let data;
    if (req.method === "POST") {
      if (req.headers.origin !== origin) fail("허용되지 않은 출처");
      let size = 0,
        parts = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 15 * 1024 * 1024) fail("요청 크기 초과");
        parts.push(chunk);
      }
      data = JSON.parse(Buffer.concat(parts));
    }
    if (route === "/api/home" && req.method === "GET") {
      const raw = await fs.readFile(path.join(root, "hugo.toml"), "utf8");
      const config = TOML.parse(raw);
      const github = config.params?.socialIcons?.find(icon => icon.name?.toLowerCase() === "github");
      return send({ title: config.params?.homeInfoParams?.Title || "", content: config.params?.homeInfoParams?.Content || "", github: github?.url || "", revision: hash(raw) });
    }
    if (route === "/api/home/publish" && req.method === "POST" && data)
      return send(await publishHome(data));
    if (route === "/api/list") {
      const posts = [];
      for (const relative of await walk(path.join(root, "content", "posts"))) {
        try {
          const source = "content/posts/" + relative;
          const p = parse(await fs.readFile(await safe(source), "utf8"));
          posts.push({ source, title: p.metadata.title });
        } catch {}
      }
      const drafts = [];
      for (const file of await fs.readdir(state)) {
        if (/^[a-f0-9-]{36}\.json$/.test(file)) {
          const d = JSON.parse(await fs.readFile(path.join(state, file)));
          if (!d.published && (d.source || d.title?.trim() || d.body?.trim() || d.tags?.length))
            drafts.push({ id: d.id, title: d.title });
        }
      }
      return send({ posts, drafts });
    }
    if (route === "/api/open" && data) {
      if (data.id) return send(await load(data.id));
      let d = {
        id: randomUUID(),
        revision: 0,
        title: "",
        date: new Date().toISOString(),
        tags: [],
        body: "",
        raw: "{}",
        format: "---",
      };
      if (data.source) {
        if (
          !data.source.startsWith("content/posts/") ||
          !data.source.endsWith(".md")
        )
          fail("잘못된 글 경로");
        const text = await fs.readFile(await safe(data.source), "utf8"),
          p = parse(text);
        d = {
          ...d,
          ...p,
          title: p.metadata.title || "",
          date: String(p.metadata.date || d.date),
          tags: p.metadata.tags || [],
          source: data.source,
          original: hash(text),
        };
      }
      await atomic(draftPath(d.id), JSON.stringify(d));
      return send(d);
    }
    if (route === "/api/save" && data) {
      if (saving.has(data.id)) fail("저장 중입니다. 다시 시도하세요.");
      saving.add(data.id);
      try {
        const old = await load(data.id);
        if (old.revision !== data.revision)
          fail(
            "다른 탭에서 수정했습니다. 입력을 복사한 뒤 초안을 다시 여세요.",
          );
        const d = {
          ...old,
          title: String(data.title),
          date: String(data.date),
          tags: data.tags.map(String),
          body: String(data.body),
          revision: old.revision + 1,
        };
        await atomic(draftPath(d.id), JSON.stringify(d));
        return send(d);
      } finally {
        saving.delete(data.id);
      }
    }
    if (route === "/api/preview" && data) {
      const task = previewQueue.then(() => preview(data));
      previewQueue = task.catch(() => {});
      return send(await task, "text/html; charset=utf-8");
    }
    if (route === "/api/image" && data) {
      const buffer = Buffer.from(data.content, "base64");
      if (buffer.length > 10 * 1024 * 1024) fail("파일당 최대 10MB");
      let ext;
      if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
        ext = "png";
      else if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255)
        ext = "jpg";
      else if (/^GIF8[79]a/.test(buffer.subarray(0, 6).toString())) ext = "gif";
      else if (
        buffer.subarray(0, 4).toString() === "RIFF" &&
        buffer.subarray(8, 12).toString() === "WEBP"
      )
        ext = "webp";
      else fail("PNG·JPEG·WebP·GIF만 지원합니다.");
      const name = randomUUID() + "." + ext;
      await fs.mkdir(path.join(state, "images"), { recursive: true });
      await fs.writeFile(path.join(state, "images", name), buffer);
      return send({ url: "/__images/" + name });
    }
    if (route === "/api/publish" && data)
      return send(await publish(data.id, !!data.remove));
    if (route === "/api/retry" && data) {
      if (
        !journal?.run?.databaseId ||
        journal.run.status !== "completed" ||
        journal.run.conclusion === "success"
      )
        fail("실패한 배포만 재시도할 수 있습니다.");
      await run("gh", ["run", "rerun", String(journal.run.databaseId)]);
      journal.run.status = "queued";
      await persist();
      return send(journal);
    }
    if (route === "/api/job") {
      if (journal?.pushed) {
        try {
          const runs = JSON.parse(
            await run("gh", [
              "run",
              "list",
              "--workflow",
              "hugo.yml",
              "--commit",
              journal.sha,
              "--json",
              "databaseId,status,conclusion,url",
              "--limit",
              "1",
            ]),
          );
          if (runs[0]) {
            journal.run = runs[0];
            journal.message =
              runs[0].status === "completed"
                ? runs[0].conclusion === "success"
                  ? "배포 완료"
                  : `배포 ${runs[0].conclusion}`
                : "GitHub Actions 배포 중";
            await persist();
          }
        } catch {
          journal.message =
            "배포 상태를 조회할 수 없습니다. GitHub Actions에서 확인하세요.";
        }
      }
      return send(journal || {});
    }
    if (route === "/__editor")
      return send(
        await fs.readFile(path.join(root, "editor", "index.html")),
        "text/html; charset=utf-8",
      );
    if (route.startsWith("/__images/")) {
      if (!/^\/__images\/[a-f0-9-]+\.(png|jpg|webp|gif)$/.test(route))
        fail("잘못된 이미지");
      return send(
        await fs.readFile(path.join(state, "images", path.basename(route))),
        types[path.extname(route)],
      );
    }
    await run("hugo", ["-D", "--destination", site, "--baseURL", origin + "/"]);
    const decoded = decodeURIComponent(route);
    if (decoded.split("/").includes("..")) fail("잘못된 경로");
    let file = path.join(site, decoded);
    if (!path.extname(file)) file = path.join(file, "index.html");
    const bytes = await fs.readFile(file);
    if (file.endsWith(".html")) {
      const pages = csv(await run("hugo", ["list", "all"]), {
        columns: true,
        skip_empty_lines: true,
      });
      const page = pages.find(
        (p) => decodeURI(new URL(p.permalink).pathname) === decoded,
      );
      const source = page?.path?.startsWith("content/posts/")
        ? page.path.slice("content/posts/".length)
        : undefined;
      const link =
        "/__editor" +
        (source
          ? "?source=" + encodeURIComponent("content/posts/" + source)
          : "");
      return send(
        bytes
          .toString()
          .replace(
            "</body>",
            (route === "/" ? (await fs.readFile(path.join(root, "editor", "draft-list.html"), "utf8")) + (await fs.readFile(path.join(root, "editor", "home-editor.html"), "utf8")) : "") +
            (await fs.readFile(path.join(root, "editor", "toolbar.html"), "utf8"))
              .replace("<!-- edit-link -->", source ? `<a href="${link}">수정 · 삭제</a>` : ""),
          ),
        "text/html; charset=utf-8",
      );
    }
    return send(bytes, types[path.extname(file)] || "application/octet-stream");
  } catch (e) {
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: e.message }));
  }
});
server.listen(port, "127.0.0.1", () => console.log(`블로그 편집기 ${origin}`));
