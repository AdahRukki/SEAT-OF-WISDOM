-- Additive only: never rewrite historical marks or infer that an old zero was entered.
ALTER TABLE assessments ADD COLUMN IF NOT EXISTS confirmed_zero_mask integer;
