import type { RuleParameters } from './rule-catalogue';

export interface NetworkTransfer {
  id: string;
  sourceAccountId: string;
  targetAccountId: string;
  postedAtMs: number;
  amountPaise: number;
}

export interface MonitoringNetwork {
  edges: readonly NetworkTransfer[];
  truncated?: boolean;
}

const DAY_MS = 86_400_000;
const MAX_EDGE_VISITS = 10_000;

export function findTransferCycle(
  closingTransfer: NetworkTransfer,
  network: MonitoringNetwork,
  params: RuleParameters<'R09'>,
): { path: NetworkTransfer[]; truncated: boolean } {
  const start = closingTransfer.postedAtMs - params.windowDays * DAY_MS;
  const incoming = new Map<string, NetworkTransfer[]>();
  const edges = network.edges
    .filter(
      (edge) =>
        edge.id !== closingTransfer.id &&
        edge.postedAtMs > start &&
        edge.postedAtMs < closingTransfer.postedAtMs &&
        edge.amountPaise >= params.minHopAmountPaise,
    )
    .sort((a, b) => b.postedAtMs - a.postedAtMs || a.id.localeCompare(b.id));
  for (const edge of edges) {
    const predecessors = incoming.get(edge.targetAccountId) ?? [];
    predecessors.push(edge);
    incoming.set(edge.targetAccountId, predecessors);
  }
  let visitedEdges = 0;
  let limitReached = false;
  const visitedAccounts = new Set([
    closingTransfer.sourceAccountId,
    closingTransfer.targetAccountId,
  ]);
  const reversedPath: NetworkTransfer[] = [closingTransfer];

  function search(next: NetworkTransfer): NetworkTransfer[] | null {
    for (const edge of incoming.get(next.sourceAccountId) ?? []) {
      visitedEdges += 1;
      if (visitedEdges > MAX_EDGE_VISITS) {
        limitReached = true;
        return null;
      }
      if (edge.postedAtMs >= next.postedAtMs) continue;
      const nextScaled = BigInt(next.amountPaise) * 100n;
      const previousAmount = BigInt(edge.amountPaise);
      if (
        nextScaled < previousAmount * BigInt(params.minRetentionPercent) ||
        nextScaled > previousAmount * BigInt(params.maxRetentionPercent)
      )
        continue;
      const length = reversedPath.length + 1;
      if (edge.sourceAccountId === closingTransfer.targetAccountId) {
        if (length >= params.minHops) return [...reversedPath, edge].reverse();
        continue;
      }
      if (length >= params.maxHops || visitedAccounts.has(edge.sourceAccountId)) continue;
      visitedAccounts.add(edge.sourceAccountId);
      reversedPath.push(edge);
      const path = search(edge);
      reversedPath.pop();
      visitedAccounts.delete(edge.sourceAccountId);
      if (path || limitReached) return path;
    }
    return null;
  }

  const path =
    closingTransfer.amountPaise >= params.minHopAmountPaise &&
    closingTransfer.sourceAccountId !== closingTransfer.targetAccountId
      ? search(closingTransfer)
      : null;
  return { path: path ?? [], truncated: Boolean(network.truncated) || limitReached };
}
