-- CLUB KISS SECOND: 管理者による代理卓立て
-- 会計済み・既存伝票・売上・勤怠データを変更しない。FIRSTには一切触れない。
-- SQL Editorで全体を一度に実行する。
BEGIN;
SET LOCAL lock_timeout = '10s';

DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.second_receipts'::regclass AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.second_receipts'::regclass
      AND tgname = 'second_validate_bill_trigger' AND tgenabled IN ('O','A')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.second_receipts'::regclass
      AND tgname = 'second_validate_timer_trigger' AND tgenabled IN ('O','A')
  ) OR to_regprocedure('public.second_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'SECONDの必要な設定を確認できません。変更していません';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.second_proxy_staff_list()
RETURNS TABLE(id uuid, name text)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF public.second_is_admin() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION '管理者専用機能です';
  END IF;
  RETURN QUERY
    SELECT p.id, p.name::text
    FROM public.profiles p
    WHERE p.active IS TRUE AND btrim(p.name) <> ''
    ORDER BY p.name, p.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.second_open_receipt_for_staff(
  p_table integer, p_owner uuid, p_guests integer,
  p_plan text, p_free_price bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  target_name text;
  new_bill jsonb;
  new_row public.second_receipts%ROWTYPE;
BEGIN
  IF actor IS NULL OR public.second_is_admin() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION '管理者のみ代理で卓を立てられます';
  END IF;
  IF p_table IS NULL OR p_table NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION '卓番号を確認してください';
  END IF;
  IF p_guests IS NULL OR p_guests NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION '人数を確認してください';
  END IF;
  IF p_plan IS NULL OR p_plan NOT IN ('normal','free') THEN
    RAISE EXCEPTION '料金プランを確認してください';
  END IF;
  IF p_plan = 'free' AND (p_free_price IS NULL OR p_free_price < 1
    OR p_free_price::numeric * p_guests > 9007199254740991) THEN
    RAISE EXCEPTION '飲み放題料金を確認してください';
  END IF;

  -- 既存のSECOND保存処理と同じロックで、二重卓立てを防止する。
  PERFORM pg_catalog.pg_advisory_xact_lock(6202512, 2);
  SELECT p.name INTO target_name
    FROM public.profiles p
    WHERE p.id = p_owner AND p.active IS TRUE AND btrim(p.name) <> ''
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION '担当者が見つからないか利用停止中です';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.second_receipts
    WHERE table_no = p_table AND status = 'open'
  ) THEN
    RAISE EXCEPTION '対象卓は使用中です';
  END IF;

  -- 伝票の担当は選択したスタッフ。操作者は別途ログに残す。
  new_bill := jsonb_build_object(
    'ownerId', p_owner, 'owner', target_name,
    'guests', p_guests, 'noms', 1,
    'plan', p_plan, 'items', '[]'::jsonb
  );
  IF p_plan = 'free' THEN
    new_bill := new_bill || jsonb_build_object(
      'freePrice', p_free_price,
      'started', floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint
    );
  END IF;

  INSERT INTO public.second_receipts(table_no, owner_id, bill)
    VALUES(p_table, p_owner, new_bill)
    RETURNING * INTO new_row;

  INSERT INTO public.second_receipt_logs(
    receipt_id, actor_id, action, before_data, after_data
  ) VALUES(new_row.id, actor, 'create', NULL, to_jsonb(new_row));

  RETURN to_jsonb(new_row);
END;
$function$;

REVOKE ALL ON FUNCTION public.second_proxy_staff_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.second_open_receipt_for_staff(integer,uuid,integer,text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.second_proxy_staff_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.second_open_receipt_for_staff(integer,uuid,integer,text,bigint) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'SECOND 管理者の代理卓立て 設定完了' AS result;
