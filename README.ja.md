# AVPro Proxy

[English](./README.md) | **日本語** | [한국어](./README.ko.md)

R2のMP4ファイルをVRChatの動画プレイヤーに配信し、通常のブラウザーからのアクセスは指定URLへ転送するCloudflare Workerです。

```text
VRChatプレイヤー → Worker → R2 MP4
ブラウザー → Worker → 転送先URL
```

## 動作

- `/tracks/<key>` はR2の `<key>.mp4` に対応します。
- 対応するプレイヤーのUser-Agentには動画を返します。それ以外はオブジェクトのカスタムメタデータ `redirect_url` へ転送し、未設定の場合は `FALLBACK_URL` を使います。
- `bytes=0-15`、`bytes=100-`、`bytes=-16` などの単一バイト範囲には `206` を返します。満たせない範囲や未対応の範囲は `416`、プレイヤーが要求した動画が存在しない場合は `404` を返します。
- `ACCESS_TOKEN` を設定すると、動画へのアクセスに `?t=<token>` が必要です。User-Agentによる振り分けだけでは認証になりません。
- `/` と `/health` はWorkerの応答を確認します。R2との接続は確認しません。

## 必要なもの

Node.js 22以降、WorkersとR2を利用できるCloudflareアカウント、MP4ファイルを保存したR2バケットが必要です。再生にはプレイヤー側のコーデック対応も必要です。H.264映像とAAC音声の組み合わせは広く対応しています。

既定の [wrangler.toml](./wrangler.toml) はWorker名 `avpro-proxy` と自分のCloudflareアカウントの `workers.dev` サブドメインを使います。カスタムドメインは設定していません。Worker名は必要に応じて変更できます。ローカルのR2ストレージは本番バケットとは別です。

`bucket_name` に自分のR2バケット名を設定してください。Workerが参照するため、`binding = "BUCKET"` は変更しないでください。設定と以下のコマンドにある `your-r2-bucket` を、同じバケット名に置き換えてください。この設定だけではバケットの作成や名前の変更は行いません。

```toml
[[r2_buckets]]
binding = "BUCKET"
bucket_name = "your-r2-bucket"
```

## 環境変数

| 変数 | 必須 | 説明 |
| --- | --- | --- |
| BUCKET | はい | `wrangler.toml` で設定するR2バインディング |
| FALLBACK_URL | はい | 既定の転送先URL。ローカルは `.dev.vars`、デプロイ時は `wrangler.toml` の `[vars]` で設定します |
| ACCESS_TOKEN | いいえ | 動画アクセス用の共通トークン。未設定または空の場合は検証しません |
| PREROLL_SECONDS | いいえ | 予約済みの設定。現在のWorkerでは使いません |

コードの `env` はWorkerのバインディングであり、Node.jsの `process.env` ではありません。[.dev.vars.example](./.dev.vars.example) を `.dev.vars` にコピーして、ローカルの転送先URLと任意のトークンを設定してください。Wranglerは `.dev.vars` を自動で読み込みます。実際のトークンはコミットしないでください。このプロジェクトに `.env` の読み込み機能はありません。

ローカルでブラウザーからアクセスしたときの転送先は `.dev.vars` で設定します。

```dotenv
FALLBACK_URL="https://example.com"
ACCESS_TOKEN=""
```

オブジェクトのカスタムメタデータ `redirect_url` があれば、`FALLBACK_URL` より優先します。プレイヤーへのMP4配信は変わりません。本番では `wrangler.toml` の `[vars]` にある `FALLBACK_URL` を変更して再デプロイしてください。`.dev.vars` だけを変更しても本番には反映されません。

## ローカルでの実行

以下はWindows PowerShellでのコマンドです。

```powershell
git clone https://github.com/VRSoda/TOOL-AVProProxy.git
cd TOOL-AVProProxy
npm.cmd ci
Copy-Item .dev.vars.example .dev.vars
npm.cmd run typecheck
npm.cmd run dev
```

`sample.mp4` を用意し、別のターミナルでプロジェクトのディレクトリから次のコマンドを実行してください。バケット名は `wrangler.toml` と一致させてください。

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4 --local
curl.exe -I -A "stagefright/1.2" http://localhost:8787/tracks/sample
```

`.dev.vars` に空でないトークンを設定した場合はURLに `?t=<token>` を付けてください。ブラウザーからのアクセスでは動画を返さず、指定URLへ転送します。

## デプロイ

デプロイ前に自分のCloudflareアカウントでR2バケットを作成してください。すでに存在する場合はバケット作成コマンドを省略してください。ローカルの `.dev.vars` はデプロイされません。本番でトークン検証を使う場合は、WorkerのSecretを別途設定してください。

```powershell
npx.cmd wrangler login
npx.cmd wrangler r2 bucket create your-r2-bucket
npx.cmd wrangler secret put ACCESS_TOKEN
npm.cmd run deploy
```

トークン検証が不要な場合はSecretの設定コマンドを省略してください。デプロイ後は `.mp4` 拡張子を付けずに `/tracks/<key>` へアクセスします。ログは `npm.cmd run tail` で確認できます。

Wranglerには `https://avpro-proxy.<your-subdomain>.workers.dev` のようなデプロイ先URLが表示されます。動画は本番バケットにもアップロードしてください。ローカルにアップロードしたファイルはデプロイされません。

```powershell
npx.cmd wrangler r2 object put your-r2-bucket/sample.mp4 --file=./sample.mp4
```

独自ドメインを使う場合は、自分のCloudflareアカウントで管理しているドメインのルートを追加してください。

```toml
[[routes]]
pattern = "video.example.com"
custom_domain = true
```

`video.example.com` を自分のドメインに置き換えてから再デプロイしてください。

## 動作確認用URL

テストURL: [Sodanen Home](https://media.sodanen.com/tracks/Sodanen_Home)

VRChatで実際に使用しているURLです。動画プレイヤーに入力して試してみてください。

ブラウザーで開くとYouTubeへ転送します。VRChatでは、同じURLを動画プレイヤーに入力してください。

以下のPowerShellコマンドで、ブラウザーの転送、プレイヤーへの応答、動画の先頭16バイトを順に確認できます。

```powershell
curl.exe -I https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -I -A "stagefright/1.2" https://media.sodanen.com/tracks/Sodanen_Home
curl.exe -sS -D - -o NUL -A "stagefright/1.2" -H "Range: bytes=0-15" https://media.sodanen.com/tracks/Sodanen_Home
```

期待する応答は順に `302`、`Content-Type: video/mp4` の `200`、`Content-Range` が `bytes 0-15/` で始まる `206` です。
