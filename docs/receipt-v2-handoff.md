# CLUB KISS 電子伝票 v2 — 社長・開発者向け引き継ぎ

## 目的と範囲
紙の伝票をスマートフォンへ置き換える。通常注文・LOは注文記録に統合し、担当・ヘルプ・内勤が同じ伝票を参照する。税・チャージ・指名料・会計確定・決済・売上計上は社長の会計システムの責務。表示金額は注文商品の税抜小計のみ。「会計依頼」は通知であり、会計処理や支払確定を行わない。

## UI
- スタッフ：卓選択、常時担当表示、同卓の共有明細、数量・単価・商品小計・提供状況、入力者・日時、通常注文／LO、確認画面、内勤への依頼。
- 内勤（管理者）：卓ごとの伝票開始・担当変更・終了、空卓への伝票移動、確認、提供数、数量訂正、商品取消（理由必須）、履歴。品目変更は取消＋正しい商品を新規注文。提供済の数量を下回る訂正は不可。
- 未確認／未提供／未対応依頼がある伝票は終了できない。取消済商品は元の内容を履歴に保持。
- 管理者の「伝票履歴」で終了伝票も閲覧可能。新規伝票の開始・席移動・終了・訂正／取消・提供操作は管理者のみ、担当変更はスタッフも可能。
- 共通スタッフアカウントを使用しているため、スタッフ名は選択した表示名であり個人認証ではない。個人ごとの真正な操作記録が必要なら個別アカウントを導入する。

## データ契約（Firestore）
既存の collection/doc は削除・置換しない。新規 v2 伝票だけ厳密な receiptId に紐付く。営業日の開始は日本時間18:00。

| コレクション | 主なフィールド | 意味 |
| --- | --- | --- |
| club_kiss_table_assignments/{table} | receiptVersion=2, table, day, dayStart, owner, receiptId, state, openedAt, revision, updatedAt | 卓の現在の状態。open / closed / moved |
| club_kiss_receipts/{receiptId} | receiptVersion=2, receiptId, table, owner, day, dayStart, state, orderIds, revision, openedAt, updatedAt, closedAt | 伝票本体。open / closed、注文参照、移動でもIDは同じ |
| club_kiss_orders/{orderId} | 既存 table, staff, items, unitPrices, subtotal, orderKind, checked, requestKind, date, createdAt; v2 receiptId, receiptVersion, originalTable, day, dayStart, creatorUid, clientFingerprint, revision, served, deleted, updatedAt | 既存の注文・通知と互換。items は「商品 × 数量」の配列、unitPrices は注文時価格、served は品目別提供数。LOは last。依頼は requestKind を持ち金額集計対象外 |
| club_kiss_receipt_events/{eventId} | receiptId, day, dayStart, table, action, actorUid, actorName, createdAt; orderId, reason, before, after, from, to 等 | 追記専用の操作履歴。時刻はサーバー記録 |
| club_kiss_config/receipt_v2 | enabled: boolean | 安全な切替フラグ。初期は false または未作成 |

### 社長の会計システムが利用するデータ
- 伝票ID receiptId で取得。卓番号のみでは再利用・移動を区別できないためキーにしない。
- receipt.orderIds から orders を取得し、deleted=true または requestKind がある行を除外。伝票単位で各注文時価格・数量・subtotal を参照する。
- 同じ商品でも注文時の単価が異なれば別々に扱う。金額なしの従来データを0円とみなさない。
- 伝票終了は注文入力の終了であって精算完了ではない。会計側は別の会計IDと状態を持ち、伝票IDで関連付ける。
- v2は200注文／伝票を上限とする（席移動・終了時のトランザクションを抑制）。長時間営業等で上限を超える場合はサーバー側の分割処理を設計する。
- Firestoreのトランザクションで伝票・卓・注文・履歴をまとめて更新。注文送信時に同じ注文IDを再利用して重複登録を防止。revision と現行伝票を確認して stale クライアントを拒否。
- 写真指名・在庫・会計の別システムは自動変更しない。

## リリース手順（重要）
このアプリ更新では本番Firestoreのルール、データ、切替フラグを変更していない。旧注文モードで稼働継続。新規 v2 の同期・操作は receipt_v2.enabled=true と各購読・サーバー同期が成功した時だけ有効になる。**従来の shared-receipt-rules.fragment.txt は v1 用であり、そのまま適用しないこと。** 現在のルールを取得し、既存アプリの動作を維持して以下を併合・検証する。

1. 既存ルールをバックアップする。Firestore emulator または検証用プロジェクトで試す。
2. 設定ドキュメントの読み取り：認証済の店舗スタッフ／管理者。切替フラグの書込は管理者のみ。
3. staff は当日の注文一覧（createdAt >= 営業日開始、<翌日開始）、当日の receipts/events（dayStart == 営業日開始）および卓割当を読める。admin は全期間読み取り。新規注文IDの存在確認に必要な get（不存在、または同じ利用者の当日注文）を限定許可する。未認証・他アカウントはすべて拒否。
4. v2 有効化時、既存の orders の create/update 許可を必ず**分岐**させる（allow は OR 条件なので単純な追記では旧クライアントを拒否できない）。v2注文作成は current open receipt と source table の一致、creatorUid == request.auth.uid、createdAt == request.time、revision=1、receipt.orderIds の厳密な追加を getAfter() で確認。旧形式の新規注文を拒否。既存の従来注文の閲覧や必要な管理処理は維持する。外部システムからの注文作成も見直す。
5. v2 assignment と receipt は同一トランザクションで参照一致、revision 増加、updatedAt == request.time を検証。staff は担当変更と新規注文追加のための manifest 更新だけ。開始・終了・移動は admin のみ。終了・移動の全注文検証はサーバー側の信頼できる処理（Cloud Functions/社長のAPI等）で強化すること。200件のクロスドキュメント検証を Firestore Rules だけで安全に行うのは無理がある。
6. v2 order の訂正・取消・提供・確認・移動は admin のみ。該当する伝票が open、元の receiptId と creatorUid / createdAt が不変、revision増加、操作イベントが対応することを制限する。物理削除は禁止。すべての金額整合と商品マスター／言い値の認可はサーバーで検証する。
7. events は適切なロールの作成だけ許可し、actorUid==request.auth.uid, createdAt==request.time、イベント種別・フィールド・関連伝票検証を行う。更新・削除禁止。個人の本人性は共通ログインでは保証できない。
8. テスト店舗で2台の実機を使用し、同卓の同時注文・同時訂正・送信中の席移動・伝票終了・重複リトライ・日跨ぎ・権限エラーを確認した後に flag をオンにする。先に全端末を新版へ再読み込み。既存伝票の移行は営業開始前に実施、旧注文は履歴のまま保存し、混在させない。
9. 画面を開いている管理者への既存注文通知音は継続。アプリを閉じている時の自動プッシュ配信はサーバー側の設定が別途必要。

## 検証
Nodeでトランザクションのモックテスト（新規・役割・通常/LO・重複・訂正/取消・提供・席移動・終了・次の伝票）およびDOMモックのUIテストを実施。本番データは読み書きしておらず、Firestoreルールと実機2台でのエンドツーエンド検証は未実施。まず社長とデータ契約・権限ルールの設計を確認すること。


## 追加実装（2026-12-22）
来店情報・LO状態・販売停止・特別単価・予算・備考・提供完了時刻・営業終了チェック・CSV等の追加仕様と導入手順は [電子伝票導入案](receipt-rollout-proposal.md) を参照してください。従来のデータ契約にフィールドを追加し、会計計算との分離は維持しています。
