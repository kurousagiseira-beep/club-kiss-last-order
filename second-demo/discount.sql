-- CLUB KISS SECOND: 本計割引（管理者専用）
-- FIRST・既存伝票・過去売上は変更しません。全体を一度に実行してください。
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE public.second_receipts IN SHARE ROW EXCLUSIVE MODE;
DO $guard$
DECLARE
  source_hash text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
    WHERE oid = 'public.second_receipts'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'SECONDのRLSが確認できません。変更していません';
  END IF;
  SELECT md5(regexp_replace(prosrc, '[[:space:]]+', '', 'g')) INTO source_hash
  FROM pg_catalog.pg_proc
  WHERE oid = to_regprocedure('public.second_close_receipt_v2(uuid,bigint,text,text,bigint,bigint)');
  IF source_hash IS DISTINCT FROM 'c0f115abb52910e111d3e575e68c6f10' THEN
    RAISE EXCEPTION 'SECONDの会計処理が取得済み設定と異なります。変更していません';
  END IF;
END;
$guard$;

ALTER TABLE public.second_receipts
  ADD COLUMN IF NOT EXISTS discount_amount bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_gross bigint;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
     WHERE conrelid='public.second_receipts'::regclass AND conname='second_receipts_discount_check') THEN
    ALTER TABLE public.second_receipts ADD CONSTRAINT second_receipts_discount_check
      CHECK ((discount_amount = 0 AND discount_gross IS NULL)
        OR (discount_amount > 0 AND discount_gross IS NOT NULL
            AND discount_gross >= discount_amount AND total IS NOT NULL AND total = discount_gross - discount_amount
            AND status IN ('closed', 'deleted')));
  END IF;
END;
$constraint$;

-- 復元時には前回の割引を引き継がない。再会計時に管理者が再入力する。
CREATE OR REPLACE FUNCTION public.second_reset_checkout_discount()
RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  IF OLD.status = 'closed' AND NEW.status = 'open' THEN
    NEW.discount_amount := 0;
    NEW.discount_gross := NULL;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS second_reset_checkout_discount_trigger ON public.second_receipts;
CREATE TRIGGER second_reset_checkout_discount_trigger
  BEFORE UPDATE ON public.second_receipts FOR EACH ROW
  EXECUTE FUNCTION public.second_reset_checkout_discount();

CREATE OR REPLACE FUNCTION public.second_close_receipt_discount(p_id uuid, p_version bigint, p_payment text, p_customer text, p_fee bigint, p_expected_total bigint, p_discount bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  r public.second_receipts%ROWTYPE;
  result public.second_receipts%ROWTYPE;
  item jsonb;
  items_total numeric := 0;
  base_total numeric := 0;
  fixed_total numeric := 0;
  gross_total bigint;
  final_total bigint;
  guests integer;
  noms integer;
  hours_count bigint;
  price bigint;
  qty bigint;
  start_ms numeric;
  end_ms numeric;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(6202512, 2);
      IF NOT EXISTS (
        SELECT 1
        FROM public.profiles
        WHERE id = auth.uid()
          AND admin = true
          AND active = true
      ) THEN
        RAISE EXCEPTION '管理者のみ会計確定できます';
      END IF;
  SELECT * INTO r
  FROM public.second_receipts
  WHERE id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found';
  END IF;

  IF NOT public.second_can_access(r.owner_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  IF r.status <> 'open' THEN
    RAISE EXCEPTION 'Already closed';
  END IF;

  IF p_version IS DISTINCT FROM r.version THEN
    RAISE EXCEPTION 'Version conflict';
  END IF;

  IF p_payment IS NULL OR
    p_payment NOT IN ('現金', 'カード', '未収')
  THEN
    RAISE EXCEPTION 'Invalid payment';
  END IF;

  IF p_fee IS NULL OR p_fee < 0 OR
    (p_payment <> 'カード' AND p_fee <> 0)
  THEN
    RAISE EXCEPTION 'Invalid fee';
  END IF;

  IF p_payment = '未収' AND
    coalesce(btrim(p_customer), '') = ''
  THEN
    RAISE EXCEPTION 'Customer required';
  END IF;

  guests := (r.bill->>'guests')::integer;
  noms := (r.bill->>'noms')::integer;

  IF guests IS NULL OR guests NOT BETWEEN 1 AND 99
  THEN
    RAISE EXCEPTION 'Invalid guests';
  END IF;

  FOR item IN
    SELECT value
    FROM jsonb_array_elements(r.bill->'items')
  LOOP
    price := (item->>'price')::bigint;
    qty := (item->>'qty')::bigint;

    IF price IS NULL OR price < 0 OR
      qty IS NULL OR qty < 1
    THEN
      RAISE EXCEPTION 'Invalid item';
    END IF;

    items_total := items_total + price::numeric * qty;
  END LOOP;

  IF r.bill->>'plan' = 'normal' THEN

    IF noms IS NULL OR noms NOT BETWEEN 1 AND guests
    THEN
      RAISE EXCEPTION 'Invalid nomination';
    END IF;

    base_total := guests * 3000 + noms * 2000;

  ELSIF r.bill->>'plan' = 'additional' THEN
    IF jsonb_typeof(r.bill->'extraCharge') IS DISTINCT FROM 'boolean'
      OR jsonb_typeof(r.bill->'extraNomination') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION '追加伝票の基本料金設定が不正です';
    END IF;
    IF (r.bill->>'extraCharge')::boolean THEN
      base_total := guests * 3000;
    END IF;
    IF (r.bill->>'extraNomination')::boolean THEN
      IF noms IS NULL OR noms NOT BETWEEN 1 AND guests THEN
        RAISE EXCEPTION 'Invalid nomination';
      END IF;
      base_total := base_total + noms * 2000;
    ELSIF noms IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'Invalid nomination';
    END IF;

  ELSIF r.bill->>'plan' = 'free' THEN

    price := (r.bill->>'freePrice')::bigint;
    start_ms := (r.bill->>'started')::numeric;

    end_ms := coalesce(
      (r.bill->>'stopped')::numeric,
      extract(epoch FROM clock_timestamp()) * 1000
    );

    IF price IS NULL OR price < 1 OR
      start_ms IS NULL OR start_ms <= 0 OR
      end_ms < start_ms
    THEN
      RAISE EXCEPTION 'Invalid free plan';
    END IF;

    hours_count :=
      floor((end_ms - start_ms) / 3600000) + 1;

    fixed_total := price::numeric * guests * hours_count;

  ELSE
    RAISE EXCEPTION 'Invalid plan';
  END IF;

  gross_total := fixed_total +
    ceil((base_total + items_total) * 1.32 / 1000)
    * 1000;

  IF p_discount IS NULL OR p_discount <= 0 OR p_discount > gross_total THEN
    RAISE EXCEPTION '割引額は1円以上、割引前会計額以下にしてください';
  END IF;
  final_total := gross_total - p_discount;
  IF p_fee IS DISTINCT FROM (CASE WHEN p_payment = 'カード'
    THEN ceil(final_total::numeric / 10)::bigint ELSE 0::bigint END) THEN
    RAISE EXCEPTION 'カード手数料が変更されました。再確認してください';
  END IF;
  IF p_expected_total IS DISTINCT FROM final_total
  THEN
    RAISE EXCEPTION 'Total changed: %', final_total;
  END IF;

  UPDATE public.second_receipts
  SET
    status = 'closed',
    payment = p_payment,
    total = final_total,
    discount_amount = p_discount,
    discount_gross = gross_total,
    bill = bill || jsonb_build_object(
      'customer', p_customer,
      'fee', p_fee
    ),
    closed_at = now(),
    updated_at = now(),
    version = version + 1
  WHERE id = p_id
  RETURNING * INTO result;

  INSERT INTO public.second_receipt_logs (
    receipt_id,
    actor_id,
    action,
    before_data,
    after_data
  )
  VALUES (
    p_id,
    auth.uid(),
    'close',
    to_jsonb(r),
    to_jsonb(result)
  );

  RETURN to_jsonb(result);
END;
$function$;

REVOKE ALL ON FUNCTION public.second_close_receipt_discount(uuid,bigint,text,text,bigint,bigint,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.second_close_receipt_discount(uuid,bigint,text,text,bigint,bigint,bigint) TO authenticated;

-- 新しい画面はこの関数を確認した管理者のみに割引欄を表示する。
CREATE OR REPLACE FUNCTION public.second_discount_ready()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND admin = true AND active = true);
$function$;
REVOKE ALL ON FUNCTION public.second_discount_ready() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.second_discount_ready() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
SELECT 'SECOND 割引設定完了' AS result;
