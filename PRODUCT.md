# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

주 독자는 Jaewoo Shin의 프로젝트와 경험을 살펴보는 동료와 채용 담당자다. 블로그 소유자는 로컬 편집기에서 자신의 글을 작성하고 관리한다.

## Product Purpose

독자가 서로 다른 시기에 쓴 글을 읽으며 저자의 관심사가 어떻게 바뀌었고 무엇을 배워 왔는지 이해할 수 있도록 한다.

## Positioning

Jaewoo Blog는 저자 본인이 프로젝트를 진행하며 쌓은 경험을 날짜별로 기록하는 한국어 기술 블로그다. 독자는 같은 주제의 글을 시기별로 비교해 학습 과정을 따라갈 수 있다.

## Operating Context

공개 사이트는 Hugo와 PaperMod로 빌드하고 GitHub Actions를 통해 GitHub Pages에 배포한다. 현재 저자는 Markdown 파일을 편집하고 `hugo server -D`로 초안을 미리 볼 수 있다.

## Capabilities and Constraints

- 공개 블로그는 글 목록, 아카이브, 태그, 검색을 제공한다.
- 계획 중인 작성자 전용 로컬 편집기는 Hugo 콘텐츠 파일을 원본으로 사용한다. 저자는 공개 사이트와 같은 환경에서 글을 미리 보고 작성, 수정, 삭제할 수 있어야 한다.
- 초안과 초안용 첨부 파일은 로컬에만 보관한다. 발행 시 기존 배포 절차를 사용하고 실제 배포 결과를 저자에게 보여준다.

## Evidence on Hand

- `hugo.toml`에 사이트명, 저자, GitHub 프로필, 탐색 메뉴가 정의되어 있다.
- 초기화 시점에 `content/posts/`에는 목록용 `_index.md`만 있다.
- 로컬 편집기의 요구사항과 구현 계획은 각각 `.agents/requirements/local-web-editor.md`와 `.agents/plans/local-web-editor.md`에 있다.

## Product Principles

- 동료와 채용 담당자가 실제 프로젝트 경험을 글에서 확인할 수 있게 한다.
- 글의 날짜와 주제를 보존해 독자가 이전 기록과 이후 기록을 연결할 수 있게 한다.
- 저자가 로컬에서 초안을 다듬고 공개 시점을 직접 결정할 수 있게 한다.
