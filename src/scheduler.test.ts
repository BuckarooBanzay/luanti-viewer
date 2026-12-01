import { describe, expect, it } from "vitest"
import { MeshScheduler } from "./scheduler.js"
import type { MapblockPosition } from "./types.js"

const key = (p: MapblockPosition) => `${p.x},${p.y},${p.z}`

function setup(settle = 100) {
    const data = new Set<string>()
    const built: string[] = []
    const released: string[] = []
    const scheduler = new MeshScheduler<string>({
        has: p => data.has(key(p)),
        mesh: p => {
            built.push(key(p))
            return key(p)
        },
        unmesh: m => released.push(m),
        settle
    })
    const set = (p: MapblockPosition, now: number) => {
        data.add(key(p))
        scheduler.changed(p, now)
    }
    const remove = (p: MapblockPosition, now: number) => {
        data.delete(key(p))
        scheduler.changed(p, now)
    }
    return { scheduler, set, remove, built, released }
}

const always = () => true
const origin = { x: 0, y: 0, z: 0 }

describe("MeshScheduler", () => {
    it("waits for the burst to settle and meshes every mapblock once", () => {
        const { scheduler, set, built } = setup()
        set({ x: 0, y: 0, z: 0 }, 0)
        set({ x: 1, y: 0, z: 0 }, 20)
        set({ x: 0, y: 1, z: 0 }, 40)
        scheduler.process(origin, 8, 99, always)
        expect(built).toEqual([])
        scheduler.process(origin, 8, 100, always)
        expect(built).toEqual(["0,0,0"])
        scheduler.process(origin, 8, 140, always)
        expect(built.sort()).toEqual(["0,0,0", "0,1,0", "1,0,0"])
    })

    it("meshes the neighbors of a changed mapblock again", () => {
        const { scheduler, set, built, released } = setup(0)
        set({ x: 0, y: 0, z: 0 }, 0)
        set({ x: 5, y: 0, z: 0 }, 0)
        scheduler.process(origin, 8, 0, always)
        built.length = 0
        set({ x: 1, y: 1, z: 1 }, 1)
        scheduler.process(origin, 8, 1, always)
        // the diagonal neighbor 0,0,0 too, the far 5,0,0 not
        expect(built.sort()).toEqual(["0,0,0", "1,1,1"])
        expect(released).toEqual(["0,0,0"])
    })

    it("removes meshes of removed mapblocks and updates their neighbors", () => {
        const { scheduler, set, remove, built, released } = setup(0)
        set({ x: 0, y: 0, z: 0 }, 0)
        set({ x: 0, y: 0, z: 1 }, 0)
        scheduler.process(origin, 8, 0, always)
        built.length = 0
        remove({ x: 0, y: 0, z: 1 }, 1)
        scheduler.process(origin, 8, 1, always)
        expect(built).toEqual(["0,0,0"])
        expect(released.sort()).toEqual(["0,0,0", "0,0,1"])
        expect(scheduler.stats()).toEqual({ meshed: 1, pending: 0 })
    })

    it("meshes nearest first within the budget and the range", () => {
        const { scheduler, set, built } = setup(0)
        for (const x of [9, 3, 1, 6]) {
            set({ x, y: 0, z: 0 }, 0)
        }
        let budget = 2
        scheduler.process(origin, 7, 0, () => budget-- > 0)
        expect(built).toEqual(["1,0,0", "3,0,0"])
        scheduler.process(origin, 7, 0, always)
        // 9 is out of range, it waits
        expect(built).toEqual(["1,0,0", "3,0,0", "6,0,0"])
        expect(scheduler.stats()).toEqual({ meshed: 3, pending: 1 })
        scheduler.process({ x: 5, y: 0, z: 0 }, 7, 0, always)
        expect(built).toContain("9,0,0")
    })

    it("releases meshes out of range and builds them again when they come back", () => {
        const { scheduler, set, built, released } = setup(0)
        set({ x: 0, y: 0, z: 0 }, 0)
        scheduler.process(origin, 4, 0, always)
        scheduler.process({ x: 10, y: 0, z: 0 }, 4, 1, always)
        expect(released).toEqual(["0,0,0"])
        scheduler.process(origin, 4, 2, always)
        expect(built).toEqual(["0,0,0", "0,0,0"])
    })

    it("keeps the time of a mapblock that changes constantly", () => {
        const { scheduler, set, built } = setup(100)
        for (let t = 0; t <= 100; t += 10) {
            set({ x: 0, y: 0, z: 0 }, t)
        }
        scheduler.process(origin, 8, 100, always)
        expect(built).toEqual(["0,0,0"])
    })

    it("releases everything on dispose", () => {
        const { scheduler, set, released } = setup(0)
        set({ x: 0, y: 0, z: 0 }, 0)
        scheduler.process(origin, 4, 0, always)
        scheduler.dispose()
        expect(released).toEqual(["0,0,0"])
        expect(scheduler.stats()).toEqual({ meshed: 0, pending: 0 })
    })
})
