import { Vector3 } from "three"
import { describe, expect, it } from "vitest"
import { lookDirection, lookToQuaternion, toScenePosition } from "./camera.js"

/** the look direction of the camera in engine coordinates */
function cameraDirection(yaw: number, pitch: number) {
    const d = new Vector3(0, 0, -1).applyQuaternion(lookToQuaternion(yaw, pitch))
    return { x: -d.x, y: d.y, z: d.z }
}

describe("camera orientation in the engine's convention", () => {
    it.each([
        [0, 0, { x: 0, y: 0, z: 1 }],
        [90, 0, { x: -1, y: 0, z: 0 }],
        [180, 0, { x: 0, y: 0, z: -1 }],
        [-90, 0, { x: 1, y: 0, z: 0 }],
        [0, 90, { x: 0, y: -1, z: 0 }],
        [0, -45, { x: 0, y: Math.SQRT1_2, z: Math.SQRT1_2 }]
    ])("yaw %i, pitch %i", (yaw, pitch, expected) => {
        const d = cameraDirection(yaw, pitch)
        const e = lookDirection(yaw, pitch)
        for (const axis of ["x", "y", "z"] as const) {
            expect(d[axis]).toBeCloseTo(expected[axis])
            expect(e[axis]).toBeCloseTo(expected[axis])
        }
    })

    it("keeps the horizon level", () => {
        const up = new Vector3(0, 1, 0).applyQuaternion(lookToQuaternion(37, 20))
        const right = new Vector3(1, 0, 0).applyQuaternion(lookToQuaternion(37, 20))
        expect(right.y).toBeCloseTo(0)
        expect(up.y).toBeGreaterThan(0)
    })

    it("mirrors x for the scene", () => {
        expect(toScenePosition({ x: 3, y: 4, z: 5 }).toArray()).toEqual([-3, 4, 5])
    })
})
