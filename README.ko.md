# AVPro Proxy

[English](./README.md) | [日本語](./README.ja.md) | **한국어**

R2의 MP4 파일을 VRChat 비디오 플레이어에 전달하고, 일반 브라우저 요청은 지정한 URL로 보내는 Cloudflare Worker예요.

```text
VRChat 플레이어 → Worker → R2 MP4
브라우저 → Worker → 리다이렉트 URL
```

## 동작

- `/tracks/<key>`는 R2의 `<key>.mp4` 객체에 대응해요.
- 지원하는 플레이어의 User-Agent에는 영상을 반환해요. 나머지 요청은 객체의 `redirect_url` 커스텀 메타데이터로 보내고, 이 값이 없으면 `FALLBACK_URL`을 사용해요.
- `bytes=0-15`, `bytes=100-`, `bytes=-16` 같은 단일 바이트 범위에는 `206`을 반환해요. 처리할 수 없거나 지원하지 않는 범위는 `416`, 플레이어가 요청한 영상이 없으면 `404`를 반환해요.
- `ACCESS_TOKEN`을 설정하면 영상 요청에 `?t=<token>`이 필요해요. User-Agent 분기만으로 사용자를 인증하지는 않아요.
- `/`와 `/health`는 Worker가 응답하는지 확인해요. R2 연결까지 검사하지는 않아요.

## 요구 사항

Node.js 22 이상, Workers와 R2를 사용할 수 있는 Cloudflare 계정, MP4 파일을 저장한 R2 버킷이 필요해요. 영상 재생은 플레이어의 코덱 지원에도 영향을 받아요. H.264 영상과 AAC 음성 조합이 널리 지원돼요.

기본 [wrangler.toml](./wrangler.toml)은 Worker 이름 `avpro-proxy`와 본인 Cloudflare 계정의 `workers.dev` 주소를 사용해요. 커스텀 도메인은 지정하지 않았어요. Worker 이름은 필요하면 바꿀 수 있어요. 로컬 R2 저장소는 운영 버킷과 별개예요.

`bucket_name`에 본인의 R2 버킷 이름을 넣어 주세요. 코드에서 참조하는 `binding = "BUCKET"`은 그대로 두면 돼요. 설정과 아래 명령의 `your-r2-bucket`을 모두 같은 버킷 이름으로 바꿔 주세요. 이 설정만으로 버킷이 생성되거나 이름이 바뀌지는 않아요.

```toml
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "your-r2-bucket"
```

## 환경변수

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| BUCKET | 예 | `wrangler.toml`에서 설정하는 R2 바인딩 |
| FALLBACK_URL | 예 | 기본 리다이렉트 URL. 로컬은 `.dev.vars`, 배포 시에는 `wrangler.toml`의 `[vars]`에서 설정해요 |
| ACCESS_TOKEN | 아니요 | 영상 요청에 사용하는 공통 토큰. 미설정 또는 빈 값이면 검사하지 않아요 |
| PREROLL_SECONDS | 아니요 | 예약된 설정이며 현재 Worker에서는 사용하지 않아요 |

코드의 `env`는 Worker 바인딩이며 Node.js의 `process.env`와는 달라요. [.dev.vars.example](./.dev.vars.example)을 `.dev.vars`로 복사해서 로컬 리다이렉트 URL과 선택적인 토큰을 설정해 주세요. Wrangler가 `.dev.vars`를 자동으로 읽어요. 실제 토큰은 커밋하지 마세요. 이 프로젝트에는 `.env`를 읽는 기능이 없어요.

로컬에서 브라우저로 접근할 때 이동할 주소는 `.dev.vars`에 설정해 주세요.

```dotenv
FALLBACK_URL="https://example.com"
ACCESS_TOKEN=""
```

객체의 `redirect_url` 커스텀 메타데이터가 있으면 `FALLBACK_URL`보다 우선 적용해요. 플레이어에 MP4를 전달하는 동작은 그대로예요. 운영 환경에서는 `wrangler.toml`의 `[vars]`에 있는 `FALLBACK_URL`을 바꾼 뒤 재배포해 주세요. `.dev.vars`만 바꾸면 운영 Worker에는 반영되지 않아요.

## 로컬 실행

아래 명령은 Windows PowerShell 기준이에요.

```powershell
git clone https://github.com/VRSoda/TOOL-AVProProxy.git
cd TOOL-AVProProxy
npm.cmd ci
Copy-Item .dev.vars.example .dev.vars
npm.cmd run typecheck
npm.cmd run dev
```

`sample.mp4`를 준비한 뒤, 다른 터미널에서 프로젝트 폴더로 이동해 아래 명령을 실행해 주세요. 버킷 이름은 `wrangler.toml`과 같아야 해요.

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4 --local
curl.exe -I -A "stagefright/1.2" http://localhost:8787/tracks/sample
```

`.dev.vars`에 빈 값이 아닌 토큰을 설정했다면 URL에 `?t=<token>`을 붙여 주세요. 브라우저로 접근하면 영상 대신 지정한 URL로 이동해요.

## 배포

배포 전에 본인 Cloudflare 계정에 R2 버킷을 만들어 주세요. 버킷이 이미 있다면 생성 명령은 건너뛰면 돼요. 로컬 `.dev.vars` 값은 배포되지 않아요. 운영 환경에서 토큰 검사를 사용하려면 Worker Secret을 별도로 설정해 주세요.

```powershell
npx.cmd wrangler login
npx.cmd wrangler r2 bucket create your-r2-bucket
npx.cmd wrangler secret put ACCESS_TOKEN
npm.cmd run deploy
```

토큰 검사가 필요 없다면 Secret 설정 명령은 건너뛰면 돼요. 배포 후에는 `.mp4` 확장자 없이 `/tracks/<key>`로 접근해 주세요. Worker 로그는 `npm.cmd run tail`로 확인해요.

Wrangler가 `https://avpro-proxy.<your-subdomain>.workers.dev` 같은 배포 주소를 출력해요. 영상은 운영 버킷에도 따로 업로드해 주세요. 로컬에 올린 파일은 배포되지 않아요.

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4
```

개인 도메인을 쓰려면 본인 Cloudflare 계정에서 관리하는 도메인의 라우트를 추가해 주세요.

```toml
[[routes]]
pattern = "video.example.com"
custom_domain = true
```

`video.example.com`을 본인 도메인으로 바꾼 뒤 재배포하면 돼요.

## 테스트 주소

테스트 URL: [Sodanen Home](https://media.sodanen.com/tracks/Sodanen_Home)

실제 VRChat에서 사용 중인 URL이에요. 비디오 플레이어에 입력해서 테스트해 보세요.

브라우저에서 열면 YouTube로 이동해요. VRChat에서는 같은 URL을 비디오 플레이어에 넣어 주세요.

아래 PowerShell 명령으로 브라우저 리다이렉트, 플레이어 응답, 영상의 처음 16바이트를 순서대로 확인할 수 있어요.

```powershell
curl.exe -I https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -I -A "stagefright/1.2" https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -sS -D - -o NUL -A "stagefright/1.2" -H "Range: bytes=0-15" https://media.sodanen.com/tracks/Sodanen_Home
```

기대 응답은 순서대로 `302`, `Content-Type: video/mp4`인 `200`, `Content-Range`가 `bytes 0-15/`로 시작하는 `206`이에요.
