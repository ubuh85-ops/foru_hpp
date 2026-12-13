CREATE TABLE IF NOT EXISTS tenant_fee_calculations (
  id TEXT PRIMARY KEY,
  bazar_event_id TEXT NOT NULL REFERENCES bazar_events(id) ON DELETE CASCADE,
  event_name_snapshot TEXT NOT NULL,
  event_date_snapshot TEXT,
  duration_days NUMERIC(12, 4) NOT NULL DEFAULT 1,
  invited_guests NUMERIC(18, 4) NOT NULL,
  attendance_rate NUMERIC(12, 6) NOT NULL,
  purchase_rate NUMERIC(12, 6) NOT NULL,
  transactions_per_buyer NUMERIC(12, 6) NOT NULL,
  tenant_count NUMERIC(18, 4) NOT NULL,
  average_order_value NUMERIC(18, 4) NOT NULL,
  hpp_rate NUMERIC(12, 6) NOT NULL,
  aov_hpp_source TEXT NOT NULL DEFAULT 'PRODUCT_MIX',
  manual_override_reason TEXT,
  operational_cost NUMERIC(18, 4) NOT NULL,
  target_profit NUMERIC(18, 4) NOT NULL,
  offered_rent NUMERIC(18, 4),
  free_consumption_type TEXT NOT NULL DEFAULT 'NONE',
  premium_adjustment_rate NUMERIC(12, 6) NOT NULL DEFAULT 0,
  premium_facilities_notes TEXT,
  product_mix_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  derived_result JSONB NOT NULL DEFAULT '{}'::jsonb,
  formula_version TEXT NOT NULL DEFAULT 'tenant-fee-v1.2',
  scenario_type TEXT NOT NULL DEFAULT 'MODERATE',
  notes TEXT,
  created_by TEXT NOT NULL DEFAULT 'local-user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_fee_calculations_bazar_event_id
  ON tenant_fee_calculations(bazar_event_id);

CREATE TABLE IF NOT EXISTS tenant_fee_ai_analyses (
  id TEXT PRIMARY KEY,
  tenant_fee_calculation_id TEXT NOT NULL REFERENCES tenant_fee_calculations(id) ON DELETE CASCADE,
  input_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_json JSONB,
  model TEXT NOT NULL DEFAULT '',
  prompt_version TEXT NOT NULL DEFAULT 'tenant-fee-ai-v1',
  provider_response_id TEXT,
  usage_json JSONB,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_tenant_fee_ai_analyses_calculation_id
  ON tenant_fee_ai_analyses(tenant_fee_calculation_id);
