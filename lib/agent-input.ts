type AgentInput = {
  query: string;
  isFollowUp: boolean;
  contextTeams?: string[];
  language?: string;
};

type ParsedInput = { input: AgentInput } | { error: "missing" | "too-long" };

// Keep network payloads separate from the agent's internal options (e.g.
// persistence controls). Both public entry points use the same query policy.
export function parseAgentInput(body: unknown): ParsedInput {
  if (!body || typeof body !== "object" || !("query" in body) || typeof body.query !== "string") {
    return { error: "missing" };
  }
  const query = body.query.trim();
  if (!query) return { error: "missing" };
  if (query.length > 300) return { error: "too-long" };

  const teams = "contextTeams" in body && Array.isArray(body.contextTeams)
    ? body.contextTeams
        .filter((team): team is string => typeof team === "string" && !!team.trim())
        .slice(0, 2)
        .map((team) => team.trim().slice(0, 60))
    : [];
  return {
    input: {
      query,
      isFollowUp: "isFollowUp" in body && body.isFollowUp === true,
      contextTeams: teams.length ? teams : undefined,
      language: "language" in body && typeof body.language === "string" ? body.language.slice(0, 20) : undefined,
    },
  };
}
