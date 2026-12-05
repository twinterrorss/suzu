-- Invoices for payment transferred from 1C (СчетНаОплатуПокупателю) keep the reference of the 1C document,
-- like the records of user collections, so loading the same archive again skips them. One reference per user.
ALTER TABLE public.invoices ADD COLUMN source1c text
  CONSTRAINT invoices_source1c_check CHECK (source1c IS NULL OR length(source1c) BETWEEN 1 AND 200);
CREATE UNIQUE INDEX invoices_user_source1c ON public.invoices(user_id, source1c) WHERE source1c IS NOT NULL;
