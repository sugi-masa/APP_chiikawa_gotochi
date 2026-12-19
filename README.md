# ご当地コレクター

ご当地グッズ（ちいかわ・ハチワレ・うさぎ）の所持状況を、47都道府県＋その他ごとに管理するアプリです。
地域選択は日本地図（タイル配置）／リストの切替式で、所持率に応じて地図の色が濃くなります。

## 開発

```bash
npm install
npm run dev      # 開発サーバ（http://localhost:3000）
npm run build    # 本番ビルド（dist/ へ出力）
npm run preview  # ビルド結果の確認
npm run lint     # TypeScript 型チェック
```

PWAアイコン（PNG）は `scripts/generate-icons.mjs` が Node 標準ライブラリだけで生成します。
`predev` / `prebuild` で自動実行されるため、生成PNGはリポジトリに含めていません。

## PWAとして使う

本番ビルドは外部CDNに依存せず、Service Worker によりオフラインでも起動できます。

1. `npm run build` した `dist/` を **HTTPS** で配信する（Service Worker の要件）。
   - 例: GitHub Pages、Cloudflare Pages、Netlify など。
   - このリポジトリは GitHub Pages で公開中です:
     https://sugi-masa.github.io/APP_chiikawa_gotochi/
     （main への push で自動ビルド＆デプロイ）
2. スマホのブラウザで開き、「ホーム画面に追加」／「アプリをインストール」を選ぶ。
   - インストール可能な環境では、ヘッダーにも「アプリをインストール」ボタンが出ます。

`base: './'` 設定のため、サブパス配信（GitHub Pages のプロジェクトサイト等）でもそのまま動きます。
Capacitor での Android アプリ化（`npm run cap:sync`）も従来どおり可能です。

## 公式情報について

都道府県を選ぶと、株式会社API 公式「ご当地 ちいかわ（主要取扱店舗）」の地域別ページへの
リンクが表示されます。モチーフや取扱店舗の最新情報はそちらで確認してください。

公式サイトでは画像等の無断転載・無断使用が禁止されているため、本アプリでは公式画像を
埋め込まず、モチーフ名（事実情報）と公式ページへのリンクのみを使っています。
アプリのアイコンも自作の抽象デザインです。

### 月次自動更新

公式のモチーフ一覧は、毎月1日に GitHub Actions
（`.github/workflows/sync-official.yml`）が自動で取得し、
`data/official-goods.json` を更新して再デプロイします。
アプリ起動時に公式一覧が手元の一覧へマージされ、新しいモチーフだけが追加されます
（既存アイテム・所持状態は保持。削除した公式アイテムは復活しません）。

手動で同期する場合は次を実行してください。

```bash
npm run sync:official   # scripts/sync-official.mjs
```

取得に失敗した場合や件数が極端に少ない場合は、既存データを上書きせず終了します。

## GitHub Gist 同期（端末間の所持データ同期）

所持データを非公開 GitHub Gist（`chiikawa-collection.json`）に保存し、
複数端末で同期できます。同期方式は last-write-wins（新しい方を採用）で、
変更時は自動でアップロード、起動時・画面復帰時に自動で取得します。

### 最初の手順

1. [トークン作成ページ](https://github.com/settings/tokens/new?scopes=gist&description=chiikawa-collector)
   で **gist 権限のみの classic トークン**を作成する
   （fine-grained トークンは Gist API 非対応のため使えません）。
2. アプリ右上の設定（歯車）→「GitHub Gist 同期」にトークンを貼り付けて
   「接続して同期」を押す。同期用 Gist が無ければ自動で作成されます。
3. 別の端末でも同じトークンを入力して接続すれば、同じ Gist が自動で
   見つかって同期されます。

初回接続時にクラウドと端末の両方に所持データがある場合は、
どちらを使うか確認ダイアログが出ます。トークンは端末の localStorage に
のみ保存され、リポジトリや Gist 本体には含まれません。
