import type { ParsedMapblock } from "./mapblock.js"

/** all drawtypes of the luanti engine */
export type DrawType =
    | "normal"
    | "airlike"
    | "liquid"
    | "flowingliquid"
    | "glasslike"
    | "glasslike_framed"
    | "glasslike_framed_optional"
    | "allfaces"
    | "allfaces_optional"
    | "torchlike"
    | "signlike"
    | "plantlike"
    | "firelike"
    | "fencelike"
    | "raillike"
    | "nodebox"
    | "mesh"
    | "plantlike_rooted"

export type ParamType = "none" | "light"

export type ParamType2 =
    | "none"
    | "facedir"
    | "4dir"
    | "wallmounted"
    | "meshoptions"
    | "flowingliquid"
    | "leveled"
    | "degrotate"
    | "glasslikeliquidlevel"
    | "color"
    | "colorfacedir"
    | "color4dir"
    | "colorwallmounted"
    | "colordegrotate"

export type TileAnimation =
    | {
        type: "vertical_frames"
        aspect_w?: number
        aspect_h?: number
        /** duration of the whole animation in seconds */
        length?: number
    }
    | {
        type: "sheet_2d"
        frames_w: number
        frames_h: number
        /** duration of a single frame in seconds */
        frame_length: number
    }

export type TileDefinition = {
    name: string
    backface_culling?: boolean
    tileable_vertical?: boolean
    tileable_horizontal?: boolean
    align_style?: "node" | "world" | "user"
    scale?: number
    animation?: TileAnimation
}

/** either a texture name (with optional texture modifiers) or a full tile definition */
export type Tile = string | TileDefinition

/** [x1, y1, z1, x2, y2, z2] */
export type Box = [number, number, number, number, number, number]

/** a single box or a list of boxes */
export type BoxList = Box | Box[]

export type NodeBox =
    | {
        type: "regular"
    }
    | {
        type: "fixed" | "leveled"
        fixed: BoxList
    }
    | {
        type: "connected"
        fixed?: BoxList
        connect_top?: BoxList
        connect_bottom?: BoxList
        connect_front?: BoxList
        connect_back?: BoxList
        connect_left?: BoxList
        connect_right?: BoxList
        disconnected_top?: BoxList
        disconnected_bottom?: BoxList
        disconnected_front?: BoxList
        disconnected_back?: BoxList
        disconnected_left?: BoxList
        disconnected_right?: BoxList
        /** used when no neighbor is connected */
        disconnected?: BoxList
        /** used when no horizontal neighbor is connected */
        disconnected_sides?: BoxList
    }
    | {
        type: "wallmounted"
        wall_top: Box
        wall_bottom: Box
        wall_side: Box
    }

export type Color = {
    r: number
    g: number
    b: number
    a: number
}

export type AlphaMode = "opaque" | "clip" | "blend"

export type NodeDefinition = {
    name: string
    drawtype: DrawType
    paramtype: ParamType
    paramtype2: ParamType2
    light_source: number
    /** the node blocks the player (collision), the engine default is true if absent */
    walkable?: boolean | null
    /** group name -> rating, null if the node has no groups */
    groups: Record<string, number> | null
    /** up to 6 entries, absent on airlike nodes */
    tiles?: Tile[] | null
    /** additional tiles used by flowing liquids, rooted plants and framed glass */
    special_tiles?: Tile[] | null
    /** engine default depends on the drawtype if absent, the boolean form is the legacy api */
    use_texture_alpha?: AlphaMode | boolean | null
    /** scale factor for plants, signs, torches and meshes, defaults to 1 */
    visual_scale?: number | null
    /** colorstring the textures are multiplied with */
    color?: string | Color | null
    /** only present for drawtype "nodebox" */
    node_box?: NodeBox | null
    /** collision shape, same format as node_box; falls back to node_box (drawtype "nodebox") or a full node if absent */
    collision_box?: NodeBox | null
    /** selection (pointing) shape, same format as node_box */
    selection_box?: NodeBox | null
    /** mesh file name (.obj / .b3d), only present for drawtype "mesh" */
    mesh?: string | null
    /** node names or "group:<name>", only present for connected nodeboxes */
    connects_to?: string[] | null
    /** only present on liquids */
    liquid_alternative_source?: string | null
    liquid_alternative_flowing?: string | null
    /** defaults to 8 */
    liquid_range?: number | null
    post_effect_color?: Color | null
}

export type MapblockPosition = {
    x: number,
    y: number,
    z: number
}

/**
 * Sky of a view like the engine's `player:set_sky`, the fields follow the lua table, e.g.
 * `{ type: "skybox", base_color: "#bccad8", textures: ["sky_top.png", ...] }`
 */
export type SkyParameters = {
    /**
     * "regular": the sky color follows the time of day, `base_color` is ignored (default)
     * "skybox": six textures around the camera (not dimmed at night), `base_color` is the fog color;
     *           a plain sky without exactly six textures
     * "plain": `base_color` as sky and fog color
     */
    type?: "regular" | "skybox" | "plain"
    /** css color or number, defaults to "#ffffff" as in the engine */
    base_color?: string | number
    /**
     * six texture strings (modifiers allowed) in the order of the engine:
     * Y+ (top), Y- (bottom), X+ (east), X- (west), Z- (south), Z+ (north);
     * the top and bottom textures are oriented in-line with the east face (the bottom edge of the top
     * texture and the top edge of the bottom texture touch the east face)
     */
    textures?: string[]
}

export type ViewerCamera = {
    position: { x: number, y: number, z: number }
    target: { x: number, y: number, z: number }
}

export type ViewerOptions = {
    /** fetches the definition of a single node, null if the node is unknown, called once per node name */
    getNodeDefinitions(nodename: string): Promise<NodeDefinition|null>
    getMapblock(pos: MapblockPosition): Promise<ParsedMapblock|null>
    /** fetches a texture (.png) or model (.obj / .b3d) by its file name, null if it does not exist */
    getMedia(filename: string): Promise<Blob|null>
    /**
     * bounds of the scene, mapblocks outside of them are never requested,
     * required unless `viewRange` is set
     */
    minPos?: MapblockPosition,
    maxPos?: MapblockPosition
    /**
     * Radius around the camera in mapblocks: only the mapblocks in range are loaded and rendered,
     * they are unloaded again once the camera moved away. Clamped to 4..20.
     * The whole scene between `minPos` and `maxPos` is loaded if not set.
     */
    viewRange?: number|null
    /** initial camera position and the point it looks at in node coordinates, defaults to an overview of the scene */
    camera?: ViewerCamera
    /** show a widget that displays the current fps, defaults to false */
    showFPS?: boolean|null
    /** initial time of day, see `Viewer.setTimeOfDay`, defaults to 0.5 (noon) */
    timeOfDay?: number|null
    /** initial sky, see `Viewer.setSky`, defaults to the regular sky */
    sky?: SkyParameters|null
    /**
     * start in the walking mode: gravity and collision with the terrain instead of the free flying camera,
     * opt-in, defaults to false
     */
    collision?: boolean|null
    /**
     * let the free flying camera pass through the terrain, defaults to false: the camera is stopped by
     * walkable nodes (as full nodes) and only passes through mapblocks that are not loaded
     */
    noclip?: boolean|null
    /** speed of the free flying camera in nodes per second (doubled with the fast key), defaults to 50 */
    moveSpeed?: number|null
    /** speed in the walking mode in nodes per second (doubled with the fast key), defaults to 4.5 */
    walkSpeed?: number|null
    /**
     * On-screen controls for touch devices, shown after a tap into the view: a joystick on the left half,
     * drag to look around and buttons for up/down, fast, noclip and the walking mode. Touches scroll the page
     * as usual until then and after the controls are closed. Defaults to true.
     */
    touchControls?: boolean|null
    /**
     * show a button in the top right corner that toggles fullscreen (also the F key while the mouse is captured),
     * defaults to true; the button is left out where the browser does not support fullscreen (e.g. iPhones)
     */
    fullscreenButton?: boolean|null

    /** callbacks for changes in the viewer */
    events?: {
        /**
         * called with the camera position and a point it looks at (node coordinates) once it is set up
         * and after every frame in which it moved or turned, can be passed as `camera` to restore the view
         */
        camera?(camera: ViewerCamera): void
    }
}

/**
 * light of an exported scene:
 * "baked" - unlit materials with the light of the viewer in the vertex colors, looks like the viewer
 * "raw" - lit (PBR) materials without any light in the vertex colors, for renderers with their own lighting (e.g. Cycles)
 */
export type ExportMode = "baked" | "raw"

/** options of `Viewer.exportGLTF` */
export type ExportOptions = {
    /**
     * area to export in mapblock coordinates (both inclusive), defaults to the loaded mapblocks,
     * mapblocks in the area that are not loaded are fetched with `getMapblock`
     */
    minPos?: MapblockPosition
    maxPos?: MapblockPosition
    /** defaults to "baked" */
    mode?: ExportMode
    /** time of day of the baked light (see `Viewer.setTimeOfDay`), defaults to the current one */
    timeOfDay?: number
    /**
     * raw mode: emission strength of light sources (nodes with a `light_source`), their texture is emitted
     * with the brightness of their light level times this factor, defaults to 1 (as bright as the texture),
     * higher values light up the surroundings in renderers like Cycles
     */
    emissiveStrength?: number
    /** include the current camera, defaults to true */
    camera?: boolean
    /** binary glTF (.glb) with embedded textures, otherwise .gltf with the textures as data urls, defaults to true */
    binary?: boolean
}

/** options of `Viewer.screenshot` and `NodeViewer.screenshot` */
export type ScreenshotOptions = {
    /**
     * size of the image in pixels, defaults to the size of the view times the device pixel ratio,
     * if only one of them is given the other one follows the aspect ratio of the view
     */
    width?: number
    height?: number
}

/** handle of a view, returned by `createView` */
export type Viewer = {
    /**
     * set time of day, range from 0 to 1 (0 = midnight, 0.5 = noon, as in the engine),
     * sets the lighting of the scene accordingly
     */
    setTimeOfDay(tod: number): void
    /**
     * sets the sky like `player:set_sky` in the engine (types "regular", "skybox" and "plain"),
     * null for the regular sky; the textures of a skybox are fetched with `getMedia`, the previous sky
     * stays until they are loaded
     */
    setSky(sky: SkyParameters | null): void
    /**
     * switches between the walking mode (gravity and collision with the terrain, Space jumps)
     * and the free flying camera, the user can also toggle it with the C key or the touch controls
     */
    setCollision(enabled: boolean): void
    /**
     * lets the free flying camera pass through the terrain (true) or stops it at walkable nodes (false),
     * the user can also toggle it with the H key or the touch controls
     */
    setNoclip(enabled: boolean): void
    /** sets the speed of the free flying camera in nodes per second, same as the `moveSpeed` option */
    setMoveSpeed(speed: number): void
    /** sets the speed in the walking mode in nodes per second, same as the `walkSpeed` option */
    setWalkSpeed(speed: number): void
    /**
     * Replaces a mapblock with a newer version, e.g. pushed by a server: the mapblock and its neighbors are
     * rendered again, null removes it. Updates of mapblocks that are not loaded (out of the view range or
     * the bounds) are ignored, `getMapblock` is expected to return the current version once they are needed.
     * Updates of the same mapblock are applied in the order of the calls.
     */
    updateMapblock(pos: MapblockPosition, mapblock: ParsedMapblock | null): void
    /**
     * Exports the scene as glTF, e.g. for blender: one mesh per texture with the textures embedded
     * (nearest filtering, alpha modes and backface culling are kept) and optionally the camera.
     * Animated textures are exported with their first frame. The export works on its own copy of the
     * mapblocks, the view keeps running meanwhile.
     */
    exportGLTF(options?: ExportOptions): Promise<Blob>
    /**
     * Takes a screenshot of the current camera view as PNG, optionally at another resolution than the view.
     * The overlays (fps widget, touch controls) are not included. Another aspect ratio than the one of the
     * view changes the horizontal field of view.
     */
    screenshot(options?: ScreenshotOptions): Promise<Blob>
    /**
     * Shows the view fullscreen (true), leaves fullscreen (false) or toggles it (no argument), together with
     * its overlays. Entering fullscreen has to happen in a user gesture (e.g. a click handler), the promise
     * is rejected otherwise and where the browser does not support fullscreen. The user leaves it with Esc.
     */
    setFullscreen(enabled?: boolean): Promise<void>
    /** whether the view is currently fullscreen */
    isFullscreen(): boolean
}

/** camera of a `WorldView`, in the engine's convention */
export type WorldViewCamera = {
    /** eye position in node coordinates */
    position: { x: number, y: number, z: number }
    /** degrees: 0 looks along +z, 90 along -x */
    yaw: number
    /** degrees: positive looks down */
    pitch: number
}

/** options of `createWorldView` */
export type WorldViewOptions = {
    /** fetches the definition of a single node, null if the node is unknown, called once per node name */
    getNodeDefinitions(nodename: string): Promise<NodeDefinition | null>
    /** fetches a texture (.png) or model (.obj / .b3d) by its file name, null if it does not exist */
    getMedia(filename: string): Promise<Blob | null>
    /** radius in mapblocks around the camera that is rendered (with fog at the border), defaults to 8, clamped to 1..32 */
    viewRange?: number | null
    /** vertical field of view in degrees, defaults to 72 (the engine's default) */
    fov?: number | null
    /** initial time of day, see `Viewer.setTimeOfDay`, defaults to 0.5 (noon) */
    timeOfDay?: number | null
    /** initial sky, see `Viewer.setSky`, defaults to the regular sky */
    sky?: SkyParameters | null
    /** initial camera, defaults to the origin looking along +z */
    camera?: WorldViewCamera
    /** show a widget that displays the current fps, defaults to false */
    showFPS?: boolean | null
    /**
     * called every frame before rendering with the time since the last frame (seconds, at most 0.1),
     * the place to move the camera and the objects of the scene
     */
    onFrame?(dt: number, now: number): void
}

/**
 * Handle of a view whose mapblocks and camera are controlled from outside (e.g. by a game client),
 * returned by `createWorldView`. It has no controls of its own.
 */
export type WorldView = {
    /**
     * Sets, replaces or (with null) removes a mapblock. It is rendered once it is within the view range,
     * the meshes of its neighbors are updated. Calls for the same mapblock are applied in order.
     */
    setMapblock(pos: MapblockPosition, mapblock: ParsedMapblock | null): void
    setCamera(camera: WorldViewCamera): void
    /** vertical field of view in degrees */
    setFov(degrees: number): void
    /** radius in mapblocks that is rendered, clamped to 1..32 */
    setViewRange(range: number): void
    /** see `Viewer.setTimeOfDay` */
    setTimeOfDay(tod: number): void
    /** see `Viewer.setSky` */
    setSky(sky: SkyParameters | null): void
    /**
     * a fixed sky (and fog) color as css color or number, null for the color of the time of day,
     * short for `setSky({ type: "plain", base_color: color })` and `setSky(null)`
     */
    setSkyColor(color: string | number | null): void
    screenshot(options?: ScreenshotOptions): Promise<Blob>
    /** see `Viewer.setFullscreen`, the view has no fullscreen button or key of its own */
    setFullscreen(enabled?: boolean): Promise<void>
    /** whether the view is currently fullscreen */
    isFullscreen(): boolean
    /** loaded mapblocks, built meshes and mapblocks waiting for a (new) mesh */
    stats(): { mapblocks: number, meshed: number, pending: number }
    /** the three.js objects, e.g. to add entities; positions in the scene have a mirrored x, see `toScenePosition` */
    readonly scene: import("three").Scene
    readonly camera: import("three").PerspectiveCamera
    readonly renderer: import("three").WebGLRenderer
    /** the canvas, e.g. for input handling and pointer lock */
    readonly canvas: HTMLCanvasElement
    /** releases everything, also happens once the element is removed from the document */
    dispose(): void
}
