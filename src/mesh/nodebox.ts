/**
 * Resolves a compiled node box into the boxes of a placed node: rotation (facedir, 4dir, wallmounted), level and
 * connections. Shared by the mesher (node_box) and the collision (collision_box).
 */
import type { Box } from "../types.js"
import { repairBox, type CompiledNodeBox, type NodeInfo } from "./nodes.js"
import { applyMat3, facedirMatrix, rotationXZ, WALLMOUNTED_TO_FACEDIR, type Mat3 } from "./rotation.js"

// wallmounted directions
export const DWM_YP = 0, DWM_YN = 1, DWM_XP = 2, DWM_XN = 3, DWM_ZP = 4, DWM_ZN = 5, DWM_S1 = 6, DWM_S2 = 7

export const UNIT_BOX: Box = [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]

/**
 * neighbor offsets [x, y, z] of connected nodeboxes, in the order of the connection bitmask:
 * top, bottom, front, left, back, right
 */
export const CONNECTION_DIRS = [[0, 1, 0], [0, -1, 0], [0, 0, -1], [-1, 0, 0], [0, 0, 1], [1, 0, 0]] as const

/** the facedir (0-23) of a node, wallmounted is converted if allowed */
export function getFaceDir(info: NodeInfo, param2: number, allowWallmounted: boolean): number {
    switch (info.param2Type) {
        case "facedir":
        case "colorfacedir":
            return (param2 & 0x1f) % 24
        case "4dir":
        case "color4dir":
            return param2 & 0x03
        case "wallmounted":
        case "colorwallmounted":
            return allowWallmounted ? WALLMOUNTED_TO_FACEDIR[Math.min(param2 & 0x07, 7)]! : 0
    }
    return 0
}

/** the wallmounted direction (DWM_*) of a node */
export function getWallMounted(info: NodeInfo, param2: number): number {
    const type = info.param2Type
    if (type === "wallmounted" || type === "colorwallmounted") {
        return Math.min(param2 & 0x07, 7)
    }
    switch (info.drawtype) {
        case "signlike":
        case "torchlike":
        case "plantlike":
        case "plantlike_rooted":
            return DWM_YN
    }
    return DWM_YP
}

/** rotates a box and restores the min/max order */
export function rotateBox(box: Box, m: Mat3): Box {
    const v = [box[0], box[1], box[2], box[3], box[4], box[5]]
    applyMat3(m, v, 0)
    applyMat3(m, v, 3)
    return repairBox(v)
}

/**
 * the boxes of a placed node, relative to the node center
 * @param box the compiled node box (node_box or collision_box of `info`)
 * @param connections bitmask of connected neighbors in the order of CONNECTION_DIRS, only used by connected boxes
 */
export function resolveNodeBoxes(box: CompiledNodeBox, info: NodeInfo, param2: number, connections: number): Box[] {
    const boxes: Box[] = []

    switch (box.type) {
        case "fixed":
        case "leveled": {
            const facedir = getFaceDir(info, param2, true)
            const rotation = facedir !== 0 ? facedirMatrix(facedir) : null
            // getLevel: the level is stored in param2 for leveled nodes
            const level = info.param2Type === "leveled" ? param2 & 0x7f : 0
            for (const fixed of box.fixed) {
                let b: Box = fixed
                if (box.type === "leveled" && level > 0) {
                    b = [b[0], b[1], b[2], b[3], -0.5 + level / 64, b[5]]
                }
                boxes.push(rotation ? rotateBox(b, rotation) : b)
            }
            break
        }
        case "wallmounted": {
            const wall = getWallMounted(info, param2)
            if (wall === DWM_YP || wall === DWM_S1) {
                if (box.wallTop) {
                    boxes.push(wall === DWM_S1 ? rotateBox(box.wallTop, rotationXZ(90)) : box.wallTop)
                }
            } else if (wall === DWM_YN || wall === DWM_S2) {
                if (box.wallBottom) {
                    boxes.push(wall === DWM_S2 ? rotateBox(box.wallBottom, rotationXZ(-90)) : box.wallBottom)
                }
            } else if (box.wallSide) {
                // the side box is defined for a wall at x-
                const angle = wall === DWM_XP ? 180 : wall === DWM_ZN ? 90 : wall === DWM_ZP ? -90 : 0
                boxes.push(angle ? rotateBox(box.wallSide, rotationXZ(angle)) : box.wallSide)
            }
            break
        }
        case "connected":
            boxes.push(...box.fixed)
            for (let dir = 0; dir < 6; dir++) {
                boxes.push(...(connections & (1 << dir) ? box.connect[dir]! : box.disconnected[dir]!))
            }
            if (connections === 0) {
                boxes.push(...box.disconnectedAll)
            }
            if (connections < 4) {
                boxes.push(...box.disconnectedSides)
            }
            break
        default:
            boxes.push(UNIT_BOX)
    }
    return boxes
}

/** does a connected nodebox `from` connect to the node `to`, see NodeDefManager::nodeboxConnects */
export function nodeboxConnects(from: NodeInfo, to: NodeInfo): boolean {
    let result = connectsTo(from, to)
    if (result && to.nodeBox?.type === "connected") {
        // both sides have to agree
        result = connectsTo(to, from)
    }
    return result
}

/** does `from` list `to` (by name or group) in its connects_to */
function connectsTo(from: NodeInfo, to: NodeInfo): boolean {
    const targets = from.def.connects_to
    if (!Array.isArray(targets)) {
        return false
    }
    for (const target of targets) {
        if (target === to.name) {
            return true
        }
        if (target.startsWith("group:")) {
            // multiple groups can be combined: "group:a,b"
            const groups = target.slice(6).split(",")
            if (groups.every(group => (to.def.groups?.[group] ?? 0) !== 0)) {
                return true
            }
        }
    }
    return false
}
