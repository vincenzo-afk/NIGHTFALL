import { aabbOverlap, type Vec3, type WorldGeometry } from "@nightfall/shared";

export interface Cell {
  x: number;
  z: number;
}

/** Ground-level walkability grid baked once per room from the map's colliders. */
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly walkable: boolean[];
  private readonly open: number[] = [];

  constructor(
    private readonly world: WorldGeometry,
    private readonly cellSize: number,
    agentRadius: number,
    agentHeight: number,
  ) {
    const { min, max } = world.bounds;
    this.cols = Math.floor((max.x - min.x) / cellSize);
    this.rows = Math.floor((max.z - min.z) / cellSize);
    // Diagonal steps are only taken between open neighbours, so half a cell of
    // slack is not needed beyond the agent's own footprint.
    const r = agentRadius + 0.1;
    this.walkable = Array.from({ length: this.cols * this.rows }, (_, i) => {
      const c = this.center({ x: i % this.cols, z: Math.floor(i / this.cols) });
      const body = {
        min: { x: c.x - r, y: min.y + 0.01, z: c.z - r },
        max: { x: c.x + r, y: min.y + agentHeight, z: c.z + r },
      };
      const free = !world.colliders.some((box) => aabbOverlap(body, box));
      if (free) this.open.push(i);
      return free;
    });
  }

  center(cell: Cell): Vec3 {
    const { min } = this.world.bounds;
    return { x: min.x + (cell.x + 0.5) * this.cellSize, y: min.y, z: min.z + (cell.z + 0.5) * this.cellSize };
  }

  isWalkable(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.cols && z < this.rows && this.walkable[z * this.cols + x]!;
  }

  randomPoint(random: () => number): Vec3 {
    return this.center(this.cellOf(this.open[Math.floor(random() * this.open.length)]!));
  }

  /** A* with octile distance. Returns cell centers from start (exclusive) to goal. */
  findPath(from: Vec3, to: Vec3): Vec3[] {
    const start = this.nearestOpen(from);
    const goal = this.nearestOpen(to);
    if (start === null || goal === null || start === goal) return [];
    const goalCell = this.cellOf(goal);
    const h = (i: number) => {
      const c = this.cellOf(i);
      const dx = Math.abs(c.x - goalCell.x);
      const dz = Math.abs(c.z - goalCell.z);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    const cost = new Map([[start, 0]]);
    const parent = new Map<number, number>();
    const closed = new Set<number>();
    const heap = new MinHeap();
    heap.push(start, h(start));

    for (let current = heap.pop(); current !== undefined; current = heap.pop()) {
      if (current === goal) {
        const path: Vec3[] = [];
        for (let i = goal; i !== start; i = parent.get(i)!) path.push(this.center(this.cellOf(i)));
        return path.reverse();
      }
      if (closed.has(current)) continue;
      closed.add(current);
      const { x, z } = this.cellOf(current);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dz === 0) || !this.isWalkable(x + dx, z + dz)) continue;
          if (dx !== 0 && dz !== 0 && !(this.isWalkable(x + dx, z) && this.isWalkable(x, z + dz))) continue;
          const next = (z + dz) * this.cols + x + dx;
          const g = cost.get(current)! + (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1);
          if (g < (cost.get(next) ?? Infinity)) {
            cost.set(next, g);
            parent.set(next, current);
            heap.push(next, g + h(next));
          }
        }
      }
    }
    return [];
  }

  private cellOf(index: number): Cell {
    return { x: index % this.cols, z: Math.floor(index / this.cols) };
  }

  private nearestOpen(p: Vec3): number | null {
    const cx = Math.floor((p.x - this.world.bounds.min.x) / this.cellSize);
    const cz = Math.floor((p.z - this.world.bounds.min.z) / this.cellSize);
    let best: number | null = null;
    let bestDist = Infinity;
    for (let z = cz - 3; z <= cz + 3; z++) {
      for (let x = cx - 3; x <= cx + 3; x++) {
        if (!this.isWalkable(x, z)) continue;
        const c = this.center({ x, z });
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < bestDist) {
          bestDist = d;
          best = z * this.cols + x;
        }
      }
    }
    return best;
  }
}

class MinHeap {
  private readonly items: { id: number; key: number }[] = [];

  push(id: number, key: number): void {
    const a = this.items;
    let i = a.push({ id, key }) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up]!.key <= a[i]!.key) break;
      [a[up], a[i]] = [a[i]!, a[up]!];
      i = up;
    }
  }

  pop(): number | undefined {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (top === undefined || last === undefined) return undefined;
    if (a.length > 0) {
      a[0] = last;
      for (let i = 0; ; ) {
        let small = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < a.length && a[c]!.key < a[small]!.key) small = c;
        if (small === i) break;
        [a[small], a[i]] = [a[i]!, a[small]!];
        i = small;
      }
    }
    return top.id;
  }
}
