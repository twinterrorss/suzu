-- Moving to the simplified-declaration or mobile-app special regime deregisters
-- the VAT payer (Tax Code 2026, art. 103), so these regimes exclude VAT status.
-- The farm regime keeps VAT (with the 80% reduction) and is not restricted.
-- NOT VALID: rows saved under the previous rule stay readable; the next save
-- of such a profile must fix the combination.
ALTER TABLE public.profiles ADD CONSTRAINT profiles_no_vat_on_simplified CHECK (
  NOT (vat_payer AND tax_regime IN ('simplified','mobile_app'))
) NOT VALID;
