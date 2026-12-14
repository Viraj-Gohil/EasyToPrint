-- =============================================================================
-- Migration 016: Cloudflare R2 Object Storage Metadata & Dual-Provider Support
--
-- Additive, zero-downtime migration:
-- - Preserves all existing Supabase Storage file records (`storage_provider = 'supabase'`).
-- - Tracks `storage_provider` ('r2' | 'supabase') and `deleted_at` timestamps on
--   both `public.staged_checkout_files` and `public.uploaded_files`.
-- - Never stores temporary signed URLs in the database.
-- =============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'staged_checkout_files'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'staged_checkout_files' AND column_name = 'storage_provider'
    ) THEN
      ALTER TABLE public.staged_checkout_files
        ADD COLUMN storage_provider VARCHAR(32) NOT NULL DEFAULT 'supabase';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'staged_checkout_files' AND column_name = 'deleted_at'
    ) THEN
      ALTER TABLE public.staged_checkout_files
        ADD COLUMN deleted_at TIMESTAMPTZ;
    END IF;

    CREATE INDEX IF NOT EXISTS idx_staged_checkout_files_provider_status
      ON public.staged_checkout_files (storage_provider, upload_status);

    CREATE INDEX IF NOT EXISTS idx_staged_checkout_files_object_path
      ON public.staged_checkout_files (object_path);
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'uploaded_files'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'uploaded_files' AND column_name = 'storage_provider'
    ) THEN
      ALTER TABLE public.uploaded_files
        ADD COLUMN storage_provider VARCHAR(32) NOT NULL DEFAULT 'supabase';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'uploaded_files' AND column_name = 'deleted_at'
    ) THEN
      ALTER TABLE public.uploaded_files
        ADD COLUMN deleted_at TIMESTAMPTZ;
    END IF;

    CREATE INDEX IF NOT EXISTS idx_uploaded_files_provider_state
      ON public.uploaded_files (storage_provider, upload_state);
  END IF;
END $$;
