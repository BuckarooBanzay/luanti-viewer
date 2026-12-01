import { Group, Mesh, type Scene } from "three"
import type { MaterialManager } from "./materials.js"
import { MAPBLOCK_SIZE } from "./mapblock.js"
import type { MapblockMesher, Neighborhood } from "./mesh/mesher.js"
import { createGeometry } from "./scene.js"
import type { MapblockPosition } from "./types.js"
import type { World } from "./world.js"

/**
 * Builds the meshes of a mapblock from the world (the mapblock and its 26 neighbors) and adds
 * them to the scene, null if the mapblock has nothing to draw.
 */
export function buildMapblockGroup(
    scene: Scene, world: World, mesher: MapblockMesher, neighborhood: Neighborhood, materials: MaterialManager,
    pos: MapblockPosition
): Group | null {
    try {
        world.fillNeighborhood(pos, neighborhood)
        const origin = { x: pos.x * MAPBLOCK_SIZE, y: pos.y * MAPBLOCK_SIZE, z: pos.z * MAPBLOCK_SIZE }
        const buffers = mesher.mesh(neighborhood, origin)
        if (buffers.size === 0) {
            return null
        }
        const group = new Group()
        group.position.set(-origin.x, origin.y, origin.z)
        for (const [tile, buffer] of buffers) {
            group.add(new Mesh(createGeometry(buffer), materials.getMaterial(tile)))
        }
        scene.add(group)
        return group
    } catch (e) {
        console.error(`[luanti-viewer] failed to mesh mapblock (${pos.x},${pos.y},${pos.z})`, e)
        return null
    }
}

/** removes the meshes of a mapblock from the scene and releases their geometry (the materials are shared) */
export function removeMapblockGroup(scene: Scene, group: Group | null): void {
    if (group) {
        scene.remove(group)
        for (const child of group.children) {
            (child as Mesh).geometry.dispose()
        }
    }
}
