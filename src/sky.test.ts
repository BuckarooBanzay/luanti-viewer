import { Color, Vector3 } from "three"
import { describe, expect, it } from "vitest"
import { resolveSky, skyboxFaces, type SkyboxFace } from "./sky.js"

const vertex = (face: SkyboxFace, i: number) =>
    new Vector3(face.positions[i * 3], face.positions[i * 3 + 1], face.positions[i * 3 + 2])
const uv = (face: SkyboxFace, i: number) => [face.uvs[i * 2]!, face.uvs[i * 2 + 1]!] as const

const center = (face: SkyboxFace) => {
    const c = new Vector3()
    for (let i = 0; i < 4; i++) {
        c.add(vertex(face, i))
    }
    return c.divideScalar(4)
}

/** direction in which the uv coordinate `axis` (0 = u, 1 = v with v = 1 at the top of the image) grows */
const uvDirection = (face: SkyboxFace, axis: 0 | 1) => {
    const d = new Vector3()
    for (let i = 0; i < 4; i++) {
        d.addScaledVector(vertex(face, i), uv(face, i)[axis] - 0.5)
    }
    return d.normalize()
}

/** vertices whose uv coordinate `axis` has the given value, as rounded [x, y, z] */
const edge = (face: SkyboxFace, axis: 0 | 1, value: number) =>
    [0, 1, 2, 3].filter(i => uv(face, i)[axis] === value).map(i => vertex(face, i).toArray().map(Math.round))

describe("skyboxFaces", () => {
    const faces = skyboxFaces()
    const [top, bottom, east, west, south, north] = faces

    it("places the faces in the order of set_sky, x is mirrored in the scene", () => {
        expect(faces).toHaveLength(6)
        expect(center(top!).toArray()).toEqual([0, 1, 0])
        expect(center(bottom!).toArray()).toEqual([0, -1, 0])
        // X+ (east) of the engine is -x in the scene
        expect(center(east!).toArray()).toEqual([-1, 0, 0])
        expect(center(west!).toArray()).toEqual([1, 0, 0])
        expect(center(south!).toArray()).toEqual([0, 0, -1])
        expect(center(north!).toArray()).toEqual([0, 0, 1])
    })

    it("turns the front faces to the center", () => {
        for (const face of faces) {
            for (let t = 0; t < face.indices.length; t += 3) {
                const a = vertex(face, face.indices[t]!)
                const b = vertex(face, face.indices[t + 1]!)
                const c = vertex(face, face.indices[t + 2]!)
                const normal = b.sub(a).cross(c.sub(a))
                expect(normal.dot(center(face))).toBeLessThan(0)
            }
        }
    })

    it("shows the images unmirrored from the inside", () => {
        for (const face of faces) {
            // looking at the face from the center: right = forward x up
            const right = center(face).cross(uvDirection(face, 1))
            expect(right.dot(uvDirection(face, 0))).toBeGreaterThan(0)
        }
    })

    it("keeps the side images upright", () => {
        for (const face of [east, west, south, north]) {
            expect(uvDirection(face!, 1).toArray().map(Math.round)).toEqual([0, 1, 0])
        }
    })

    it("aligns the top and bottom images with the east face", () => {
        // the bottom edge of the top texture and the top edge of the bottom texture touch the east face (scene x = -1)
        for (const [x, y] of edge(top!, 1, 0)) {
            expect([x, y]).toEqual([-1, 1])
        }
        for (const [x, y] of edge(bottom!, 1, 1)) {
            expect([x, y]).toEqual([-1, -1])
        }
    })

    it("puts the right edge of the south image to the west", () => {
        // looking south the west (engine -x, scene +x) is on the right
        for (const [x] of edge(south!, 0, 1)) {
            expect(x).toBe(1)
        }
    })
})

describe("resolveSky", () => {
    const textures = ["t.png", "b.png", "e.png", "w.png", "s.png", "n.png"]

    it("defaults to the regular sky", () => {
        expect(resolveSky(null)).toEqual({ type: "regular" })
        expect(resolveSky({})).toEqual({ type: "regular" })
        expect(resolveSky({ base_color: "#000", textures })).toEqual({ type: "regular" })
    })

    it("uses six textures and base_color for a skybox", () => {
        expect(resolveSky({ type: "skybox", base_color: "#bccad8", textures }))
            .toEqual({ type: "skybox", color: new Color("#bccad8"), textures })
    })

    it("falls back to a plain sky without six textures", () => {
        expect(resolveSky({ type: "skybox", base_color: 0x112233, textures: textures.slice(1) }))
            .toEqual({ type: "plain", color: new Color(0x112233) })
        expect(resolveSky({ type: "skybox" })).toEqual({ type: "plain", color: new Color("#ffffff") })
    })

    it("defaults base_color to white", () => {
        expect(resolveSky({ type: "plain" })).toEqual({ type: "plain", color: new Color(1, 1, 1) })
    })
})
