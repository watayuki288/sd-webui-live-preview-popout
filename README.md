# Stable Diffusion WebUI Live Preview Popout

AUTOMATIC1111 Stable Diffusion WebUI / Stable Diffusion WebUI Forge（reForgeを含む）の生成中ライブプレビューを、独立したブラウザウインドウへ表示するJavaScript拡張です。

WebUI右下の **Live Preview ↗** ボタンから別ウインドウを開き、次の情報を表示します。

- ライブプレビュー画像
- 進捗率
- ETA
- 生成状態
- 親WebUIとの接続状態

生成完了後も、最後に受信したプレビュー画像は別ウインドウに残ります。

## 対応環境

- AUTOMATIC1111 Stable Diffusion WebUI
- Stable Diffusion WebUI Forge / reForge/ ForgeNeo
- Chrome / Edge / Firefox

外部ライブラリ、Python側の追加処理、独自ポーリング、WebSocketは使用しません。WebUIが行う既存の `/internal/progress` 通信を読み取り専用で監視します。A1111系の `fetch` と、Forge / reForge系で使われる `XMLHttpRequest` の両方に対応し、通信から取得できない場合だけDOMを予備経路として参照します。

## インストール

### WebUIのExtensions画面から

1. **Extensions** → **Install from URL** を開きます。
2. **URL for extension's git repository** に次を入力します。

```text
https://github.com/watayuki288/sd-webui-live-preview-popout.git
```

3. **Install** を押します。
4. WebUIを再起動するか、**Installed** → **Apply and restart UI** を実行します。

### 手動インストール

このフォルダをWebUIの `extensions` ディレクトリへ配置します。

```text
stable-diffusion-webui/
└─ extensions/
   └─ sd-webui-live-preview-popout/
      ├─ javascript/
      │  └─ live-preview-popout.js
      ├─ README.md
      ├─ LICENSE
      └─ metadata.ini
```

配置後、WebUIを再起動するか、Extensions画面の **Reload UI** を実行してください。

## 使い方

1. WebUI右下の **Live Preview ↗** を押します。
2. ブラウザが確認を出した場合は、このWebUIサイトのポップアップを許可します。
3. 通常どおりtxt2imgまたはimg2imgで生成します。

別ウインドウで `Esc` を押すと閉じられます。`F` を押すと画像の `contain` / `cover` 表示を切り替えます。

別ウインドウが最小化・非表示状態から復帰した場合は、親WebUIへ最新状態を要求し、画像・進捗・ETAを強制的に再同期します。タスクバーのサムネイル表示だけでは、OSやブラウザが別ウインドウを復帰扱いにしない場合があります。

再同期時に進捗やETAが一時的に未取得のレスポンスだった場合は、直前に受信した有効な表示値を保持します。

## ライブプレビュー設定

WebUI側でライブプレビューが無効な場合、画像は表示されませんが、取得できる進捗率・ETA・状態は表示されます。画像が必要な場合は、WebUIのSettingsでライブプレビューを有効にし、必要に応じて **Apply settings** と **Reload UI** を実行してください。設定項目名はWebUIのバージョンにより異なることがあります。

## 制限事項

- 原則として、別ウインドウへ表示できるのは、ボタンがある親WebUIタブ自身が取得している進捗情報です。
- 別ブラウザ、別端末、または別のWebUIタブから開始され、親タブが進捗通信を行っていない生成は表示できない場合があります。
- WebUI本体のDOMや進捗レスポンス仕様が将来変更された場合、更新が必要になる可能性があります。
- ポップアップをブロックするブラウザ設定では別ウインドウを開けません。
- 完成画像ギャラリーや生成履歴を提供する拡張ではありません。

## 問題を報告する場合

次の情報があると原因を切り分けやすくなります。

- WebUIの種類（A1111 / Forge / reForge）とバージョン
- ブラウザ名とバージョン
- txt2img / img2imgなどの生成モード
- ライブプレビュー設定が有効かどうか
- ブラウザ開発者ツールのConsoleにある `[SD-LPP]` で始まる警告
- 再現手順

プロンプト、生成画像、Data URLなど、公開したくない情報は報告へ含めないでください。

## アンインストール

WebUIを終了し、`extensions/sd-webui-live-preview-popout` フォルダだけを削除してからWebUIを再起動してください。

## License

MIT License

---

## English

**Stable Diffusion WebUI Live Preview Popout** opens the current generation preview in a separate browser window. It displays the latest live-preview image, progress, ETA, generation status, and connection status while keeping the main WebUI fully usable.

Supported targets:

- AUTOMATIC1111 Stable Diffusion WebUI
- Stable Diffusion WebUI Forge / reForge
- Chrome, Edge, and Firefox

The extension is JavaScript-only. It adds no Python code, dependencies, WebSocket connection, or independent progress polling. It passively observes the WebUI's existing `/internal/progress` traffic and falls back to lightweight DOM observation when necessary.

Install it through **Extensions → Install from URL** using:

```text
https://github.com/watayuki288/sd-webui-live-preview-popout.git
```

Restart or reload the WebUI, allow popups for the WebUI origin, and click **Live Preview ↗** in the bottom-right corner.

See the Japanese sections above for detailed behavior, limitations, troubleshooting, and uninstall instructions.
