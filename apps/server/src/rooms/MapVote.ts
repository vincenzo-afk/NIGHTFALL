import type { VoteMapId } from "@nightfall/protocol";

/** One post-match vote. Every player has one vote and may change it. */
export class MapVote {
  private readonly votes = new Map<string, VoteMapId>();

  constructor(private readonly options: readonly VoteMapId[]) {}

  /** False when the map is not on the ballot. */
  cast(playerId: string, mapId: VoteMapId): boolean {
    if (!this.options.includes(mapId)) return false;
    this.votes.set(playerId, mapId);
    return true;
  }

  remove(playerId: string): void {
    this.votes.delete(playerId);
  }

  get size(): number {
    return this.votes.size;
  }

  counts(): Partial<Record<VoteMapId, number>> {
    const counts: Partial<Record<VoteMapId, number>> = Object.fromEntries(this.options.map((id) => [id, 0]));
    for (const id of this.votes.values()) counts[id]! += 1;
    return counts;
  }

  /** Most votes wins; ties (including no votes at all) are broken at random. */
  winner(random: () => number): VoteMapId {
    const counts = this.counts();
    const most = Math.max(...this.options.map((id) => counts[id]!));
    const tied = this.options.filter((id) => counts[id] === most);
    return tied[Math.floor(random() * tied.length)]!;
  }
}
