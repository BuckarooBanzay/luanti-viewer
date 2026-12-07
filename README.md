# luanti-viewer

A browser-based 3D viewer for [Luanti](https://www.luanti.org/) (formerly Minetest) maps, built on [three.js](https://threejs.org/).

It renders exported mapblocks with the node definitions, textures and models of the game they came from. It supports every drawtype (nodeboxes, meshes, liquids, plants, glass, ...), texture modifiers, animated tiles and `param2` rotations and colors.

![exported map](docs/screenshot.jpg)

![drawtype showcase](docs/showcase.jpg)

## Usage

The package is published to [npm](https://www.npmjs.com/package/@buckaroobanzay/luanti-viewer):

```bash
npm install @buckaroobanzay/luanti-viewer three
```

`three` is a peer dependency, so your application provides it.

`createView` renders a scene into any element. The library doesn't fetch anything itself: you provide three async callbacks that load node definitions, mapblocks and media (textures and models), so the data can come from static files, an API or anywhere else.

```html
<div id="view" style="width: 100%; height: 600px"></div>
```

```ts
import { createView, parseMapblock, type NodeDefinition } from "@buckaroobanzay/luanti-viewer"

const BASE = "https://example.com/export/"

// node name -> definition, as written by the export mod
const nodedefs: Record<string, NodeDefinition> = await fetch(BASE + "nodedefs.json").then(r => r.json())

createView(document.getElementById("view")!, {
    // called once per node name, null for unknown nodes
    getNodeDefinitions: async name => nodedefs[name] ?? null,

    // null if the mapblock does not exist
    getMapblock: async pos => {
        const response = await fetch(`${BASE}mapblocks/(${pos.x},${pos.y},${pos.z}).json`)
        return response.ok ? parseMapblock(await response.text()) : null
    },

    // textures (.png) and models (.obj / .b3d) by file name
    getMedia: async filename => {
        const response = await fetch(`${BASE}media/${encodeURIComponent(filename)}`)
        return response.ok ? response.blob() : null
    },

    // scene bounds in mapblock coordinates
    minPos: { x: -5, y: -2, z: -5 },
    maxPos: { x: 5, y: 3, z: 5 },

    // optional: only load mapblocks within this radius (in mapblocks) around the camera
    viewRange: 8,

    // optional: initial camera position and look-at point in node coordinates
    camera: {
        position: { x: 40, y: 30, z: 40 },
        target: { x: 0, y: 5, z: 0 }
    },

    // optional
    showFPS: true,
    // optional: movement speed in nodes per second (doubled with the fast key), flying and walking
    moveSpeed: 50,
    walkSpeed: 4.5,
    // optional: initial time of day, 0 = midnight, 0.5 = noon (default)
    timeOfDay: 0.5,
    // optional: sky in the format of `player:set_sky`, see "Sky" below, defaults to the regular sky
    sky: { type: "skybox", base_color: "#bccad8", textures: ["sky_top.png", /* ... */] },
    events: {
        // reported after every frame in which the camera moved or turned,
        // can be passed back as `camera` to restore the view
        camera: camera => console.log(camera)
    }
})
```

`createView` returns a handle to change the time of day later on, the sunlight fades while artificial light keeps its brightness:

```ts
const viewer = createView(element, options)
viewer.setTimeOfDay(0) // midnight
viewer.setCollision(true) // walking mode, same as the `collision` option
viewer.setNoclip(true) // the flying camera passes through the terrain, same as the `noclip` option
viewer.setMoveSpeed(100) // flying speed in nodes per second (default 50), same as the `moveSpeed` option
viewer.setWalkSpeed(8) // walking speed in nodes per second (default 4.5), same as the `walkSpeed` option
viewer.setSky({ type: "plain", base_color: "#000" }) // see "Sky" below, null for the regular sky
```

### Sky

The `sky` option (`createView` and `createWorldView`) and `setSky` take the same table as `player:set_sky`
in the engine, so the sky of a mod can be passed as it is:

```ts
viewer.setSky({
    // "regular" (default): the sky color follows the time of day
    // "skybox": six textures, base_color is the fog color
    // "plain": base_color as sky and fog color
    type: "skybox",
    // css color or number, defaults to "#ffffff"
    base_color: "#bccad8",
    // texture strings (modifiers allowed), fetched with `getMedia`, in the order of the engine:
    // Y+ (top), Y- (bottom), X+ (east), X- (west), Z- (south), Z+ (north)
    textures: [
        "ringworld_day_1_top.png", "ringworld_day_2_bottom.png", "ringworld_day_3_side3.png",
        "ringworld_day_4_side4.png", "ringworld_day_5_side5.png", "ringworld_day_6_side6.png"
    ]
})
```

The faces are oriented as in the engine (the top and bottom textures are aligned with the east face) and
are not dimmed at night. A skybox without exactly six textures is a plain `base_color` sky, like in the
engine. The previous sky stays visible until the new textures are loaded.

Mapblocks that change while the view is open can be pushed with `updateMapblock`, for example from a WebSocket. The mapblock and its neighbors are rendered again, `null` removes it. Updates for mapblocks that are not loaded are ignored, `getMapblock` should return the current version when they come into range:

```ts
socket.onmessage = event => {
    const { pos, data } = JSON.parse(event.data)
    viewer.updateMapblock(pos, data ? parseMapblock(data) : null)
}
```

### Export (glTF / blender)

`exportGLTF` writes the scene as binary glTF (`.glb`), which blender imports with *File → Import → glTF 2.0*.
The mapblocks are merged into one mesh per texture, the textures are embedded with their pixelated filtering,
alpha modes and backface culling, and the current camera is included:

```ts
const blob = await viewer.exportGLTF({
    // optional: "baked" (default) or "raw"
    mode: "baked",
    // optional: area in mapblock coordinates, defaults to the loaded mapblocks,
    // missing ones are fetched with `getMapblock` (at most 32768 mapblocks)
    minPos: { x: -2, y: -1, z: -2 },
    maxPos: { x: 2, y: 2, z: 2 },
    // optional: time of day of the baked light, defaults to the current one
    timeOfDay: 0.5,
    // optional: include the camera, defaults to true
    camera: true,
    // optional, raw mode: emission strength of light sources, defaults to 1
    emissiveStrength: 5
})
const link = document.createElement("a")
link.href = URL.createObjectURL(blob)
link.download = "scene.glb"
link.click()
```

| Mode    | Materials | Vertex colors | Use for |
|---------|-----------|---------------|---------|
| `baked` | unlit (`KHR_materials_unlit`) | node color and the light of the viewer at the given time of day | the same look as in the viewer |
| `raw`   | lit (PBR, roughness 1) with normals | node color only, left out if it is white everywhere | rendering with blender's own lights (Cycles / EEVEE), add a sun and a sky |

In the raw mode, nodes with a `light_source` (lamps, torches, lava, ...) get their own material per light level
(named e.g. `default_meselamp.png (light 14)`): their texture is emitted with the brightness of the light level.
`emissiveStrength` multiplies it (`KHR_materials_emissive_strength`), values above 1 let the lamps light up
their surroundings in Cycles. Older blender versions ignore this extension (strength 1), the strength can also be
set on the materials in blender.

Animated textures are exported with their first frame. In blender the scene is in engine coordinates rotated
to Z-up: blender (X, Y, Z) = engine (-x, -z, y). The three.js `GLTFExporter` is loaded on the first export only.

### Screenshot

`screenshot` returns the current camera view as PNG blob, by default at the resolution of the canvas
(size of the view times the device pixel ratio). The overlays (fps widget, touch controls) are not included:

```ts
// optional: width and/or height in pixels, a missing one follows the aspect ratio of the view
const blob = await viewer.screenshot({ width: 3840 })
const link = document.createElement("a")
link.href = URL.createObjectURL(blob)
link.download = "screenshot.png"
link.click()
```

`createNodeView` has the same `screenshot` method, with `background: null` the PNG is transparent.

### Fullscreen

The view has a fullscreen button in the top right corner (hide it with `fullscreenButton: false`), the F key
toggles fullscreen while the mouse is captured and Esc leaves it. The page can also switch from its own controls,
entering fullscreen has to happen in a user gesture (e.g. a click handler):

```ts
button.addEventListener("click", () => viewer.setFullscreen()) // toggles, true/false sets it
viewer.isFullscreen()
```

The button is left out where the browser does not support fullscreen (iPhones, iframes without `allowfullscreen`).
`createWorldView` has the same methods but no button or key of its own.

The viewer cleans up after itself (renderer, event listeners, GPU resources) once the element is removed from the document.

### Controls

Click into the view to capture the mouse and look around.

| Key         | Action             |
|-------------|--------------------|
| W A S D     | move               |
| Space/Shift | up / down          |
| E           | move faster        |
| C           | toggle walking mode (gravity and collision, Space jumps) |
| H           | toggle noclip (the flying camera passes through the terrain) |
| F           | toggle fullscreen  |
| Esc / T     | release the mouse  |

On touch devices a tap into the view shows on-screen controls instead (disable them with `touchControls: false`),
the page scrolls as usual with touches on the view until then:

| Touch                 | Action             |
|-----------------------|--------------------|
| drag on the left half | move (joystick)    |
| drag anywhere else    | look around        |
| ▲ / ▼                 | up / down, ▲ jumps in the walking mode |
| Fast                  | toggle moving faster |
| Walk                  | toggle walking mode |
| Noclip                | toggle noclip (the flying camera passes through the terrain) |
| ✕                     | close the controls |

See [src/types.ts](src/types.ts) for all `ViewerOptions` and the `NodeDefinition` format.

### Controlled view (game clients)

`createWorldView` renders mapblocks that the application pushes, from a camera the application sets, e.g. for a
game client that receives the map from a server and has its own controls. It has no controls, no loader and no
bounds: node definitions and media are still fetched with the callbacks, the mapblocks come from `setMapblock`.

```ts
import { createWorldView } from "@buckaroobanzay/luanti-viewer"

const view = createWorldView(document.getElementById("view")!, {
    getNodeDefinitions: async name => nodedefs[name] ?? null,
    getMedia: async filename => media.get(filename) ?? null,
    // optional: radius in mapblocks around the camera that is rendered (fog at the border), 1..32, defaults to 8
    viewRange: 8,
    // optional: vertical field of view in degrees, defaults to 72
    fov: 72,
    // optional: called every frame before rendering (seconds since the last frame), e.g. to move the camera
    onFrame: dt => view.setCamera(player.update(dt))
})

// set, replace or (null) remove a mapblock, the meshes of its neighbors are updated
view.setMapblock({ x: 0, y: 0, z: 0 }, parseMapblock(data))

// the camera in the engine's convention: eye position in nodes, yaw/pitch in degrees
// (yaw 0 looks along +z, 90 along -x, a positive pitch looks down)
view.setCamera({ position: { x: 0, y: 10.5, z: 0 }, yaw: 90, pitch: 10 })

view.setTimeOfDay(0.25)
view.setViewRange(12)
view.setSky({ type: "skybox", base_color: "#212b3c", textures })   // see "Sky"
view.setSkyColor("#000")   // short for setSky({ type: "plain", base_color: "#000" }), null: regular sky
view.stats()               // { mapblocks, meshed, pending }
```

Mapblocks are meshed nearest first within a time budget per frame. A changed mapblock waits a moment (100 ms)
before it is meshed, so the mapblocks of a burst and their neighbors are meshed once each instead of again for
every neighbor that arrives. The three.js `scene`, `camera`, `renderer` and `canvas` are exposed, e.g. to add
entities or handle input; scene positions have a mirrored x, `toScenePosition` converts node positions and
`lookToQuaternion` / `lookDirection` convert yaw and pitch.

### Single node

`createNodeView` shows one node in the center of the view instead of a map, e.g. as a preview in a node list.
Drag to orbit around the node, scroll (or pinch) to zoom; the view captures these gestures, the page doesn't scroll over it.
The camera is fitted to the node, including nodes larger than one node like doors or meshes.

```ts
import { createNodeView } from "@buckaroobanzay/luanti-viewer"

const nodeViewer = createNodeView(document.getElementById("preview")!, {
    nodedefinition: definitions.get("default:chest")!,
    getMedia: async filename => {
        const response = await fetch(`/media/${encodeURI(filename)}`)
        return response.ok ? response.blob() : null
    },

    // optional: rotation, palette index, level... depending on the paramtype2,
    // defaults to 0 (wallmounted nodes: 1, standing on the floor)
    param2: 0,
    // optional: movement speed in nodes per second (doubled with the fast key), flying and walking
    moveSpeed: 50,
    walkSpeed: 4.5,
    // optional: initial time of day, 0 = midnight, 0.5 = noon (default)
    timeOfDay: 0.5,
    // optional: css color or number, null for a transparent background, defaults to the sky color
    background: null,
    // optional: slowly turn around the node
    autoRotate: true
})

nodeViewer.setTimeOfDay(0) // only nodes with a light_source stay bright
nodeViewer.setAutoRotate(false)
// show another node in the same view, textures and models are reused
nodeViewer.setNodeDefinition(definitions.get("default:torch")!)
```

Browsers limit the number of WebGL contexts per page (~16), every view uses one. To browse through many nodes,
reuse a view with `setNodeDefinition` instead of creating one per node. A view that is scrolled out of sight
doesn't render, and it's released once its element is removed from the document, like `createView`.

### Textures

The texture compositor the views use is exported too, e.g. to draw item icons, entity textures or HUD images of a
game client. `TextureCompositor` evaluates luanti texture strings with all their modifiers (`a.png^[colorize:red:128`,
`[combine`, `[sheet`, `[mask`, ...) into plain rgba pixels with straight alpha; missing files become a placeholder.

```ts
import { TextureCompositor, decodeImage, parseColorString } from "@buckaroobanzay/luanti-viewer"

// file name -> decoded image, null if it doesn't exist (decoded files are cached by the compositor)
const compositor = new TextureCompositor(async name => {
    const blob = media.get(name)
    return blob ? decodeImage(blob) : null
})

const { width, height, data } = await compositor.generate("default_wood.png^[transformR90")
const canvas = document.createElement("canvas")
canvas.width = width
canvas.height = height
canvas.getContext("2d")!.putImageData(new ImageData(data, width, height), 0, 0)

parseColorString("red#80") // [255, 0, 0, 128], null for invalid colors
```

`decodeImage` decodes any image format the browser supports, `parseTexture` splits a texture string into its parts.

## Exporting a map

The [export mod](worldmods/export_mod) writes everything the viewer needs into the `mtwebview` directory of the world:

```
export/
├── nodedefs.json           # node name -> definition
├── media/                  # textures and models
└── mapblocks/
    ├── manifest.json       # { "min": {...}, "max": {...} } in mapblock coordinates
    └── (x,y,z).json        # one file per mapblock
```

The included docker-compose setup runs a Luanti server with `minetest_game`, generates a test world and exports it into `./export`:

```bash
git submodule update --init
docker compose --profile init run --rm luanti
```

## Development

```bash
npm install
npm run dev          # demo app on http://localhost:5173, serves ./export (override with EXPORT_DIR)
npm test             # unit tests
npm run typecheck
npm run build:demo   # static build of the demo into ./dist-demo
npm run build        # library build into ./dist (bundle + type declarations)
```

### Releasing

Publishing a GitHub release with a tag like `v1.2.3` runs [the publish workflow](.github/workflows/publish.yml). It tests the package, sets the version from the tag, builds it and publishes it to npm with [provenance](https://docs.npmjs.com/generating-provenance-statements). Releases marked as pre-release are published under the `next` dist-tag instead of `latest`. The workflow authenticates through npm [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no token secret is needed.

The demo takes a few URL parameters: `?scene=showcase` (one example of each drawtype), `?camera=x,y,z&target=x,y,z`, `?range=4` and `?fps`.
`?scene=node` opens the single node viewer (`createNodeView`) with all exported nodes, `&node=default:chest&param2=0&rotate` selects the node.
