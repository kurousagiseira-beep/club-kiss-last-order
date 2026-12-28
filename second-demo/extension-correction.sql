-- CLUB KISS SECOND：自動延長の取り消し（管理者専用）
-- マイグレーション実行時に既存伝票・売上・勤怠を更新しません。FIRSTは対象外です。
-- SQL Editorでこのファイル全体を一度に実行してください。
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE public.second_receipts IN SHARE ROW EXCLUSIVE MODE;

-- 取得済みのタイマー関数と照合し、異なる構成には適用しない。
-- 再実行時は既に適用された関数も許容する。
DO $guard$
DECLARE
  source text;
  close_source text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.second_receipts'::regclass AND relrowsecurity
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.second_receipts'::regclass
      AND tgfoid = to_regprocedure('public.second_validate_timer()')
      AND tgname = 'second_validate_timer_trigger' AND tgenabled IN ('O','A')
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'public.second_receipts'::regclass
      AND tgname = 'second_validate_bill_trigger' AND tgenabled IN ('O','A')
  ) OR to_regprocedure('public.second_is_admin()') IS NULL THEN
    RAISE EXCEPTION 'SECONDの必要な設定がありません。変更していません';
  END IF;
  SELECT md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) INTO source
    FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('public.second_validate_timer()');
  IF source IS DISTINCT FROM 'ee2e97998d755ca7666331d15b254e12'
    AND source IS DISTINCT FROM 'cd0cfe5ea1a6b7210a35362f2b2e61a1' THEN
    RAISE EXCEPTION 'SECONDタイマーの設定が取得時と異なります。変更していません';
  END IF;
  SELECT regexp_replace(prosrc, '[[:space:]]+', '', 'g') INTO close_source
    FROM pg_catalog.pg_proc WHERE oid = to_regprocedure('public.second_close_receipt_v2(uuid,bigint,text,text,bigint,bigint)');
  IF close_source IS NULL
     OR strpos(close_source, $check$(r.bill->>'stopped')::numeric$check$) = 0
     OR strpos(close_source, 'floor((end_ms-start_ms)/3600000)+1') = 0 THEN
    RAISE EXCEPTION 'SECONDの会計計算を確認できません。変更していません';
  END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.second_validate_timer()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
DECLARE
  now_ms bigint :=
    floor(extract(epoch FROM clock_timestamp()) * 1000);
BEGIN
  IF NEW.status <> 'open' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.bill->>'started' IS NOT NULL THEN

      IF NEW.bill->>'plan' IS DISTINCT FROM OLD.bill->>'plan'
        OR NEW.bill->>'guests' IS DISTINCT FROM OLD.bill->>'guests'
        OR NEW.bill->>'freePrice' IS DISTINCT FROM OLD.bill->>'freePrice'
      THEN
        RAISE EXCEPTION 'Active plan cannot be changed';
      END IF;

      NEW.bill := jsonb_set(
        NEW.bill, '{started}', OLD.bill->'started'
      );

      -- Only the dedicated administrator correction RPC may request a past billing cutoff.
      -- All other updates keep the standard server-timestamp and immutability behavior.
      IF pg_catalog.current_setting('club_kiss.second_extension_correction', true) = 'on' THEN
        IF public.second_is_admin() IS DISTINCT FROM TRUE
          OR OLD.status IS DISTINCT FROM 'open'
          OR OLD.bill->>'plan' IS DISTINCT FROM 'free'
          OR NEW.table_no IS DISTINCT FROM OLD.table_no
          OR NEW.owner_id IS DISTINCT FROM OLD.owner_id
          OR NEW.version IS DISTINCT FROM OLD.version + 1
          OR (NEW.bill - 'stopped') IS DISTINCT FROM (OLD.bill - 'stopped')
          OR jsonb_typeof(NEW.bill->'stopped') IS DISTINCT FROM 'number'
        THEN
          RAISE EXCEPTION '延長修正の権限または対象を確認してください';
        END IF;
        IF (NEW.bill->>'stopped')::bigint < (OLD.bill->>'started')::bigint
          OR (NEW.bill->>'stopped')::bigint >= coalesce((OLD.bill->>'stopped')::bigint, now_ms)
          OR mod((NEW.bill->>'stopped')::bigint - (OLD.bill->>'started')::bigint + 1, 3600000) <> 0
        THEN
          RAISE EXCEPTION '修正する延長回数が不正です';
        END IF;
        RETURN NEW;
      END IF;

      IF OLD.bill->>'stopped' IS NOT NULL THEN
        NEW.bill := jsonb_set(
          NEW.bill, '{stopped}', OLD.bill->'stopped'
        );
      ELSIF NEW.bill->>'stopped' IS NOT NULL THEN
        NEW.bill := jsonb_set(
          NEW.bill, '{stopped}', to_jsonb(now_ms)
        );
      END IF;

      RETURN NEW;
    END IF;
  END IF;

  IF NEW.bill->>'plan' = 'free' THEN

    IF coalesce(
      (NEW.bill->>'freePrice')::bigint, 0
    ) < 1 THEN
      RAISE EXCEPTION 'Invalid free plan price';
    END IF;

    NEW.bill := jsonb_set(
      NEW.bill, '{started}', to_jsonb(now_ms)
    );

    NEW.bill := NEW.bill - 'stopped';

  ELSE
    NEW.bill := NEW.bill - 'started' - 'stopped';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.second_correct_extension(
  p_id uuid, p_version bigint, p_previous_extensions integer, p_extensions integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  actor uuid := auth.uid();
  r public.second_receipts%ROWTYPE;
  result public.second_receipts%ROWTYPE;
  start_ms bigint;
  end_ms bigint;
  cutoff_ms bigint;
  previous_extensions bigint;
BEGIN
  IF actor IS NULL OR public.second_is_admin() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION '延長修正は管理者のみ可能です';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(6202512, 2);
  SELECT * INTO r FROM public.second_receipts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR r.status IS DISTINCT FROM 'open'
    OR r.bill->>'plan' IS DISTINCT FROM 'free'
    OR r.bill->>'started' IS NULL THEN
    RAISE EXCEPTION '使用中の飲み放題伝票のみ修正できます';
  END IF;
  IF p_version IS DISTINCT FROM r.version THEN
    RAISE EXCEPTION '伝票が更新されました。再読み込みしてください';
  END IF;
  start_ms := (r.bill->>'started')::bigint;
  end_ms := coalesce((r.bill->>'stopped')::bigint, floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint);
  IF start_ms <= 0 OR end_ms < start_ms THEN
    RAISE EXCEPTION '開始時刻を確認してください';
  END IF;
  previous_extensions := floor((end_ms - start_ms)::numeric / 3600000)::bigint;
  IF p_previous_extensions IS DISTINCT FROM previous_extensions THEN
    RAISE EXCEPTION '延長回数が変わりました。再読み込みして修正してください';
  END IF;
  IF p_extensions IS NULL OR p_extensions < 0 OR p_extensions >= previous_extensions THEN
    RAISE EXCEPTION '現在より少ない延長回数を指定してください';
  END IF;

  -- 例えば1回→0回は、初回1時間の最後の1ミリ秒に料金計算を固定する。
  -- 開始時刻は変更しない。以後、再読み込みしても自動延長されない。
  cutoff_ms := start_ms + (p_extensions::bigint + 1) * 3600000 - 1;
  PERFORM pg_catalog.set_config('club_kiss.second_extension_correction', 'on', true);
  UPDATE public.second_receipts
  SET bill = jsonb_set(bill, '{stopped}', to_jsonb(cutoff_ms)),
      version = version + 1,
      updated_at = now()
  WHERE id = p_id
  RETURNING * INTO result;
  PERFORM pg_catalog.set_config('club_kiss.second_extension_correction', 'off', true);
  IF (result.bill->>'stopped')::bigint IS DISTINCT FROM cutoff_ms
     OR (result.bill - 'stopped') IS DISTINCT FROM (r.bill - 'stopped') THEN
    RAISE EXCEPTION '延長修正を保存できません。変更していません';
  END IF;

  INSERT INTO public.second_receipt_logs(receipt_id, actor_id, action, before_data, after_data)
  VALUES (p_id, actor, 'update', to_jsonb(r),
    to_jsonb(result) || jsonb_build_object(
      'correction_reason', '誤自動延長の修正',
      'previous_extensions', previous_extensions,
      'corrected_extensions', p_extensions
    ));
  RETURN to_jsonb(result);
END;
$function$;

REVOKE ALL ON FUNCTION public.second_correct_extension(uuid,bigint,integer,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.second_correct_extension(uuid,bigint,integer,integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT 'SECOND 自動延長の修正 設定完了' AS result;
