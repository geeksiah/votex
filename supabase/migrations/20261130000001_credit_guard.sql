-- A refunded order must never be credited again. Before this, a late webhook retry for a refunded
-- order reached the inserts and failed on the unique keys, so Paystack kept retrying with errors.
-- Now it returns 'already' and the retry stops. A failed or abandoned order whose payment later
-- succeeds (late MoMo approval) is still credited, as before.
create or replace function public.credit_vote_order(
  p_reference text, p_provider_ref text, p_amount_minor bigint, p_currency text, p_paid_at timestamptz,
  p_paid_with text, p_payer_key text, p_provider_fee_minor bigint, p_data jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.vote_orders;
begin
  select * into o from public.vote_orders where reference = p_reference for update;
  if not found then
    return 'unknown';
  end if;
  -- Each payment is credited once, however many times the webhook arrives.
  if o.status in ('paid', 'refunded') then
    return 'already';
  end if;
  if p_amount_minor <> o.amount_minor or upper(p_currency) <> o.currency then
    update public.vote_orders set status = 'failed', failure_reason = 'Amount did not match' where id = o.id;
    insert into public.audit_log (tenant_id, action, target_type, target_id, data)
      values (o.tenant_id, 'payment.mismatch', 'vote_order', o.reference,
        jsonb_build_object('expected', o.amount_minor, 'got', p_amount_minor, 'currency', p_currency));
    return 'mismatch';
  end if;

  update public.vote_orders
    set status = 'paid', paid_at = p_paid_at, paid_with = left(p_paid_with, 60), payer_key = left(p_payer_key, 120),
        failure_reason = null
    where id = o.id;
  insert into public.payments (order_id, tenant_id, event_id, provider_ref, amount_minor, currency, provider_fee_minor, data, paid_at)
    values (o.id, o.tenant_id, o.event_id, p_provider_ref, p_amount_minor, upper(p_currency), p_provider_fee_minor,
      coalesce(p_data, '{}'::jsonb), p_paid_at);
  insert into public.votes (tenant_id, event_id, category_id, contestant_id, order_id, votes, channel)
    values (o.tenant_id, o.event_id, o.category_id, o.contestant_id, o.id, o.votes, o.channel);
  return 'credited';
end;
$$;
revoke execute on function public.credit_vote_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.credit_vote_order(text, text, bigint, text, timestamptz, text, text, bigint, jsonb) to service_role;
