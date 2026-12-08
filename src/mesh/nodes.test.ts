import { describe, expect, it } from "vitest"
import type { NodeBox, NodeDefinition } from "../types.js"
import { NodeRegistry } from "./nodes.js"

const base = { paramtype: "light", paramtype2: "none", light_source: 0, groups: null } as const

const definitions: NodeDefinition[] = [
    { ...base, name: "air", drawtype: "airlike" },
    { ...base, name: "stone", drawtype: "normal", paramtype: "none", tiles: ["stone.png"] },
    // the liquids reference each other
    {
        ...base, name: "water_source", drawtype: "liquid", tiles: ["water.png"],
        liquid_alternative_source: "water_source", liquid_alternative_flowing: "water_flowing"
    },
    {
        ...base, name: "water_flowing", drawtype: "flowingliquid", special_tiles: ["water.png", "water.png"],
        liquid_alternative_source: "water_source", liquid_alternative_flowing: "water_flowing"
    }
]

function setup() {
    const requested: string[] = []
    const nodes = new NodeRegistry(async name => {
        requested.push(name)
        return definitions.find(def => def.name === name) ?? null
    }, { getTile: () => 0 })
    return { nodes, requested }
}

describe("NodeRegistry", () => {
    it("fetches the definitions on demand", async () => {
        const { nodes, requested } = setup()
        await nodes.ensure(["stone"])
        expect(requested).toEqual(["stone"])
        expect(nodes.infos[nodes.getId("stone")]!.drawtype).toBe("normal")
        expect(nodes.infos[nodes.getId("stone")]!.def).toBe(definitions[1])
    })

    it("requests every definition only once", async () => {
        const { nodes, requested } = setup()
        await Promise.all([nodes.ensure(["stone", "air"]), nodes.ensure(["stone"])])
        await nodes.ensure(["air", "stone", "unknown", "unknown"])
        await nodes.ensure(["unknown"])
        expect(requested.sort()).toEqual(["air", "stone", "unknown"])
    })

    it("fetches the referenced liquid alternatives", async () => {
        const { nodes, requested } = setup()
        await nodes.ensure(["water_source"])
        expect(requested.sort()).toEqual(["water_flowing", "water_source"])
        expect(nodes.infos[nodes.getId("water_flowing")]!.drawtype).toBe("flowingliquid")
    })

    it("falls back to a placeholder for unknown nodes and to the built-in air", async () => {
        const { nodes } = setup()
        await nodes.ensure(["missing"])
        expect(nodes.infos[nodes.getId("missing")]!.def.tiles).toEqual(["unknown_node.png"])

        const empty = new NodeRegistry(async () => null, { getTile: () => 0 })
        await empty.ensure(["air"])
        expect(empty.infos[empty.airId]!.isAir).toBe(true)
        expect(empty.infos[empty.airId]!.drawtype).toBe("airlike")
    })
})

describe("collision box", () => {
    const slab: NodeBox = { type: "fixed", fixed: [-0.5, -0.5, -0.5, 0.5, 0, 0.5] }
    const collisionDefs: NodeDefinition[] = [
        { ...base, name: "air", drawtype: "airlike", walkable: false },
        { ...base, name: "stone", drawtype: "normal" },
        { ...base, name: "grass", drawtype: "plantlike", walkable: false },
        { ...base, name: "slab", drawtype: "nodebox", paramtype2: "facedir", node_box: slab },
        {
            ...base, name: "door", drawtype: "mesh", paramtype2: "facedir",
            collision_box: { type: "fixed", fixed: [-0.5, -0.5, -0.5, 0.5, 1.5, -0.375] }
        },
        {
            ...base, name: "slab_override", drawtype: "nodebox", node_box: slab,
            collision_box: { type: "fixed", fixed: [-0.5, -0.5, -0.5, 0.5, -0.25, 0.5] }
        },
        // a collision_box without fixed boxes falls back to the node_box
        { ...base, name: "slab_regular", drawtype: "nodebox", node_box: slab, collision_box: { type: "regular" } },
        {
            ...base, name: "snow", drawtype: "nodebox", paramtype2: "leveled",
            node_box: { type: "leveled", fixed: [-0.5, -0.5, -0.5, 0.5, -0.25, 0.5] }
        }
    ]

    async function load(...names: string[]) {
        const nodes = new NodeRegistry(async name => collisionDefs.find(def => def.name === name) ?? null,
            { getTile: () => 0 })
        await nodes.ensure(names)
        const info = (name: string) => nodes.infos[nodes.getId(name)]!
        return { nodes, info }
    }

    it("resolves the collision shape", async () => {
        const { info } = await load(...collisionDefs.map(def => def.name), "unknown")
        expect(info("air").collisionBox).toBeNull()
        expect(info("grass").collisionBox).toBeNull()
        expect(info("stone").collisionBox!.type).toBe("regular")
        expect(info("unknown").collisionBox!.type).toBe("regular")
        expect(info("slab").collisionBox).toBe(info("slab").nodeBox)
        expect(info("door").collisionBox!.fixed).toEqual([[-0.5, -0.5, -0.5, 0.5, 1.5, -0.375]])
        expect(info("slab_override").collisionBox!.fixed).toEqual([[-0.5, -0.5, -0.5, 0.5, -0.25, 0.5]])
        expect(info("slab_regular").collisionBox).toBe(info("slab_regular").nodeBox)
    })

    it("tracks the largest overhang", async () => {
        const { nodes, info } = await load("stone", "slab", "air", "grass", "door")
        info("stone"); info("slab"); info("air"); info("grass")
        expect(nodes.maxCollisionOverhang).toBe(0)

        info("door")
        expect(nodes.maxCollisionOverhang).toBe(1)

        const leveled = await load("snow")
        leveled.info("snow")
        expect(leveled.nodes.maxCollisionOverhang).toBeCloseTo(127 / 64 - 1)
    })
})
