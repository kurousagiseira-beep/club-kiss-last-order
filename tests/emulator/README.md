# CLUB KISS 電子伝票 同時操作テスト
本番データを使用しない。テストは localhost:8088 の Firestore Emulator と
`demo-kiss-rules` プロジェクトに固定されている。
Firebase CLI、Java および Node.js が必要。
リポジトリの作業コピーで `npm install --no-save firebase @firebase/rules-unit-testing firebase-tools` を実行し、
別途ローカル用設定 `{"firestore":{"rules":"firestore.rules"},"emulators":{"firestore":{"port":8088},"ui":{"enabled":false}}}`
を `firebase.local.json` として保存して、以下を実行する（本番デプロイは不要）。

```sh
npx firebase emulators:exec --only firestore --project demo-kiss-rules --config firebase.local.json 'node tests/emulator/receipt-multidevice.mjs'
```

検証内容: 権限、伝票開始、別端末の同時注文、最新状態での安全な再試行、
二重登録防止（同一注文ID）、共有小計と入力者、数量訂正・取消、
LO受付済み警告、席移動、未対応の内勤依頼による終了制限、商品注文の確認・提供処理不要、
履歴、再入店時の伝票分離、管理者の伝票取消。
同時注文時の権限拒否の再試行は、伝票のリビジョンが進んだ場合のみ最大2回追加で実施。
同じ注文IDを使用し、価格・予算・LO・売切・卓移動を最新状態で再検証する。
