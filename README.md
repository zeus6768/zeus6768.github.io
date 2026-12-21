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
