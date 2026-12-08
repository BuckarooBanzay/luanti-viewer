import { describe, expect, it } from "vitest"
import type { NodeDefinition } from "../types.js"
import { getFaceDir, getWallMounted, nodeboxConnects, resolveNodeBoxes, UNIT_BOX } from "./nodebox.js"
import { NodeRegistry } from "./nodes.js"

const base = { paramtype: "light", paramtype2: "none", light_source: 0, groups: null } as const

const definitions: NodeDefinition[] = [
    { ...base, name: "stone", drawtype: "normal", groups: { stone: 1 } },
    {
        ...base, name: "slab", drawtype: "nodebox", paramtype2: "facedir",
        node_box: { type: "fixed", fixed: [-0.5, -0.5, -0.5, 0.5, 0, 0.5] }
    },
    {
        ...base, name: "snow", drawtype: "nodebox", paramtype2: "leveled",
        node_box: { type: "leveled", fixed: [-0.5, -0.5, -0.5, 0.5, -0.25, 0.5] }
    },
    {
        ...base, name: "torch", drawtype: "nodebox", paramtype2: "wallmounted",
        node_box: {
            type: "wallmounted",
            wall_top: [-0.1, 0.4, -0.1, 0.1, 0.5, 0.1],
            wall_bottom: [-0.1, -0.5, -0.1, 0.1, -0.4, 0.1],
            wall_side: [-0.5, -0.1, -0.1, -0.4, 0.1, 0.1]
        }
    },
    {
        ...base, name: "fence", drawtype: "nodebox", connects_to: ["fence", "group:stone"],
        node_box: {
            type: "connected",
            fixed: [-0.1, -0.5, -0.1, 0.1, 0.5, 0.1],
            connect_left: [-0.5, 0, -0.05, -0.1, 0.2, 0.05],
            disconnected: [-0.2, -0.5, -0.2, 0.2, -0.4, 0.2]
        }
    },
    {
        ...base, name: "wall", drawtype: "nodebox", connects_to: ["stone"],
        node_box: { type: "connected", fixed: [-0.2, -0.5, -0.2, 0.2, 0.5, 0.2] }
    }
]

async function setup() {
    const nodes = new NodeRegistry(async name => definitions.find(def => def.name === name) ?? null,
        { getTile: () => 0 })
    await nodes.ensure(definitions.map(def => def.name))
    return (name: string) => nodes.infos[nodes.getId(name)]!
}

function rounded(boxes: number[][]): number[][] {
    return boxes.map(box => box.map(v => Math.round(v * 1000) / 1000 + 0))
}

describe("resolveNodeBoxes", () => {
    it("rotates fixed boxes by facedir", async () => {
        const info = (await setup())("slab")
        expect(resolveNodeBoxes(info.nodeBox!, info, 0, 0)).toEqual([[-0.5, -0.5, -0.5, 0.5, 0, 0.5]])
        // facedir 20: upside down
        expect(rounded(resolveNodeBoxes(info.nodeBox!, info, 20, 0))).toEqual([[-0.5, 0, -0.5, 0.5, 0.5, 0.5]])
    })

    it("uses the level stored in param2", async () => {
        const info = (await setup())("snow")
        expect(resolveNodeBoxes(info.nodeBox!, info, 0, 0)).toEqual([[-0.5, -0.5, -0.5, 0.5, -0.25, 0.5]])
        expect(resolveNodeBoxes(info.nodeBox!, info, 32, 0)).toEqual([[-0.5, -0.5, -0.5, 0.5, 0, 0.5]])
    })

    it("selects the wallmounted box", async () => {
        const info = (await setup())("torch")
        expect(resolveNodeBoxes(info.nodeBox!, info, 0, 0)).toEqual([[-0.1, 0.4, -0.1, 0.1, 0.5, 0.1]])
        expect(resolveNodeBoxes(info.nodeBox!, info, 1, 0)).toEqual([[-0.1, -0.5, -0.1, 0.1, -0.4, 0.1]])
        expect(resolveNodeBoxes(info.nodeBox!, info, 3, 0)).toEqual([[-0.5, -0.1, -0.1, -0.4, 0.1, 0.1]])
        // wall at x+
        expect(rounded(resolveNodeBoxes(info.nodeBox!, info, 2, 0))).toEqual([[0.4, -0.1, -0.1, 0.5, 0.1, 0.1]])
    })

    it("adds the boxes of the connected sides", async () => {
        const info = (await setup())("fence")
        expect(resolveNodeBoxes(info.nodeBox!, info, 0, 0)).toEqual([
            [-0.1, -0.5, -0.1, 0.1, 0.5, 0.1], [-0.2, -0.5, -0.2, 0.2, -0.4, 0.2]
        ])
        // bit 3: left
        expect(resolveNodeBoxes(info.nodeBox!, info, 0, 1 << 3)).toEqual([
            [-0.1, -0.5, -0.1, 0.1, 0.5, 0.1], [-0.5, 0, -0.05, -0.1, 0.2, 0.05]
        ])
    })

    it("falls back to a full node", async () => {
        const info = (await setup())("stone")
        expect(resolveNodeBoxes({ ...info.nodeBox!, type: "regular" } as never, info, 0, 0)).toEqual([UNIT_BOX])
    })
})

describe("param2", () => {
    it("reads facedir and wallmounted", async () => {
        const get = await setup()
        expect(getFaceDir(get("slab"), 0xe5, true)).toBe(5)
        expect(getFaceDir(get("torch"), 1, false)).toBe(0)
        expect(getWallMounted(get("torch"), 4)).toBe(4)
        expect(getWallMounted(get("slab"), 4)).toBe(0)
    })
})

describe("nodeboxConnects", () => {
    it("connects by name and group, both connected nodeboxes have to agree", async () => {
        const get = await setup()
        expect(nodeboxConnects(get("fence"), get("fence"))).toBe(true)
        expect(nodeboxConnects(get("fence"), get("stone"))).toBe(true)
        expect(nodeboxConnects(get("fence"), get("slab"))).toBe(false)
        expect(nodeboxConnects(get("wall"), get("stone"))).toBe(true)
        // the fence does not list the wall
        expect(nodeboxConnects(get("wall"), get("fence"))).toBe(false)
    })
})
