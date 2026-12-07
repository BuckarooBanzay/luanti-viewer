import { Fog, type Group, PerspectiveCamera, Scene, WebGLRenderer } from "three"
import { lookToQuaternion, toScenePosition } from "./camera.js"
import { MAPBLOCK_SIZE, type ParsedMapblock } from "./mapblock.js"
import { buildMapblockGroup, removeMapblockGroup } from "./meshing.js"
import { createNeighborhood, MapblockMesher } from "./mesh/mesher.js"
import { NodeRegistry } from "./mesh/nodes.js"
import { MeshScheduler } from "./scheduler.js"
import { SKY_COLOR, createMediaLoader, startRenderLoop, takeScreenshot, timeToDayNightRatio } from "./scene.js"
import { createFullscreen } from "./fullscreen.js"
import { createSky } from "./sky.js"
import type { MapblockPosition, ScreenshotOptions, SkyParameters, WorldView, WorldViewCamera, WorldViewOptions } from "./types.js"
import { World } from "./world.js"

/** time per frame spent on generating meshes (milliseconds) */
const MESH_BUDGET = 8
const MIN_VIEW_RANGE = 1
const MAX_VIEW_RANGE = 32
const FPS_INTERVAL = 500
const MAX_FRAME_TIME = 0.1

const clampRange = (range: number) => Math.min(Math.max(Math.round(range), MIN_VIEW_RANGE), MAX_VIEW_RANGE)

/**
 * Renders mapblocks that are pushed with `setMapblock` from a camera that is set with `setCamera`,
 * for applications that own the world state and the controls (e.g. a game client). Node definitions
 * and media are fetched with the callbacks like in `createView`.
 * All resources are released once the element is removed from the document (or with `dispose`).
 */
export function createWorldView(element: HTMLElement, options: WorldViewOptions): WorldView {
    const container = document.createElement("div")
    container.style.cssText = "position:relative;width:100%;height:100%;overflow:hidden"
    element.appendChild(container)

    let fpsWidget: HTMLDivElement | null = null
    if (options.showFPS) {
        fpsWidget = document.createElement("div")
        fpsWidget.style.cssText = "position:absolute;right:8px;top:8px;padding:4px 8px;border-radius:4px;"
            + "font:12px/1.4 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.55);pointer-events:none"
        fpsWidget.textContent = "-- fps"
        container.appendChild(fpsWidget)
    }

    const renderer = new WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(window.devicePixelRatio)
    renderer.domElement.style.display = "block"
    container.appendChild(renderer.domElement)

    const scene = new Scene()
    scene.fog = new Fog(SKY_COLOR, 1, 2)
    const camera = new PerspectiveCamera(options.fov ?? 72, 1, 0.1, 100)

    let viewRange = clampRange(options.viewRange ?? 8)
    const setViewRange = (range: number) => {
        viewRange = clampRange(range)
        const far = viewRange * MAPBLOCK_SIZE
        const fog = scene.fog as Fog
        fog.near = far * 0.6
        fog.far = far
        camera.far = far + 2 * MAPBLOCK_SIZE
        camera.updateProjectionMatrix()
    }
    setViewRange(viewRange)

    const setFov = (degrees: number) => {
        camera.fov = degrees
        camera.updateProjectionMatrix()
    }

    const setCamera = (c: WorldViewCamera) => {
        toScenePosition(c.position, camera.position)
        lookToQuaternion(c.yaw, c.pitch, camera.quaternion)
    }
    setCamera(options.camera ?? { position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0 })

    const resize = () => {
        const width = Math.max(container.clientWidth, 1)
        const height = Math.max(container.clientHeight, 1)
        renderer.setSize(width, height)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(container)
    resize()

    const fullscreen = createFullscreen(container)

    const media = createMediaLoader(options.getMedia)
    const { materials } = media

    const sky = createSky(scene, media.textures)
    const setSky = (params: SkyParameters | null) => sky.set(params)
    setSky(options.sky ?? null)
    const setSkyColor = (color: string | number | null) =>
        setSky(color === null ? null : { type: "plain", base_color: color })
    const setTimeOfDay = (tod: number) => {
        const ratio = timeToDayNightRatio(tod)
        materials.dayNightRatio.value = ratio
        sky.update(ratio)
    }
    setTimeOfDay(options.timeOfDay ?? 0.5)

    const nodes = new NodeRegistry(async name => {
        try {
            return await options.getNodeDefinitions(name)
        } catch (e) {
            console.error(`[luanti-viewer] failed to load node definition '${name}'`, e)
            return null
        }
    }, materials)
    const world = new World(nodes)
    const mesher = new MapblockMesher(nodes)
    const neighborhood = createNeighborhood()

    const scheduler = new MeshScheduler<Group | null>({
        has: pos => world.has(pos),
        mesh: pos => buildMapblockGroup(scene, world, mesher, neighborhood, materials, pos),
        unmesh: group => removeMapblockGroup(scene, group)
    })

    /** number of the latest update per mapblock that is still being prepared */
    const pendingUpdates = new Map<string, number>()
    let updateCount = 0
    let disposed = false

    const setMapblock = (pos: MapblockPosition, mapblock: ParsedMapblock | null) => {
        const target = { x: pos.x, y: pos.y, z: pos.z }
        const k = `${target.x},${target.y},${target.z}`
        const id = ++updateCount
        pendingUpdates.set(k, id)
        // the node ids are resolved synchronously while meshing, the definitions and models have to be present
        const prepare = mapblock
            ? nodes.ensure(mapblock.nodeNames.values()).then(() => media.prepareModels(nodes, mapblock.nodeNames.values()))
            : Promise.resolve()
        prepare.then(() => {
            // replaced by a newer update of the same mapblock otherwise
            if (pendingUpdates.get(k) !== id || disposed) {
                return
            }
            pendingUpdates.delete(k)
            if (mapblock) {
                world.set(target, mapblock)
            } else {
                world.delete(target)
            }
            scheduler.changed(target, performance.now())
        }).catch(e => {
            if (pendingUpdates.get(k) === id) {
                pendingUpdates.delete(k)
            }
            console.error(`[luanti-viewer] failed to set mapblock (${k})`, e)
        })
    }

    const blockOf = (coordinate: number) => Math.floor((coordinate + 0.5) / MAPBLOCK_SIZE)

    const dispose = () => {
        if (disposed) {
            return
        }
        disposed = true
        renderer.setAnimationLoop(null)
        resizeObserver.disconnect()
        fullscreen.dispose()
        scheduler.dispose()
        sky.dispose()
        materials.dispose()
        renderer.dispose()
        container.remove()
    }

    const start = performance.now()
    let lastFrame = start
    let fpsFrames = 0
    let fpsStart = start
    startRenderLoop(renderer, container, now => {
        if (fpsWidget) {
            fpsFrames++
            if (now - fpsStart >= FPS_INTERVAL) {
                fpsWidget.textContent = `${Math.round(fpsFrames * 1000 / (now - fpsStart))} fps`
                fpsFrames = 0
                fpsStart = now
            }
        }
        const dt = Math.min((now - lastFrame) / 1000, MAX_FRAME_TIME)
        lastFrame = now
        materials.update((now - start) / 1000)
        if (options.onFrame) {
            try {
                options.onFrame(dt, now)
            } catch (e) {
                console.error("[luanti-viewer] onFrame failed", e)
            }
        }
        const center = { x: blockOf(-camera.position.x), y: blockOf(camera.position.y), z: blockOf(camera.position.z) }
        const sliceStart = performance.now()
        scheduler.process(center, viewRange, now, () => performance.now() - sliceStart < MESH_BUDGET)
        renderer.render(scene, camera)
    }, dispose)

    return {
        setMapblock,
        setCamera,
        setFov,
        setViewRange,
        setTimeOfDay,
        setSky,
        setSkyColor,
        screenshot: (screenshotOptions?: ScreenshotOptions) => takeScreenshot(renderer, scene, camera, screenshotOptions),
        setFullscreen: (enabled?: boolean) => fullscreen.set(enabled),
        isFullscreen: fullscreen.isActive,
        stats: () => ({ mapblocks: world.size, ...scheduler.stats() }),
        scene,
        camera,
        renderer,
        canvas: renderer.domElement,
        dispose
    }
}
