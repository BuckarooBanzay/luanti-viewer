/**
 * The sky of a view like the engine's `player:set_sky`: the color of the time of day ("regular"),
 * a fixed color ("plain") or six textures around the camera ("skybox").
 */
import {
    BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, FrontSide, Group, Mesh, MeshBasicMaterial,
    NearestMipmapNearestFilter, Vector3, type Camera, type PerspectiveCamera, type Scene, type Texture
} from "three"
import { createTexture } from "./materials.js"
import { skyColorAt } from "./scene.js"
import type { TextureCompositor } from "./texture/compositor.js"
import type { SkyParameters } from "./types.js"

/** a sky with the rules of the engine applied, see `resolveSky` */
export type ResolvedSky =
    | { type: "regular" }
    | { type: "plain", color: Color }
    | { type: "skybox", color: Color, textures: string[] }

/**
 * Applies the rules of the engine to the parameters: a skybox needs exactly six textures and is a plain
 * `base_color` sky otherwise, unknown types are plain too, `base_color` defaults to white.
 */
export function resolveSky(sky: SkyParameters | null | undefined): ResolvedSky {
    const type = sky?.type ?? "regular"
    if (!sky || type === "regular") {
        return { type: "regular" }
    }
    const color = new Color(sky.base_color ?? "#ffffff")
    if (type === "skybox" && sky.textures?.length === 6) {
        return { type: "skybox", color, textures: [...sky.textures] }
    }
    return { type: "plain", color }
}

/** a quad of the skybox in scene coordinates (half size 1, around the origin) */
export type SkyboxFace = {
    /** 4 vertices */
    positions: Float32Array
    /** 4 uvs, v = 0 at the bottom of the image (three.js) */
    uvs: Float32Array
    /** 2 triangles, front faces point to the center */
    indices: Uint16Array
}

type Vec = [number, number, number]

/** Irrlicht's `vector3df::rotateXZBy` (degrees, around the origin) */
function rotateXZ([x, y, z]: Vec, degrees: number): Vec {
    const rad = degrees * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad)
    return [x * cs - z * sn, y, x * sn + z * cs]
}

/** Irrlicht's `vector3df::rotateYZBy` (degrees, around the origin) */
function rotateYZ([x, y, z]: Vec, degrees: number): Vec {
    const rad = degrees * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad)
    return [x, y * cs - z * sn, y * sn + z * cs]
}

/** rotations of the south quad per texture, in the order of `set_sky` (see Sky::render in the engine) */
const FACE_ROTATIONS: readonly ((v: Vec) => Vec)[] = [
    v => rotateXZ(rotateYZ(v, 90), 90), // Y+ top
    v => rotateXZ(rotateYZ(v, -90), 90), // Y- bottom
    v => rotateXZ(v, 90), // X+ east
    v => rotateXZ(v, -90), // X- west
    v => v, // Z- south
    v => rotateXZ(v, 180) // Z+ north
]

/**
 * The six faces of the skybox in the order of the `set_sky` textures, a port of the engine's vertices:
 * the south quad with its uvs rotated into place, x mirrored to the scene (as in `createGeometry`).
 */
export function skyboxFaces(): SkyboxFace[] {
    // engine vertices and irrlicht uvs (v = 0 at the top of the image)
    const quad: Vec[] = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]]
    const quadUvs = [[1, 1], [0, 1], [0, 0], [1, 0]] as const
    return FACE_ROTATIONS.map(rotate => {
        const positions = new Float32Array(12)
        const uvs = new Float32Array(8)
        quad.forEach((vertex, i) => {
            const [x, y, z] = rotate(vertex)
            positions.set([-x, y, z].map(c => Math.round(c * 1e6) / 1e6 + 0), i * 3)
            uvs.set([quadUvs[i]![0], 1 - quadUvs[i]![1]], i * 2)
        })
        // the engine's indices (0 1 2, 0 2 3) with the winding reversed for the mirrored x
        return { positions, uvs, indices: new Uint16Array([0, 2, 1, 0, 3, 2]) }
    })
}

/** sky of a view: owns the background, the fog color and the skybox meshes */
export type SkyController = {
    /** applies new parameters, null for the regular sky; the textures of a skybox are loaded in the background */
    set(sky: SkyParameters | null | undefined): void
    /** the day night ratio (see `timeToDayNightRatio`), sets the color of the regular sky */
    update(dayNightRatio: number): void
    dispose(): void
}

const cameraPosition = new Vector3()

function createSkyboxGroup(textures: Texture[]): Group {
    const group = new Group()
    skyboxFaces().forEach((face, i) => {
        const geometry = new BufferGeometry()
        geometry.setAttribute("position", new BufferAttribute(face.positions, 3))
        geometry.setAttribute("uv", new BufferAttribute(face.uvs, 2))
        geometry.setIndex(new BufferAttribute(face.indices, 1))
        // unlit and never dimmed by the time of day, as in the engine
        const material = new MeshBasicMaterial({
            map: textures[i]!, fog: false, depthTest: false, depthWrite: false, side: FrontSide
        })
        const mesh = new Mesh(geometry, material)
        // drawn first, behind everything else
        mesh.renderOrder = -1
        mesh.frustumCulled = false
        mesh.matrixAutoUpdate = false
        mesh.matrixWorldAutoUpdate = false
        // centered at the camera between its near and far plane, like the engine; runs right before the
        // model view matrix is calculated, so it follows every camera (also the one of a screenshot)
        mesh.onBeforeRender = (_renderer, _scene, camera: Camera) => {
            const perspective = camera as PerspectiveCamera
            const scale = ((perspective.near ?? 0.1) + (perspective.far ?? 2000)) / 2
            cameraPosition.setFromMatrixPosition(camera.matrixWorld)
            mesh.matrixWorld.makeScale(scale, scale, scale).setPosition(cameraPosition)
        }
        group.add(mesh)
    })
    return group
}

function disposeSkyboxGroup(group: Group): void {
    for (const child of group.children) {
        const mesh = child as Mesh<BufferGeometry, MeshBasicMaterial>
        mesh.geometry.dispose()
        mesh.material.map?.dispose()
        mesh.material.dispose()
    }
}

export function createSky(scene: Scene, compositor: TextureCompositor): SkyController {
    const color = new Color()
    scene.background = color
    let current: ResolvedSky = { type: "regular" }
    let ratio = 1
    let skybox: Group | null = null
    /** incremented with every `set`, a skybox that finishes loading after a newer `set` is dropped */
    let generation = 0
    let disposed = false

    const applyColor = () => {
        if (current.type === "regular") {
            skyColorAt(ratio, color)
        } else {
            color.copy(current.color)
        }
        scene.fog?.color.copy(color)
    }

    const replaceSkybox = (group: Group | null) => {
        if (skybox) {
            scene.remove(skybox)
            disposeSkyboxGroup(skybox)
        }
        skybox = group
        if (group) {
            scene.add(group)
        }
    }

    const show = (sky: ResolvedSky, group: Group | null) => {
        current = sky
        replaceSkybox(group)
        applyColor()
    }

    const set = (params: SkyParameters | null | undefined) => {
        const sky = resolveSky(params)
        const id = ++generation
        if (sky.type !== "skybox") {
            show(sky, null)
            return
        }
        // the previous sky stays until the textures are ready
        Promise.all(sky.textures.map(name => compositor.generate(name))).then(images => {
            if (id !== generation || disposed) {
                return
            }
            const textures = images.map(image => {
                const texture = createTexture(image)
                texture.wrapS = ClampToEdgeWrapping
                texture.wrapT = ClampToEdgeWrapping
                texture.minFilter = NearestMipmapNearestFilter
                texture.generateMipmaps = true
                return texture
            })
            show(sky, createSkyboxGroup(textures))
        }).catch(e => {
            console.error("[luanti-viewer] failed to load the skybox textures", e)
            if (id === generation && !disposed) {
                show({ type: "plain", color: sky.color }, null)
            }
        })
    }

    const update = (dayNightRatio: number) => {
        ratio = dayNightRatio
        applyColor()
    }

    const dispose = () => {
        disposed = true
        replaceSkybox(null)
    }

    applyColor()
    return { set, update, dispose }
}
