# Jaewoo Blog

A technical blog built with [Hugo](https://gohugo.io/) and [PaperMod](https://github.com/adityatelange/hugo-PaperMod).

## Run locally

The build has been verified with Hugo v0.172.4. Install the same version, then run the following command from the repository root:

```sh
hugo server -D
```

Preview the site at http://localhost:1313.

## Write a post

```sh
hugo new content posts/my-first-post.md
```

Edit the Markdown file in `content/posts/` and change `draft` to `false` when you are ready to publish.

## Build

```sh
hugo --minify
```

The output is generated in `public/`.

## Theme

The files needed to run PaperMod v8.0 are included in `themes/PaperMod/`. They have been updated for Hugo's current template paths and language settings, and references to unsupported author and social settings have been removed. The favicon uses the existing logo. The site can be built without initializing a submodule or downloading Hugo Modules. The original license is in `themes/PaperMod/LICENSE`.

Manage site settings in `hugo.toml` and theme customizations in `assets/css/extended/` and `layouts/` at the repository root.

## Deployment

When you push to `main` or merge a pull request, [GitHub Actions](.github/workflows/hugo.yml) builds the site with Hugo and deploys `public/` to GitHub Pages. You can also run the workflow manually from the Actions tab.

## Local web editor

Install Node.js 22 or newer, Hugo v0.172.4, Git, and the GitHub CLI (`gh`).

```sh
npm ci
gh auth login
npm start
```

Open http://127.0.0.1:3000 and select **글쓰기 · 임시저장**. The editor keeps Markdown and the Hugo preview side by side. It saves locally two seconds after typing stops. The **임시저장** button saves immediately. Select a saved draft to resume it after restarting.

Images support file selection, dropping, and pasting. PNG, JPEG, WebP, and GIF files up to 10MB each are supported. Drafts and their images live in the ignored `.local-editor/` directory. Back up this directory to preserve unpublished work.

**발행** creates a commit containing the post and attached images, pushes it to `main`, and displays GitHub Actions deployment progress. The post URL is generated from the title at first publication and remains fixed on subsequent edits. **글 삭제** asks for confirmation before publishing the deletion. Existing images are retained.

Publishing requires the local `main` to match `origin/main`, no staged changes, Git author configuration, and push plus Actions access through Git and `gh`. If the branches differ, synchronize them before publishing again. Publication uses an isolated Git worktree for its build and commit. Unrelated local changes remain in the working directory.

The progress screen links to the Actions run. A failed deployment can be rerun with **배포 재시도**. If pushing succeeded but synchronizing the local files failed, inspect the reported commit and preserve your local edits before synchronizing `main`. Restarting the editor restores the last deployment journal and checks its status again.

Stop with Ctrl+C. If the process was killed without cleanup, verify that it has stopped before removing `.local-editor/lock`. YAML and TOML front matter are supported. Other front matter formats must be converted before editing. TOML formatting may change when a post is published. Review source changes through Git as needed.

Run `npm run check` for syntax validation and `python3 editor/check_integration.py` for isolated publication integration checks. The integration check uses a temporary local Git remote and a simulated Actions response.
