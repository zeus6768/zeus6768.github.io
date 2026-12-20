# Jaewoo Blog

[Hugo](https://gohugo.io/)와 [PaperMod](https://github.com/adityatelange/hugo-PaperMod)를 사용하는 기술 블로그입니다.

## 로컬 실행

Hugo v0.172.4에서 빌드를 검증했습니다. 같은 버전을 설치한 뒤 저장소 루트에서 실행하세요.

```sh
hugo server -D
```

http://localhost:1313 에서 미리 볼 수 있습니다.

## 글 작성

```sh
hugo new content posts/my-first-post.md
```

`content/posts/`의 Markdown 파일을 편집하고 발행할 때 `draft: false`로 변경합니다.

## 빌드

```sh
hugo --minify
```

결과는 `public/`에 생성됩니다.

## 테마

PaperMod v8.0의 실행에 필요한 파일을 `themes/PaperMod/`에 포함했습니다. Hugo의 최신 템플릿 경로와 언어 설정에 맞춰 수정하고, 지원이 종료된 작성자 및 소셜 설정 참조를 제거했습니다. 파비콘은 기존 로고를 사용합니다. 별도의 서브모듈 초기화나 Hugo Modules 다운로드 없이 빌드할 수 있습니다. 원본 라이선스는 `themes/PaperMod/LICENSE`에 있습니다.

사이트 설정은 `hugo.toml`에서, 테마 커스터마이징은 루트의 `assets/css/extended/` 및 `layouts/`에서 관리할 수 있습니다.

## 배포

`main`에 푸시하거나 PR을 병합하면 [GitHub Actions](.github/workflows/hugo.yml)가 Hugo로 빌드한 `public/`을 GitHub Pages에 배포합니다. Actions 탭에서 수동으로 다시 실행할 수도 있습니다.
