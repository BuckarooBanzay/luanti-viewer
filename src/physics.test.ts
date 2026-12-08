import { describe, expect, it } from "vitest"
import { UNIT_BOX } from "./mesh/nodebox.js"
import { PLAYER_HEIGHT, collide, isFree, walk, type CollisionQuery } from "./physics.js"
import type { Box } from "./types.js"

/** a world of full nodes */
function solid(isSolid: (x: number, y: number, z: number) => boolean): CollisionQuery {
    return { boxes: (x, y, z) => isSolid(x, y, z) ? [UNIT_BOX] : [] }
}

/** a floor of nodes at y = 0 (top face at 0.5) and a wall at x = 5 */
const world = solid((x, y) => y <= 0 || x === 5)

describe("collide", () => {
    it("moves freely in the air", () => {
        const r = collide(world, 0, 2, 0, 1, 0.5, -1)
        expect([r.x, r.y, r.z]).toEqual([1, 2.5, -1])
        expect(r.onGround).toBe(false)
    })

    it("lands on the floor even with a large step", () => {
        const r = collide(world, 0, 3, 0, 0, -10, 0)
        expect(r.y).toBeCloseTo(0.5)
        expect(r.onGround).toBe(true)
        expect(r.hitY).toBe(true)
    })

    it("stays on the floor", () => {
        const r = collide(world, 0, 0.5, 0, 0, -0.1, 0)
        expect(r.y).toBeCloseTo(0.5)
        expect(r.onGround).toBe(true)
    })

    it("slides along a wall", () => {
        // the wall face is at x = 4.5, the half width 0.3
        const r = collide(world, 4, 0.5, 0, 2, 0, 1)
        expect(r.x).toBeCloseTo(4.2)
        expect(r.z).toBeCloseTo(1)
        expect(r.hitX).toBe(true)
        expect(r.hitZ).toBe(false)
    })

    it("stops at the wall from the other side", () => {
        const r = collide(world, 6, 0.5, 0, -3, 0, 0)
        expect(r.x).toBeCloseTo(5.8)
    })

    it("hits the ceiling with the top of the box", () => {
        const ceiling = solid((_x, y) => y === 3)
        const r = collide(ceiling, 0, 0.5, 0, 0, 5, 0)
        // the lower face of the node is at 2.5
        expect(r.y).toBeCloseTo(2.5 - PLAYER_HEIGHT)
        expect(r.hitY).toBe(true)
        expect(r.onGround).toBe(false)
    })

    it("does not catch on the edge of a node it only touches", () => {
        // standing next to the wall without overlapping it, walking along z
        const r = collide(world, 4.2, 0.5, 0, 0, 0, 3)
        expect(r.z).toBeCloseTo(3)
    })

    it("is blocked by a node at the corner of the box", () => {
        const pillar = solid((x, y, z) => y <= 0 || (x === 1 && z === 1 && y === 1))
        // box edge reaches into the pillar's column when moving to x = 0.8 (0.8 + 0.3 > 0.5 at z-range 0.7..1.3)
        const r = collide(pillar, 0, 0.5, 1, 1, 0, 0)
        expect(r.x).toBeCloseTo(0.2)
        expect(r.hitX).toBe(true)
    })
})

describe("isFree", () => {
    it("detects overlaps with solid nodes", () => {
        expect(isFree(world, 0, 0.5, 0)).toBe(true)
        expect(isFree(world, 0, 0.4, 0)).toBe(false)
        expect(isFree(world, 4.2, 0.5, 0)).toBe(true)
        expect(isFree(world, 4.3, 0.5, 0)).toBe(false)
    })
})

describe("nodebox collision", () => {
    const SLAB: Box = [-0.5, -0.5, -0.5, 0.5, 0, 0.5]

    /** boxes per node position "x,y,z", a full floor at y = 0 */
    function boxes(nodes: Record<string, Box[]>, overhang = 0): CollisionQuery {
        return {
            boxes: (x, y, z) => y <= 0 ? [UNIT_BOX] : nodes[`${x},${y},${z}`] ?? [],
            overhang
        }
    }

    it("is blocked by a half slab without step-up", () => {
        const r = collide(boxes({ "2,1,0": [SLAB] }), 0, 0.5, 0, 3, 0, 0)
        expect(r.x).toBeCloseTo(1.2)
        expect(r.hitX).toBe(true)
    })

    it("stands on top of a slab", () => {
        const r = collide(boxes({ "0,1,0": [SLAB] }), 0, 2, 0, 0, -3, 0)
        expect(r.y).toBeCloseTo(1)
        expect(r.onGround).toBe(true)
    })

    it("walks under an upside down slab", () => {
        const upper: Box = [-0.5, 0, -0.5, 0.5, 0.5, 0.5]
        // the lower face is at y = 3, the player is 1.77 high: fits standing on the floor (0.5 .. 2.27)
        const world = boxes({ "2,3,0": [upper] })
        const r = collide(world, 0, 0.5, 0, 3, 0, 0)
        expect(r.x).toBeCloseTo(3)
        expect(r.hitX).toBe(false)
        // jumping hits its lower face
        const jump = collide(world, 2, 0.5, 0, 0, 2, 0)
        expect(jump.y).toBeCloseTo(3 - PLAYER_HEIGHT)
        expect(jump.hitY).toBe(true)
    })

    it("passes a thin box it does not overlap on the other axes", () => {
        // a rotated slab: only the half at z > 0
        const r = collide(boxes({ "2,1,0": [[-0.5, -0.5, 0, 0.5, 0.5, 0.5]] }), 0, 0.5, -0.4, 3, 0, 0)
        expect(r.x).toBeCloseTo(3)
        const blocked = collide(boxes({ "2,1,0": [[-0.5, -0.5, 0, 0.5, 0.5, 0.5]] }), 0, 0.5, -0.2, 3, 0, 0)
        expect(blocked.x).toBeCloseTo(1.2)
    })

    it("finds boxes reaching beyond their node", () => {
        // a door at y = 1 reaches up to y = 2.5, its thin box at z = -0.5 .. -0.375
        const door: Box = [-0.5, -0.5, -0.5, 0.5, 1.5, -0.375]
        // walking along z towards the door from z = -2 at the height of its upper half (y = 2 is above the node)
        const world = boxes({ "0,1,0": [door], "0,0,0": [] }, 1)
        const r = collide(world, 0, 2, -2, 0, 0, 3)
        expect(r.z).toBeCloseTo(-0.8)
        expect(r.hitZ).toBe(true)
        // without the overhang the node above the door is not searched
        const missed = collide(boxes({ "0,1,0": [door], "0,0,0": [] }, 0), 0, 2, -2, 0, 0, 3)
        expect(missed.z).toBeCloseTo(1)
    })

    it("collides with the posts and rails of a connected fence", () => {
        const post: Box = [-0.125, -0.5, -0.125, 0.125, 1, 0.125]
        const rail: Box = [0.125, 0.25, -0.0625, 0.5, 1, 0.0625]
        const world = boxes({ "0,1,0": [post, rail], "1,1,0": [post, [-0.5, 0.25, -0.0625, -0.125, 1, 0.0625]] })
        // walking along z through the rail between the posts
        const r = collide(world, 0.5, 0.5, -2, 0, 0, 3)
        expect(r.z).toBeCloseTo(-0.0625 - 0.3)
        // the gap next to the post at x = 0 on the other side is free
        const free = collide(world, -0.5, 0.5, -2, 0, 0, 3)
        expect(free.z).toBeCloseTo(1)
    })

    it("moves out of a box it starts inside of", () => {
        const world = boxes({ "0,1,0": [SLAB] })
        expect(isFree(world, 0, 0.8, 0)).toBe(false)
        const r = collide(world, 0, 0.8, 0, 2, 0, 0)
        expect(r.x).toBeCloseTo(2)
        expect(r.hitX).toBe(false)
        expect(isFree(world, 2, 0.8, 0)).toBe(true)
    })
})

describe("walk", () => {
    const SLAB: Box = [-0.5, -0.5, -0.5, 0.5, 0, 0.5]
    const STAIR: Box[] = [SLAB, [-0.5, 0, 0, 0.5, 0.5, 0.5]]
    // a floor at y = 0 (top at 0.5), a slab at x = 2, a stair at z = 2 (rising towards z+), a full node at x = -2
    const world: CollisionQuery = {
        boxes: (x, y, z) => {
            if (y <= 0) return [UNIT_BOX]
            if (y !== 1) return []
            if (x === 2 && z === 0) return [SLAB]
            if (x === 0 && z === 2) return STAIR
            if (x === -2 && z === 0) return [UNIT_BOX]
            return []
        }
    }

    it("walks up a slab without jumping", () => {
        const r = walk(world, 1, 0.5, 0, 0.5, -0.01, 0, true)
        expect(r.x).toBeCloseTo(1.5)
        expect(r.y).toBeCloseTo(1)
        expect(r.onGround).toBe(true)
        expect(r.hitX).toBe(false)
    })

    it("walks up both steps of a stair", () => {
        let r = walk(world, 0, 0.5, 1, 0, -0.01, 0.4, true)
        expect(r.z).toBeCloseTo(1.4)
        expect(r.y).toBeCloseTo(1)
        r = walk(world, r.x, r.y, r.z, 0, -0.01, 0.4, r.onGround)
        expect(r.z).toBeCloseTo(1.8)
        expect(r.y).toBeCloseTo(1.5)
        expect(r.onGround).toBe(true)
    })

    it("is still blocked by a full node", () => {
        const r = walk(world, -1, 0.5, 0, -0.5, -0.01, 0, true)
        expect(r.x).toBeCloseTo(-1.2)
        expect(r.y).toBeCloseTo(0.5)
        expect(r.hitX).toBe(true)
    })

    it("does not step up while falling or jumping", () => {
        const falling = walk(world, 1, 0.7, 0, 0.5, -0.05, 0, false)
        expect(falling.x).toBeCloseTo(1.2)
        expect(falling.hitX).toBe(true)
        const jumping = walk(world, 1, 0.5, 0, 0.5, 0.05, 0, true)
        expect(jumping.x).toBeCloseTo(1.2)
    })

    it("does not step up under a low ceiling", () => {
        // ceiling at y = 3 (lower face at 2.5): standing on the slab (1 + 1.77) does not fit
        const low: CollisionQuery = { boxes: (x, y, z) => y === 3 ? [UNIT_BOX] : world.boxes(x, y, z) }
        const r = walk(low, 1, 0.5, 0, 0.5, -0.01, 0, true)
        expect(r.x).toBeCloseTo(1.2)
        expect(r.y).toBeCloseTo(0.5)
    })

    it("is the plain collision when nothing blocks", () => {
        expect(walk(world, 0, 0.5, 0, 0.3, -0.01, 0.2, true)).toEqual(collide(world, 0, 0.5, 0, 0.3, -0.01, 0.2))
    })
})
