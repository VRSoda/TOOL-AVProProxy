# AVPro Proxy

**English** | [日本語](./README.ja.md) | [한국어](./README.ko.md)

A Cloudflare Worker that serves MP4 files from R2 to VRChat video players and redirects ordinary browser requests to a configured URL.

```text
VRChat player → Worker → R2 MP4
Browser → Worker → Redirect URL
```

## How it works

- `/tracks/<key>` maps to the R2 object `<key>.mp4`.
- Supported player User-Agents receive the video. All other User-Agents are redirected to the object's `redirect_url` custom metadata, or `FALLBACK_URL` when that metadata is absent.
- Single byte ranges such as `bytes=0-15`, `bytes=100-`, and `bytes=-16` return `206`. Unsatisfiable or unsupported ranges return `416`; missing video objects return `404` for player requests.
- Setting `ACCESS_TOKEN` requires `?t=<token>` on track requests. User-Agent routing alone is not authentication.
- `/` and `/health` check whether the Worker responds; they do not check R2 connectivity.

## Requirements

You need Node.js 22 or later, a Cloudflare account with Workers and R2, and an R2 bucket containing your MP4 files. Playback also depends on the player's supported codecs; H.264 video with AAC audio is a common compatible choice.

The default [wrangler.toml](./wrangler.toml) uses the Worker name `avpro-proxy` and your Cloudflare account's `workers.dev` subdomain. It does not bind a custom domain. You can change the Worker name if needed. Local R2 storage is separate from the deployed bucket.

Set `bucket_name` to your own R2 bucket name. Keep `binding = "BUCKET"` unchanged because the Worker uses that binding. Replace `your-r2-bucket` in both the configuration and the commands below with the same chosen name. Changing this setting does not create or rename a bucket.

```toml
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "your-r2-bucket"
```

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| BUCKET | Yes | R2 binding configured in `wrangler.toml` |
| FALLBACK_URL | Yes | Default browser redirect URL; use `.dev.vars` locally and `[vars]` in `wrangler.toml` for deployment |
| ACCESS_TOKEN | No | Shared token for track requests; unset or empty disables the token check |
| PREROLL_SECONDS | No | Reserved configuration; currently unused by the Worker |

The code's `env` object contains Worker bindings; it is not Node.js `process.env`. Copy [.dev.vars.example](./.dev.vars.example) to `.dev.vars` to configure the local redirect URL and optional token. Wrangler loads `.dev.vars` automatically. Keep real tokens out of source control. This project does not provide an `.env` loader.

Set your local browser redirect URL in `.dev.vars`:

```dotenv
FALLBACK_URL="https://example.com"
ACCESS_TOKEN=""
```

An object's `redirect_url` custom metadata takes priority over `FALLBACK_URL`. Player requests still receive MP4 data. For production, change `FALLBACK_URL` under `[vars]` in `wrangler.toml` and redeploy; changing `.dev.vars` alone does not update the live Worker.

## Run locally

The following commands use Windows PowerShell.

```powershell
git clone https://github.com/VRSoda/TOOL-AVProProxy.git
cd TOOL-AVProProxy
npm.cmd ci
Copy-Item .dev.vars.example .dev.vars
npm.cmd run typecheck
npm.cmd run dev
```

Prepare `sample.mp4`, then run the following commands from the project directory in another terminal. The bucket name must match `wrangler.toml`.

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4 --local
curl.exe -I -A "stagefright/1.2" http://localhost:8787/tracks/sample
```

Append `?t=<token>` to the URL if you set a nonempty token in `.dev.vars`. A browser request redirects instead of returning the video.

## Deploy

Create the R2 bucket in your own Cloudflare account before deploying. Skip the bucket creation command if the bucket already exists. Local `.dev.vars` values are not deployed. To enable the token check in production, set the Worker secret separately.

```powershell
npx.cmd wrangler login
npx.cmd wrangler r2 bucket create your-r2-bucket
npx.cmd wrangler secret put ACCESS_TOKEN
npm.cmd run deploy
```

Skip the secret command if you do not need the token check. The deployed URL uses `/tracks/<key>` without the `.mp4` extension. Use `npm.cmd run tail` to inspect Worker logs.

Wrangler prints your deployment URL, for example `https://avpro-proxy.<your-subdomain>.workers.dev`. Upload your video to the remote bucket separately; local uploads are not deployed.

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4
```

To use your own custom domain instead, add a route for a domain managed in your Cloudflare account:

```toml
[[routes]]
pattern = "video.example.com"
custom_domain = true
```

Replace `video.example.com` with your own domain before redeploying.

## Live example

Test URL: [Sodanen Home](https://media.sodanen.com/tracks/Sodanen_Home)

This is the maintainer's demo deployment. It is not configured as your deployment domain.

Opening this URL in a browser redirects to YouTube. In VRChat, enter the same URL in your video player.

Use the following PowerShell commands to check the browser redirect, player response, and the first 16 bytes of the video, in that order.

```powershell
curl.exe -I https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -I -A "stagefright/1.2" https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -sS -D - -o NUL -A "stagefright/1.2" -H "Range: bytes=0-15" https://media.sodanen.com/tracks/Sodanen_Home
```

Expected responses are `302`, `200` with `Content-Type: video/mp4`, and `206` with a `Content-Range` starting with `bytes 0-15/`.
