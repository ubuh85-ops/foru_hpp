ALTER TABLE tenant_fee_calculations
ADD COLUMN IF NOT EXISTS visitor_spending_budget NUMERIC(18, 4);
