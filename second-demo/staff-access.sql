-- CLUB KISS SECOND: 出勤中スタッフの全卓注文編集・伝票確認
-- 既存伝票、売上、勤怠データを変更・削除しません。
-- SECONDの既存の会計・修正・削除・担当設定の権限は維持します。
-- SQL Editorでファイル全体を一度に実行してください。
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $migration$
DECLARE
  source_body text;
  definition text;
  source_hash text;
  target regprocedure := 'public.second_save_receipt_v2(uuid,integer,jsonb,bigint,text)'::regprocedure;
  old_guard text := $old_guard$    IF NOT public.second_can_access(old_row.owner_id) THEN
      RAISE EXCEPTION 'Access denied';
    END IF;$old_guard$;
  new_guard text := $new_guard$    IF NOT public.second_can_access(old_row.owner_id) THEN
      -- 出勤中の他スタッフは使用中伝票の商品明細だけ変更できる。
      IF p_action IS DISTINCT FROM 'update'
        OR NOT public.second_can_access(actor)
        OR p_table IS DISTINCT FROM old_row.table_no
        OR (p_bill - 'items') IS DISTINCT FROM (old_row.bill - 'items') THEN
        RAISE EXCEPTION 'Access denied';
      END IF;
    END IF;$new_guard$;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.second_receipts'::regclass AND relrowsecurity
  ) THEN
    RAISE EXCEPTION 'SECONDのRLSを確認できません。処理を中止しました';
  END IF;
  SELECT prosrc INTO source_body FROM pg_catalog.pg_proc WHERE oid = target;
  source_hash := md5(regexp_replace(source_body, '[[:space:]]+', '', 'g'));
  IF source_hash = '34694eb60a8a34bc9f8180da5d7b4c97' THEN
    -- Already installed; policy can be reapplied safely.
    NULL;
  ELSIF source_hash = '11aca8e919b0cb20626c327c66089a87' THEN
    definition := replace(pg_get_functiondef(target), chr(13), '');
    IF length(definition) - length(replace(definition, old_guard, '')) <> length(old_guard) THEN
      RAISE EXCEPTION 'SECONDの権限設定が取得時と異なります。変更していません';
    END IF;
    EXECUTE replace(definition, old_guard, new_guard);
  ELSE
    RAISE EXCEPTION 'SECONDの保存処理が取得時と異なります。変更していません';
  END IF;
END;
$migration$;

-- 既存の担当卓・管理者向けポリシーは残したまま、使用中の伝票だけ閲覧対象に追加。
DROP POLICY IF EXISTS second_staff_read_open_receipts ON public.second_receipts;
CREATE POLICY second_staff_read_open_receipts
  ON public.second_receipts
  FOR SELECT TO authenticated
  USING (status = 'open' AND public.second_can_access(auth.uid()));

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'SECOND 全卓の注文編集・伝票確認 対応完了' AS result;
