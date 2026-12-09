-- Akari Labs: Master Facebook Group Leads & Group Registry across all 7 job boards
-- Boards: pmhnp, np, aba, crna, pa, slp, therapist (+ other fallback)
-- Run in Supabase SQL Editor or via supabase/run-fb-leads-migration.mjs

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger helper
CREATE OR REPLACE FUNCTION public.akari_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Facebook Groups Registry (per-board group catalog + question mappings)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fb_groups (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fb_group_id       text NOT NULL UNIQUE,
  group_name        text NOT NULL,
  group_url         text,
  job_board         text NOT NULL DEFAULT 'other'
    CHECK (job_board IN ('pmhnp', 'np', 'aba', 'crna', 'pa', 'slp', 'therapist', 'other')),
  group_audience    text NOT NULL DEFAULT 'mixed'
    CHECK (group_audience IN ('mixed', 'job_seeker', 'employer')),
  question_mappings jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes             text,
  is_active         boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fb_groups_job_board
  ON public.fb_groups (job_board);

CREATE INDEX IF NOT EXISTS idx_fb_groups_is_active
  ON public.fb_groups (is_active);

DROP TRIGGER IF EXISTS trg_fb_groups_updated_at ON public.fb_groups;
CREATE TRIGGER trg_fb_groups_updated_at
  BEFORE UPDATE ON public.fb_groups
  FOR EACH ROW EXECUTE FUNCTION public.akari_set_updated_at();

ALTER TABLE public.fb_groups ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'fb_groups' AND policyname = 'Service role full access on fb_groups'
  ) THEN
    CREATE POLICY "Service role full access on fb_groups"
      ON public.fb_groups
      FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Master Table: Facebook Group Leads (all 7 job boards)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fb_group_leads (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Deduplication anchor: lower(fb_group_id) || ':' || lower(fb_user_id | fb_profile_url | full_name)
  dedupe_key             text NOT NULL UNIQUE,

  -- Board & Facebook Group Context
  job_board              text NOT NULL DEFAULT 'other'
    CHECK (job_board IN ('pmhnp', 'np', 'aba', 'crna', 'pa', 'slp', 'therapist', 'other')),
  fb_group_id            text NOT NULL,
  fb_group_name          text,
  fb_group_url           text,

  -- Facebook Member Identity
  fb_user_id             text,
  fb_profile_url         text,
  full_name              text NOT NULL,
  fb_joined_text         text,
  fb_requested_at        text,

  -- Core Contact & Location
  phone                  text,
  location               text,
  newsletter_email       text,
  newsletter_opt_in      boolean NOT NULL DEFAULT false,

  -- Member Classification
  member_type            text NOT NULL DEFAULT 'unknown'
    CHECK (member_type IN ('job_seeker', 'employer', 'both', 'other', 'unknown')),

  -- Job Seeker Fields
  job_seeker_category    text,
  job_seeker_status      text,
  job_seeker_experience  text,

  -- Employer / Recruiter Fields
  employer_category      text,
  employer_email         text,
  employer_company       text,
  employer_hiring_roles  text,

  -- Raw Facebook Membership Questions & Answers (never lose source text)
  question_1             text,
  answer_1               text,
  question_2             text,
  answer_2               text,
  question_3             text,
  answer_3               text,
  raw_answers            jsonb NOT NULL DEFAULT '[]'::jsonb,

  -- Workflow, Moderation & Future Board-Sync Tracking
  capture_trigger        text NOT NULL DEFAULT 'manual_scan'
    CHECK (capture_trigger IN ('approve', 'approve_all', 'decline', 'manual_scan', 'manual_entry')),
  fb_approval_status     text NOT NULL DEFAULT 'pending'
    CHECK (fb_approval_status IN ('pending', 'approved', 'declined')),
  notes                  text,
  tags                   text[] NOT NULL DEFAULT '{}',
  captured_by            text,
  board_synced_at        timestamptz,
  captured_at            timestamptz NOT NULL DEFAULT now(),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_job_board_created
  ON public.fb_group_leads (job_board, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_group_created
  ON public.fb_group_leads (fb_group_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_member_type
  ON public.fb_group_leads (member_type);

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_approval_status
  ON public.fb_group_leads (fb_approval_status);

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_newsletter_email
  ON public.fb_group_leads (lower(newsletter_email))
  WHERE newsletter_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_employer_email
  ON public.fb_group_leads (lower(employer_email))
  WHERE employer_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_fb_group_leads_captured_at
  ON public.fb_group_leads (captured_at DESC);

DROP TRIGGER IF EXISTS trg_fb_group_leads_updated_at ON public.fb_group_leads;
CREATE TRIGGER trg_fb_group_leads_updated_at
  BEFORE UPDATE ON public.fb_group_leads
  FOR EACH ROW EXECUTE FUNCTION public.akari_set_updated_at();

ALTER TABLE public.fb_group_leads ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'fb_group_leads' AND policyname = 'Service role full access on fb_group_leads'
  ) THEN
    CREATE POLICY "Service role full access on fb_group_leads"
      ON public.fb_group_leads
      FOR ALL
      USING (auth.role() = 'service_role')
      WITH CHECK (auth.role() = 'service_role');
  END IF;
END $$;
