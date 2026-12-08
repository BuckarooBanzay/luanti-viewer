import { describe, expect, it } from "vitest"
import { MAPBLOCK_VOLUME, ParsedMapblock, getNodeIndex } from "./mapblock.js"
import { createNeighborhood, paddedIndex } from "./mesh/mesher.js"
import { CONTENT_IGNORE, NodeRegistry } from "./mesh/nodes.js"
import type { NodeDefinition } from "./types.js"
import { World } from "./world.js"

function createBlock(names: string[], fill: (x: number, y: number, z: number) => [id: number, param1: number, param2: number]) {
    const ids = new Uint16Array(MAPBLOCK_VOLUME), param1 = new Uint8Array(MAPBLOCK_VOLUME), param2 = new Uint8Array(MAPBLOCK_VOLUME)
    for (let z = 0; z < 16; z++) {
        for (let y = 0; y < 16; y++) {
            for (let x = 0; x < 16; x++) {
                const i = getNodeIndex(x, y, z);
                [ids[i], param1[i], param2[i]] = fill(x, y, z)
            }
        }
    }
    // content ids of the export: arbitrary numbers per mapblock
    return new ParsedMapblock(ids.map(id => id + 100), param1, param2, new Map(names.map((name, i) => [i + 100, name])))
}

describe("World", () => {
    const nodes = new NodeRegistry(async () => null, { getTile: () => 0 })
    const world = new World(nodes)
    world.set({ x: 0, y: 0, z: 0 }, createBlock(["air", "a", "b"], (x, y, z) => [x === 15 ? 1 : y === 0 ? 2 : 0, x, z]))
    world.set({ x: 1, y: 0, z: 0 }, createBlock(["b", "c"], x => [x === 0 ? 1 : 0, 7, 9]))
    world.set({ x: -1, y: -1, z: -1 }, createBlock(["c"], () => [0, 3, 4]))

    it("knows the loaded mapblocks", () => {
        expect(world.size).toBe(3)
        expect(world.has({ x: 1, y: 0, z: 0 })).toBe(true)
        expect(world.has({ x: 0, y: 1, z: 0 })).toBe(false)
    })

    it("translates the content ids of the mapblocks", () => {
        const nb = createNeighborhood()
        world.fillNeighborhood({ x: 0, y: 0, z: 0 }, nb)
        const name = (x: number, y: number, z: number) => nodes.infos[nb.ids[paddedIndex(x, y, z)]!]!.name
        expect(name(15, 5, 5)).toBe("a")
        expect(name(3, 0, 5)).toBe("b")
        expect(name(3, 5, 5)).toBe("air")
        expect(nb.param1[paddedIndex(3, 5, 9)]).toBe(3)
        expect(nb.param2[paddedIndex(3, 5, 9)]).toBe(9)
    })

    it("reports solid nodes across mapblock borders", async () => {
        const registry = new NodeRegistry(async name => ({
            name, drawtype: "normal", paramtype: "none", paramtype2: "none", light_source: 0, groups: null,
            walkable: name === "air" ? false : name !== "ghost"
        }), { getTile: () => 0 })
        await registry.ensure(["air", "stone", "ghost"])
        const w = new World(registry)
        w.set({ x: 0, y: 0, z: 0 }, createBlock(["air", "stone", "ghost"], (x, y) => [y === 0 ? 1 : x === 3 ? 2 : 0, 0, 0]))
        const solid = (x: number, y: number, z: number) => w.solidBoxes.boxes(x, y, z).length > 0
        const obstacle = (x: number, y: number, z: number) => w.obstacleBoxes.boxes(x, y, z).length > 0
        expect(solid(5, 0, 5)).toBe(true)
        expect(solid(5, 1, 5)).toBe(false)
        // not walkable
        expect(solid(3, 1, 5)).toBe(false)
        // not loaded
        expect(solid(16, 0, 0)).toBe(true)
        expect(solid(-1, 0, 0)).toBe(true)

        // obstacles of the flying camera: the same nodes, but nothing outside of the loaded mapblocks
        expect(obstacle(5, 0, 5)).toBe(true)
        expect(obstacle(5, 1, 5)).toBe(false)
        expect(obstacle(3, 1, 5)).toBe(false)
        expect(obstacle(16, 0, 0)).toBe(false)
        expect(obstacle(-1, 0, 0)).toBe(false)
    })

    it("returns the collision boxes of the nodes", async () => {
        const base = { paramtype: "light", paramtype2: "none", light_source: 0, groups: null } as const
        const defs: NodeDefinition[] = [
            { ...base, name: "air", drawtype: "airlike", walkable: false },
            { ...base, name: "stone", drawtype: "normal" },
            { ...base, name: "grass", drawtype: "plantlike", walkable: false },
            {
                ...base, name: "slab", drawtype: "nodebox", paramtype2: "facedir",
                node_box: { type: "fixed", fixed: [-0.5, -0.5, -0.5, 0.5, 0, 0.5] }
            },
            {
                ...base, name: "fence", drawtype: "nodebox", connects_to: ["fence"],
                node_box: {
                    type: "connected",
                    fixed: [-0.125, -0.5, -0.125, 0.125, 0.5, 0.125],
                    connect_right: [0.125, 0, -0.0625, 0.5, 0.25, 0.0625],
                    connect_left: [-0.5, 0, -0.0625, -0.125, 0.25, 0.0625]
                }
            }
        ]
        const registry = new NodeRegistry(async name => defs.find(def => def.name === name) ?? null, { getTile: () => 0 })
        await registry.ensure(defs.map(def => def.name))
        const w = new World(registry)
        const names = defs.map(def => def.name)
        // y = 0: stone floor, y = 1: grass at x = 1, slabs at x = 2 (param2 = 20: upside down) and x = 3,
        // fences at x = 14 and 15 (connected across the mapblock border to x = 16)
        w.set({ x: 0, y: 0, z: 0 }, createBlock(names, (x, y) => {
            if (y === 0) return [1, 0, 0]
            if (y !== 1) return [0, 0, 0]
            if (x === 1) return [2, 0, 0]
            if (x === 2) return [3, 0, 20]
            if (x === 3) return [3, 0, 0]
            return [x >= 14 ? 4 : 0, 0, 0]
        }))
        w.set({ x: 1, y: 0, z: 0 }, createBlock(names, (x, y) => [y === 1 && x === 0 ? 4 : 0, 0, 0]))

        const solid = w.solidBoxes, obstacles = w.obstacleBoxes
        const full = [[-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]]
        expect(solid.boxes(5, 0, 5)).toEqual(full)
        expect(solid.boxes(5, 1, 5)).toEqual([])
        expect(solid.boxes(1, 1, 0)).toEqual([])
        expect(solid.boxes(3, 1, 0)).toEqual([[-0.5, -0.5, -0.5, 0.5, 0, 0.5]])
        expect(solid.boxes(2, 1, 0).map(box => box.map(v => Math.round(v * 1000) / 1000 + 0)))
            .toEqual([[-0.5, 0, -0.5, 0.5, 0.5, 0.5]])
        // cached per id and param2
        expect(solid.boxes(3, 1, 7)).toBe(solid.boxes(3, 1, 0))

        // fences: connected to the right (x+) and left (x-) neighbors
        const post = [-0.125, -0.5, -0.125, 0.125, 0.5, 0.125]
        const right = [0.125, 0, -0.0625, 0.5, 0.25, 0.0625], left = [-0.5, 0, -0.0625, -0.125, 0.25, 0.0625]
        expect(solid.boxes(14, 1, 0)).toEqual([post, right])
        expect(solid.boxes(15, 1, 0)).toEqual([post, left, right])
        expect(solid.boxes(16, 1, 0)).toEqual([post, left])
        // without the neighbor mapblock the fence does not connect to it
        w.delete({ x: 1, y: 0, z: 0 })
        expect(solid.boxes(15, 1, 0)).toEqual([post, left])

        // not loaded: full nodes for the player, free for the camera
        expect(solid.boxes(16, 0, 0)).toEqual(full)
        expect(solid.boxes(-1, 0, 0)).toEqual(full)
        expect(obstacles.boxes(16, 0, 0)).toEqual([])
        expect(obstacles.boxes(5, 0, 5)).toEqual(full)
        expect(obstacles.boxes(3, 1, 0)).toEqual([[-0.5, -0.5, -0.5, 0.5, 0, 0.5]])
    })

    it("copies the adjacent nodes of the neighbors", () => {
        const nb = createNeighborhood()
        world.fillNeighborhood({ x: 0, y: 0, z: 0 }, nb)
        const name = (x: number, y: number, z: number) => nodes.infos[nb.ids[paddedIndex(x, y, z)]!]!.name
        // face neighbor at x+
        expect(name(16, 4, 4)).toBe("c")
        expect(nb.param1[paddedIndex(16, 4, 4)]).toBe(7)
        expect(nb.param2[paddedIndex(16, 15, 0)]).toBe(9)
        // corner neighbor
        expect(name(-1, -1, -1)).toBe("c")
        expect(nb.param1[paddedIndex(-1, -1, -1)]).toBe(3)
        // not loaded
        expect(nb.ids[paddedIndex(-1, 4, 4)]).toBe(CONTENT_IGNORE)
        expect(nb.ids[paddedIndex(4, 16, 4)]).toBe(CONTENT_IGNORE)
        expect(nb.ids[paddedIndex(-1, -1, 0)]).toBe(CONTENT_IGNORE)
    })

    it("removes mapblocks", () => {
        const other = new World(nodes)
        other.set({ x: 0, y: 0, z: 0 }, createBlock(["air"], () => [0, 0, 0]))
        other.delete({ x: 0, y: 0, z: 0 })
        expect(other.size).toBe(0)
        expect(other.has({ x: 0, y: 0, z: 0 })).toBe(false)
    })

    it("resets the arrays between calls", () => {
        const nb = createNeighborhood()
        world.fillNeighborhood({ x: 0, y: 0, z: 0 }, nb)
        world.fillNeighborhood({ x: 5, y: 5, z: 5 }, nb)
        expect(nb.ids.every(id => id === CONTENT_IGNORE)).toBe(true)
    })
})
