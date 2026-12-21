-- ============================================================================
-- Migration 017: Auth Schema Alignment & Safe Partial-Registration Repair
-- ============================================================================
-- 1. Ensures public.printflow_users has all email verification, OTP,
--    password reset, and lockout columns expected by the backend.
-- 2. Ensures public.plans and public.shops have required columns and seeds the
--    Starter plan compatibly regardless of whether plans.id is UUID or TEXT.
-- 3. Safely backfills missing subscriptions, current_plan_id, profiles, and
--    shop_members for any partially registered accounts WITHOUT deleting any
--    existing users, shops, subscriptions, or payment records.
-- ============================================================================

BEGIN;

-- 1. Idempotently add missing columns on public.printflow_users
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'printflow_users'
  ) THEN
    ALTER TABLE public.printflow_users
      ADD COLUMN IF NOT EXISTS is_email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS email_otp_hash VARCHAR(255),
      ADD COLUMN IF NOT EXISTS email_otp_expires_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS email_otp_attempts INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS email_otp_resend_count INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS email_otp_last_resent_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS reset_otp_hash VARCHAR(255),
      ADD COLUMN IF NOT EXISTS reset_otp_expires_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS reset_otp_attempts INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS reset_otp_resend_count INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS reset_otp_last_resent_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS reset_auth_token_hash VARCHAR(255),
      ADD COLUMN IF NOT EXISTS reset_auth_token_expires_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS failed_attempts INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS lockout_until TIMESTAMPTZ;
  END IF;
END $$;

-- 2. Ensure public.plans and public.shops have required columns and Starter plan
DO $$
DECLARE
  v_plans_id_type TEXT;
  v_has_starter BOOLEAN := FALSE;
  v_uuid_candidate UUID := '00000000-0000-0000-0000-000000000001'::uuid;
  v_text_candidate TEXT := 'plan_starter';
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'plans'
  ) THEN
    ALTER TABLE public.plans
      ADD COLUMN IF NOT EXISTS slug TEXT,
      ADD COLUMN IF NOT EXISTS description TEXT,
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'INR',
      ADD COLUMN IF NOT EXISTS limits JSONB NOT NULL DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 1;

    SELECT data_type INTO v_plans_id_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'plans' AND column_name = 'id';

    SELECT EXISTS (
      SELECT 1 FROM public.plans
      WHERE LOWER(COALESCE(slug, '')) = 'starter'
         OR LOWER(name) IN ('starter', 'free starter')
    ) INTO v_has_starter;

    IF NOT v_has_starter THEN
      IF v_plans_id_type = 'uuid' THEN
        IF EXISTS (SELECT 1 FROM public.plans WHERE id::text = v_uuid_candidate::text) THEN
          v_uuid_candidate := gen_random_uuid();
        END IF;

        INSERT INTO public.plans (
          id, name, slug, tagline, description, price_monthly, price_yearly, currency,
          features, limits, is_active, is_public, is_popular, sort_order
        ) VALUES (
          v_uuid_candidate,
          'Starter',
          'starter',
          '7-Day Free Trial available · Perfect for single-printer kiosks',
          'Entry-level tier for local xerox and copy counters with 1 printer and up to 500 print jobs/month.',
          399.00,
          3830.00,
          'INR',
          '["500 print jobs per billing period", "1 registered printer connection", "1 shop location", "7-Day Free Starter Trial"]'::jsonb,
          '{"printLimitMonthly": 500, "printerLimit": 1, "shopLimit": 1, "trialDays": 7}'::jsonb,
          true,
          true,
          false,
          1
        );
      ELSE
        IF EXISTS (SELECT 1 FROM public.plans WHERE id::text = v_text_candidate) THEN
          v_text_candidate := 'plan_starter_' || substr(md5(random()::text), 1, 6);
        END IF;

        INSERT INTO public.plans (
          id, name, slug, tagline, description, price_monthly, price_yearly, currency,
          features, limits, is_active, is_public, is_popular, sort_order
        ) VALUES (
          v_text_candidate,
          'Starter',
          'starter',
          '7-Day Free Trial available · Perfect for single-printer kiosks',
          'Entry-level tier for local xerox and copy counters with 1 printer and up to 500 print jobs/month.',
          399.00,
          3830.00,
          'INR',
          '["500 print jobs per billing period", "1 registered printer connection", "1 shop location", "7-Day Free Starter Trial"]'::jsonb,
          '{"printLimitMonthly": 500, "printerLimit": 1, "shopLimit": 1, "trialDays": 7}'::jsonb,
          true,
          true,
          false,
          1
        );
      END IF;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shops'
  ) THEN
    ALTER TABLE public.shops
      ADD COLUMN IF NOT EXISTS shop_code VARCHAR(16);

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'shops' AND column_name = 'current_plan_id'
    ) THEN
      IF v_plans_id_type = 'uuid' THEN
        ALTER TABLE public.shops ADD COLUMN current_plan_id UUID REFERENCES public.plans(id);
      ELSIF v_plans_id_type IS NOT NULL THEN
        ALTER TABLE public.shops ADD COLUMN current_plan_id TEXT REFERENCES public.plans(id);
      ELSE
        ALTER TABLE public.shops ADD COLUMN current_plan_id TEXT;
      END IF;
    END IF;
  END IF;
END $$;

-- 3. Safely repair shops missing a subscription row using the existing default/trial plan
DO $$
DECLARE
  v_default_plan_id TEXT;
  v_sub_plan_id_type TEXT;
  v_shops_plan_id_type TEXT;
  v_trial_days INT := 7;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'plans'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shops'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'subscriptions'
  ) THEN
    SELECT
      p.id::text,
      GREATEST(1, LEAST(30, COALESCE((to_jsonb(p)->'limits'->>'trialDays')::int, 7)))
    INTO v_default_plan_id, v_trial_days
    FROM public.plans p
    WHERE COALESCE(p.is_active, true) = true
    ORDER BY
      CASE
        WHEN LOWER(COALESCE(to_jsonb(p)->>'slug', '')) IN ('starter', 'free', 'trial')
          OR LOWER(p.name) IN ('starter', 'free starter', 'free', 'trial') THEN 0
        ELSE 1
      END,
      COALESCE((to_jsonb(p)->>'sort_order')::int, 999) ASC,
      p.price_monthly ASC
    LIMIT 1;

    IF v_default_plan_id IS NOT NULL THEN
      SELECT data_type INTO v_sub_plan_id_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'subscriptions' AND column_name = 'plan_id';

      SELECT data_type INTO v_shops_plan_id_type
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'shops' AND column_name = 'current_plan_id';

      IF v_sub_plan_id_type = 'uuid' THEN
        INSERT INTO public.subscriptions (
          shop_id, plan_id, status, billing_period,
          current_period_start, current_period_end,
          amount_paid, auto_renew, created_at
        )
        SELECT
          s.id,
          COALESCE(NULLIF(s.current_plan_id::text, '')::uuid, v_default_plan_id::uuid),
          'TRIAL',
          'MONTHLY',
          NOW(),
          NOW() + make_interval(days => v_trial_days),
          0,
          true,
          NOW()
        FROM public.shops s
        WHERE NOT EXISTS (
          SELECT 1 FROM public.subscriptions sub WHERE sub.shop_id = s.id
        );
      ELSE
        INSERT INTO public.subscriptions (
          shop_id, plan_id, status, billing_period,
          current_period_start, current_period_end,
          amount_paid, auto_renew, created_at
        )
        SELECT
          s.id,
          COALESCE(NULLIF(s.current_plan_id::text, ''), v_default_plan_id),
          'TRIAL',
          'MONTHLY',
          NOW(),
          NOW() + make_interval(days => v_trial_days),
          0,
          true,
          NOW()
        FROM public.shops s
        WHERE NOT EXISTS (
          SELECT 1 FROM public.subscriptions sub WHERE sub.shop_id = s.id
        );
      END IF;

      -- Backfill shops.current_plan_id where NULL
      IF v_shops_plan_id_type = 'uuid' THEN
        UPDATE public.shops s
        SET current_plan_id = COALESCE(
          (
            SELECT sub.plan_id::text::uuid
            FROM public.subscriptions sub
            WHERE sub.shop_id = s.id
            ORDER BY sub.created_at DESC
            LIMIT 1
          ),
          v_default_plan_id::uuid
        ),
        updated_at = NOW()
        WHERE s.current_plan_id IS NULL;
      ELSE
        UPDATE public.shops s
        SET current_plan_id = COALESCE(
          (
            SELECT sub.plan_id::text
            FROM public.subscriptions sub
            WHERE sub.shop_id = s.id
            ORDER BY sub.created_at DESC
            LIMIT 1
          ),
          v_default_plan_id
        ),
        updated_at = NOW()
        WHERE s.current_plan_id IS NULL;
      END IF;
    END IF;
  END IF;
END $$;

-- 4. Safely backfill missing profiles and shop_members for existing printflow_users
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'printflow_users'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) THEN
    INSERT INTO public.profiles (id, email, full_name, phone, role, created_at, updated_at)
    SELECT
      CASE
        WHEN u.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN u.id::uuid
        ELSE gen_random_uuid()
      END,
      LOWER(TRIM(u.email)),
      COALESCE(NULLIF(TRIM(u.full_name), ''), 'Shop Owner'),
      COALESCE(u.phone, ''),
      'SHOP_OWNER',
      COALESCE(u.created_at, NOW()),
      NOW()
    FROM public.printflow_users u
    WHERE UPPER(COALESCE(u.role, '')) != 'ADMIN'
      AND NOT EXISTS (
        SELECT 1 FROM public.profiles p WHERE LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))
      )
    ON CONFLICT (email) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'printflow_users'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'profiles'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shops'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'shop_members'
  ) THEN
    INSERT INTO public.shop_members (id, shop_id, user_id, role, created_at)
    SELECT
      gen_random_uuid(),
      s.id,
      p.id,
      'SHOP_OWNER',
      NOW()
    FROM public.printflow_users u
    JOIN public.profiles p ON LOWER(TRIM(p.email)) = LOWER(TRIM(u.email))
    LEFT JOIN public.printflow_shop_mappings m ON m.client_shop_id = u.shop_id
    JOIN public.shops s ON s.id::text = m.neon_shop_id::text OR s.id::text = u.shop_id
    WHERE UPPER(COALESCE(u.role, '')) != 'ADMIN'
    ON CONFLICT (shop_id, user_id) DO NOTHING;
  END IF;
END $$;

COMMIT;
