import type { MapblockPosition } from "./types.js"

export type MeshSchedulerOptions<M> = {
    /** whether the data of a mapblock is present */
    has(pos: MapblockPosition): boolean
    /** creates the mesh of a present mapblock */
    mesh(pos: MapblockPosition): M
    /** releases a mesh */
    unmesh(mesh: M): void
    /**
     * Milliseconds a changed mapblock waits before it is meshed. Mapblocks arrive in bursts, their
     * neighbors usually within a few frames: waiting a moment meshes each of them once instead of
     * again for every neighbor that arrives. Defaults to 100.
     */
    settle?: number
    /** meshes are released this many mapblocks beyond the range, defaults to 1 */
    margin?: number
}

const key = (p: MapblockPosition) => `${p.x},${p.y},${p.z}`

/**
 * Decides which mapblock meshes are (re)built when, for mapblocks that are pushed instead of
 * loaded: the mesh of a mapblock depends on its 26 neighbors, so a change of the data marks the
 * mapblock and its neighbors. Meshes are built within the range around the center, nearest first,
 * and released beyond it.
 */
export class MeshScheduler<M> {
    private readonly meshes = new Map<string, { pos: MapblockPosition, mesh: M }>()
    /** mapblocks whose mesh is missing or outdated, with the time they became dirty */
    private readonly dirty = new Map<string, { pos: MapblockPosition, since: number }>()
    private readonly settle: number
    private readonly margin: number

    constructor(private readonly options: MeshSchedulerOptions<M>) {
        this.settle = options.settle ?? 100
        this.margin = options.margin ?? 1
    }

    /** the data of a mapblock was set, replaced or removed */
    changed(pos: MapblockPosition, now: number): void {
        for (let dz = -1; dz <= 1; dz++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const p = { x: pos.x + dx, y: pos.y + dy, z: pos.z + dz }
                    // neighbors only matter if they have data or a mesh to update
                    if ((dx || dy || dz) && !this.options.has(p) && !this.meshes.has(key(p))) {
                        continue
                    }
                    this.markDirty(p, now)
                }
            }
        }
    }

    private markDirty(pos: MapblockPosition, since: number) {
        const k = key(pos)
        // an already dirty mapblock keeps its time, constant changes around it don't delay it forever
        if (!this.dirty.has(k)) {
            this.dirty.set(k, { pos, since })
        }
    }

    /**
     * Releases the meshes out of range and builds the due meshes in range, nearest first, as long
     * as `proceed` returns true (time budget).
     */
    process(center: MapblockPosition, range: number, now: number, proceed: () => boolean): void {
        const distance = (p: MapblockPosition) => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)

        for (const [k, entry] of this.meshes) {
            if (distance(entry.pos) > range + this.margin) {
                this.options.unmesh(entry.mesh)
                this.meshes.delete(k)
                // built again once it is back in range
                if (this.options.has(entry.pos)) {
                    this.markDirty(entry.pos, -Infinity)
                }
            }
        }

        const due = [...this.dirty.values()]
            .filter(d => now - d.since >= this.settle && distance(d.pos) <= range)
            .sort((a, b) => distance(a.pos) - distance(b.pos))
        for (const { pos } of due) {
            if (!proceed()) {
                return
            }
            const k = key(pos)
            this.dirty.delete(k)
            const old = this.meshes.get(k)
            if (old) {
                this.options.unmesh(old.mesh)
                this.meshes.delete(k)
            }
            if (this.options.has(pos)) {
                this.meshes.set(k, { pos, mesh: this.options.mesh(pos) })
            }
        }
        // removed mapblocks out of range don't need anything anymore
        for (const [k, d] of this.dirty) {
            if (!this.options.has(d.pos) && !this.meshes.has(k)) {
                this.dirty.delete(k)
            }
        }
    }

    stats(): { meshed: number, pending: number } {
        return { meshed: this.meshes.size, pending: this.dirty.size }
    }

    dispose(): void {
        for (const { mesh } of this.meshes.values()) {
            this.options.unmesh(mesh)
        }
        this.meshes.clear()
        this.dirty.clear()
    }
}
