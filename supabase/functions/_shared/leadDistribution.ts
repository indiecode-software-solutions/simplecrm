import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export interface RoutingRule {
  id?: string;
  name?: string;
  email?: string;
  enabled?: boolean;
  active?: boolean;
  weight?: number;
}

export interface DistributionConfig {
  mode?: string;
  default_assignee?: string;
  round_robin_index?: number;
  user_rules?: RoutingRule[];
}

interface ActiveCompanyUser {
  id?: string;
  name?: string;
  email?: string;
}

function buildActiveUserMatcher(activeUsers: ActiveCompanyUser[] = []) {
  const idSet = new Set<string>();
  const emailSet = new Set<string>();
  const nameSet = new Set<string>();

  for (const u of activeUsers) {
    if (u?.id) idSet.add(String(u.id));
    if (u?.email) emailSet.add(String(u.email).trim().toLowerCase());
    if (u?.name) nameSet.add(String(u.name).trim().toLowerCase());
  }

  return { idSet, emailSet, nameSet };
}

function filterActiveRules(
  rules: RoutingRule[] = [],
  activeUsers: ActiveCompanyUser[] = []
): RoutingRule[] {
  const { idSet, emailSet, nameSet } = buildActiveUserMatcher(activeUsers);
  return rules.filter((r) => {
    if (!r || r.enabled === false || r.active === false) return false;
    if (activeUsers.length === 0) return false;
    if (r.id && idSet.has(String(r.id))) return true;
    if (r.email && emailSet.has(String(r.email).trim().toLowerCase())) return true;
    if (r.name && nameSet.has(String(r.name).trim().toLowerCase())) return true;
    return false;
  });
}

function resolveValidCompanyAssignee(
  candidate: string | undefined | null,
  activeUsers: ActiveCompanyUser[] = [],
  fallback = "unassigned"
): string {
  const cleaned = String(candidate || "").trim();
  if (!cleaned || cleaned.toLowerCase() === "unassigned") return "unassigned";
  if (activeUsers.length === 0) return fallback || "unassigned";
  const lower = cleaned.toLowerCase();
  const matched = activeUsers.find(
    (u) =>
      (u?.name && String(u.name).trim().toLowerCase() === lower) ||
      (u?.email && String(u.email).trim().toLowerCase() === lower)
  );
  if (matched) return matched.name || matched.email || fallback;
  return fallback || "unassigned";
}

export function pickWeightedRule(activeRules: RoutingRule[]): RoutingRule | null {
  const weighted = activeRules.filter((r) => Number(r.weight) > 0);
  const sumWeight = weighted.reduce((acc, r) => acc + Number(r.weight), 0);
  if (weighted.length === 0 || sumWeight <= 0) return null;

  const rand = Math.random() * sumWeight;
  let running = 0;
  for (const r of weighted) {
    running += Number(r.weight);
    if (rand <= running) return r;
  }
  return weighted[0];
}

function resolveFromConfig(
  dist: DistributionConfig,
  activeUsers: ActiveCompanyUser[] = [],
  fallbackAssignee = "unassigned"
): { assignee: string; nextRoundRobinIndex?: number } {
  const mode = dist.mode || "round_robin";
  const safeFallback = resolveValidCompanyAssignee(fallbackAssignee, activeUsers, activeUsers[0]?.name || "unassigned");
  const defaultAssignee = resolveValidCompanyAssignee(dist.default_assignee, activeUsers, safeFallback);
  const activeRules = filterActiveRules(dist.user_rules || [], activeUsers);

  if (mode === "unassigned") {
    return { assignee: "unassigned" };
  }
  if (mode === "single") {
    return { assignee: defaultAssignee };
  }
  if (mode === "round_robin") {
    if (activeRules.length > 0) {
      const idx = Number(dist.round_robin_index || 0);
      const selected = activeRules[idx % activeRules.length];
      return {
        assignee: resolveValidCompanyAssignee(selected?.name || selected?.email, activeUsers, defaultAssignee),
        nextRoundRobinIndex: idx + 1,
      };
    }
    return { assignee: defaultAssignee };
  }
  if (mode === "weighted") {
    const chosen = pickWeightedRule(activeRules);
    return {
      assignee: resolveValidCompanyAssignee(chosen?.name || chosen?.email, activeUsers, defaultAssignee),
    };
  }

  return { assignee: defaultAssignee };
}

/**
 * Resolves the next assignee strictly scoped to a single company's form, pipeline,
 * or global company routing configuration (never assigning deleted or cross-company users).
 */
export async function resolveCompanyLeadAssignee(params: {
  adminClient: SupabaseClient;
  companyId: string;
  connectedForm?: Record<string, any> | null;
  pipelineId?: string | null;
  logPrefix?: string;
}): Promise<string> {
  const { adminClient, companyId, connectedForm, pipelineId, logPrefix = "[LeadDistribution]" } = params;

  // Fetch current active crm_users for this company so deleted/stale users are excluded
  let activeUsers: ActiveCompanyUser[] = [];
  try {
    const { data: usersData } = await adminClient
      .from("crm_users")
      .select("id, name, email")
      .eq("company_id", companyId)
      .order("name", { ascending: true });
    if (Array.isArray(usersData)) activeUsers = usersData;
  } catch (err) {
    console.warn(`${logPrefix} Failed fetching company crm_users:`, err);
  }
  const fallbackUser = activeUsers[0]?.name || "unassigned";

  // 1. Form-level allocation override (when explicitly configured)
  const allocationMode = connectedForm?.allocation_mode || "inherit_global";
  if (connectedForm && allocationMode !== "inherit_global") {
    if (allocationMode === "specific_user") {
      return resolveValidCompanyAssignee(connectedForm.assigned_to, activeUsers, fallbackUser);
    }
    if (allocationMode === "unassigned") {
      return "unassigned";
    }
    const rules = Array.isArray(connectedForm.user_rules) ? connectedForm.user_rules : [];
    if ((allocationMode === "round_robin" || allocationMode === "weighted") && rules.length > 0) {
      const resolved = resolveFromConfig(
        {
          mode: allocationMode,
          default_assignee: connectedForm.assigned_to || "unassigned",
          round_robin_index: connectedForm.round_robin_index || 0,
          user_rules: rules,
        },
        activeUsers,
        fallbackUser
      );

      if (resolved.nextRoundRobinIndex !== undefined && connectedForm.id) {
        try {
          await adminClient
            .from("connected_forms")
            .update({
              round_robin_index: resolved.nextRoundRobinIndex,
              updated_at: new Date().toISOString(),
            })
            .eq("id", connectedForm.id)
            .eq("company_id", companyId);
        } catch (err) {
          console.warn(`${logPrefix} Failed updating form round_robin_index:`, err);
        }
      }
      return resolved.assignee;
    }
  }

  // 2. Pipeline-level lead distribution (scoped by company_id)
  if (pipelineId) {
    try {
      const { data: pipeData } = await adminClient
        .from("pipelines")
        .select("lead_distribution")
        .eq("id", pipelineId)
        .eq("company_id", companyId)
        .maybeSingle();

      if (pipeData?.lead_distribution && typeof pipeData.lead_distribution === "object") {
        const pDist = pipeData.lead_distribution as DistributionConfig;
        const resolved = resolveFromConfig(pDist, activeUsers, fallbackUser);
        if (resolved.nextRoundRobinIndex !== undefined) {
          await adminClient
            .from("pipelines")
            .update({
              lead_distribution: { ...pDist, round_robin_index: resolved.nextRoundRobinIndex },
              updated_at: new Date().toISOString(),
            })
            .eq("id", pipelineId)
            .eq("company_id", companyId);
        }
        return resolved.assignee;
      }
    } catch (err) {
      console.warn(`${logPrefix} Failed resolving pipeline lead_distribution:`, err);
    }
  }

  // 3. Company-wide lead_routing_config fallback (strictly scoped by company_id)
  try {
    const { data: routingConfig } = await adminClient
      .from("lead_routing_config")
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (routingConfig) {
      const resolved = resolveFromConfig(
        {
          mode: routingConfig.mode,
          default_assignee: routingConfig.default_assignee,
          round_robin_index: routingConfig.round_robin_index,
          user_rules: routingConfig.user_rules || [],
        },
        activeUsers,
        fallbackUser
      );

      if (resolved.nextRoundRobinIndex !== undefined) {
        await adminClient
          .from("lead_routing_config")
          .update({
            round_robin_index: resolved.nextRoundRobinIndex,
            updated_at: new Date().toISOString(),
          })
          .eq("id", routingConfig.id)
          .eq("company_id", companyId);
      }
      return resolved.assignee;
    }
  } catch (err) {
    console.warn(`${logPrefix} Failed resolving company lead_routing_config:`, err);
  }

  return "unassigned";
}

