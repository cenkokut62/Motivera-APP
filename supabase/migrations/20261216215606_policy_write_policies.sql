-- Advisor (multiple_permissive_policies, after F2.2a): the "for all" write policies of
-- policy_parameters and policy_parameter_overrides also applied to SELECT next to the read policy.
-- Same rules, split per action so SELECT has one policy.

drop policy "policies.manage writes draft parameters" on public.policy_parameters;
create policy "policies.manage adds draft parameters" on public.policy_parameters for insert to authenticated
  with check (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage edits draft parameters" on public.policy_parameters for update to authenticated
  using (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'))
  with check (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage deletes draft parameters" on public.policy_parameters for delete to authenticated
  using (private.is_policy_draft(policy_version_id) and private.has_permission(tenant_id, 'policies.manage'));

drop policy "policies.manage writes draft overrides" on public.policy_parameter_overrides;
create policy "policies.manage adds draft overrides" on public.policy_parameter_overrides for insert to authenticated
  with check (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage edits draft overrides" on public.policy_parameter_overrides for update to authenticated
  using (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'))
  with check (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'));
create policy "policies.manage deletes draft overrides" on public.policy_parameter_overrides for delete to authenticated
  using (private.is_policy_draft((select p.policy_version_id from public.policy_parameters p where p.id = parameter_id))
    and private.has_permission(tenant_id, 'policies.manage'));
