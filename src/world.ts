import { MAPBLOCK_SIZE, MAPBLOCK_VOLUME, getNodeIndex, type ParsedMapblock } from "./mapblock.js"
import { PADDED_SIZE, type Neighborhood } from "./mesh/mesher.js"
import { CONNECTION_DIRS, nodeboxConnects, resolveNodeBoxes, UNIT_BOX } from "./mesh/nodebox.js"
import { CONTENT_IGNORE, type NodeRegistry } from "./mesh/nodes.js"
import type { CollisionQuery } from "./physics.js"
import type { Box, MapblockPosition } from "./types.js"

type Block = {
    pos: MapblockPosition
    /** internal content ids of the node registry */
    ids: Uint16Array
    param1: Uint8Array
    param2: Uint8Array
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`

const NO_BOXES: readonly Box[] = Object.freeze([])
const FULL_NODE: readonly Box[] = Object.freeze([UNIT_BOX])

/** the loaded mapblocks of a scene */
export class World {
    private readonly blocks = new Map<string, Block>()
    /** resolved collision boxes by `id * 256 + param2` (connected boxes: by `id * 64 + connections`) */
    private readonly boxCache = new Map<number, readonly Box[]>()
    private readonly connectedBoxCache = new Map<number, readonly Box[]>()
    private readonly connectCache = new Map<number, boolean>()

    /** collision of the walking player: positions without a loaded mapblock are full nodes (the player waits for them) */
    readonly solidBoxes: CollisionQuery = { boxes: (x, y, z) => this.boxesAt(x, y, z, FULL_NODE) }
    /** collision of the flying camera: positions without a loaded mapblock are free */
    readonly obstacleBoxes: CollisionQuery = { boxes: (x, y, z) => this.boxesAt(x, y, z, NO_BOXES) }

    constructor(private readonly nodes: NodeRegistry) {}

    get size(): number {
        return this.blocks.size
    }

    /** adds a mapblock, its content ids are translated to the ids of the node registry */
    set(pos: MapblockPosition, mapblock: ParsedMapblock): void {
        const translation = new Map<number, number>()
        for (const [id, name] of mapblock.nodeNames) {
            translation.set(id, this.nodes.getId(name))
        }
        const ids = new Uint16Array(MAPBLOCK_VOLUME)
        for (let i = 0; i < MAPBLOCK_VOLUME; i++) {
            ids[i] = translation.get(mapblock.nodeIds[i]!) ?? CONTENT_IGNORE
        }
        this.blocks.set(key(pos.x, pos.y, pos.z), { pos: { ...pos }, ids, param1: mapblock.param1, param2: mapblock.param2 })
    }

    delete(pos: MapblockPosition): void {
        this.blocks.delete(key(pos.x, pos.y, pos.z))
    }

    has(pos: MapblockPosition): boolean {
        return this.blocks.has(key(pos.x, pos.y, pos.z))
    }

    /** positions of the loaded mapblocks */
    *positions(): IterableIterator<MapblockPosition> {
        for (const block of this.blocks.values()) {
            yield { ...block.pos }
        }
    }

    /**
     * takes a mapblock over from another world with the same node registry (the data is shared, it is never modified),
     * false if it is not loaded there
     */
    copy(pos: MapblockPosition, from: World): boolean {
        const block = from.blocks.get(key(pos.x, pos.y, pos.z))
        if (!block) {
            return false
        }
        this.blocks.set(key(pos.x, pos.y, pos.z), block)
        return true
    }

    /**
     * true if the node at the given node position (engine coordinates) blocks the player:
     * walkable nodes and positions without a loaded mapblock (the player waits for them)
     */
    isSolid(x: number, y: number, z: number): boolean {
        return this.blocksAt(x, y, z, true)
    }

    /**
     * true if a loaded walkable node is at the given node position (engine coordinates),
     * unlike `isSolid` positions without a loaded mapblock are free: the flying camera is not held back by them
     */
    isObstacle(x: number, y: number, z: number): boolean {
        return this.blocksAt(x, y, z, false)
    }

    private blocksAt(x: number, y: number, z: number, unloaded: boolean): boolean {
        const id = this.idAt(x, y, z)
        return id === CONTENT_IGNORE ? unloaded : this.nodes.infos[id]!.walkable
    }

    /** the content id at a node position, CONTENT_IGNORE if the mapblock is not loaded */
    private idAt(x: number, y: number, z: number): number {
        const bx = Math.floor(x / MAPBLOCK_SIZE), by = Math.floor(y / MAPBLOCK_SIZE), bz = Math.floor(z / MAPBLOCK_SIZE)
        const block = this.blocks.get(key(bx, by, bz))
        return block
            ? block.ids[getNodeIndex(x - bx * MAPBLOCK_SIZE, y - by * MAPBLOCK_SIZE, z - bz * MAPBLOCK_SIZE)]!
            : CONTENT_IGNORE
    }

    /** the collision boxes of a node, relative to its center */
    private boxesAt(x: number, y: number, z: number, unloaded: readonly Box[]): readonly Box[] {
        const bx = Math.floor(x / MAPBLOCK_SIZE), by = Math.floor(y / MAPBLOCK_SIZE), bz = Math.floor(z / MAPBLOCK_SIZE)
        const block = this.blocks.get(key(bx, by, bz))
        if (!block) {
            return unloaded
        }
        const index = getNodeIndex(x - bx * MAPBLOCK_SIZE, y - by * MAPBLOCK_SIZE, z - bz * MAPBLOCK_SIZE)
        const id = block.ids[index]!
        if (id === CONTENT_IGNORE) {
            return unloaded
        }
        const info = this.nodes.infos[id]!
        const box = info.collisionBox
        if (!box) {
            return NO_BOXES
        }

        if (box.type === "connected") {
            let connections = 0
            for (let dir = 0; dir < 6; dir++) {
                const [ox, oy, oz] = CONNECTION_DIRS[dir]!
                if (this.connects(id, this.idAt(x + ox, y + oy, z + oz))) {
                    connections |= 1 << dir
                }
            }
            const cacheKey = id * 64 + connections
            let boxes = this.connectedBoxCache.get(cacheKey)
            if (!boxes) {
                boxes = resolveNodeBoxes(box, info, 0, connections)
                this.connectedBoxCache.set(cacheKey, boxes)
            }
            return boxes
        }

        const param2 = block.param2[index]!
        const cacheKey = id * 256 + param2
        let boxes = this.boxCache.get(cacheKey)
        if (!boxes) {
            boxes = box.type === "regular" ? FULL_NODE : resolveNodeBoxes(box, info, param2, 0)
            this.boxCache.set(cacheKey, boxes)
        }
        return boxes
    }

    private connects(from: number, to: number): boolean {
        if (to === CONTENT_IGNORE) {
            return false
        }
        const cacheKey = from * 65536 + to
        let result = this.connectCache.get(cacheKey)
        if (result === undefined) {
            result = nodeboxConnects(this.nodes.infos[from]!, this.nodes.infos[to]!)
            this.connectCache.set(cacheKey, result)
        }
        return result
    }

    /** copies the nodes of a mapblock and the adjacent nodes of its 26 neighbors into the padded arrays */
    fillNeighborhood(pos: MapblockPosition, target: Neighborhood): void {
        target.ids.fill(CONTENT_IGNORE)
        target.param1.fill(0)
        target.param2.fill(0)

        // source ranges per axis for the neighbor at offset -1, 0, 1: [first padded coordinate, first local coordinate, count]
        const ranges = [[0, MAPBLOCK_SIZE - 1, 1], [1, 0, MAPBLOCK_SIZE], [PADDED_SIZE - 1, 0, 1]] as const

        for (let dz = -1; dz <= 1; dz++) {
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const block = this.blocks.get(key(pos.x + dx, pos.y + dy, pos.z + dz))
                    if (!block) {
                        continue
                    }
                    const [tx, sx, nx] = ranges[dx + 1]!
                    const [ty, sy, ny] = ranges[dy + 1]!
                    const [tz, sz, nz] = ranges[dz + 1]!
                    for (let z = 0; z < nz; z++) {
                        for (let y = 0; y < ny; y++) {
                            const source = ((sz + z) * MAPBLOCK_SIZE + sy + y) * MAPBLOCK_SIZE + sx
                            const dest = ((tz + z) * PADDED_SIZE + ty + y) * PADDED_SIZE + tx
                            if (nx === 1) {
                                target.ids[dest] = block.ids[source]!
                                target.param1[dest] = block.param1[source]!
                                target.param2[dest] = block.param2[source]!
                            } else {
                                target.ids.set(block.ids.subarray(source, source + nx), dest)
                                target.param1.set(block.param1.subarray(source, source + nx), dest)
                                target.param2.set(block.param2.subarray(source, source + nx), dest)
                            }
                        }
                    }
                }
            }
        }
    }
}
