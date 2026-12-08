import type { Box } from "./types.js"

/** player collision box (nodes), the engine's default: 0.6 wide and 1.77 high, the position is at the feet */
export const PLAYER_HALF_WIDTH = 0.3
export const PLAYER_HEIGHT = 1.77
/** height of the eyes above the feet */
export const PLAYER_EYE_HEIGHT = 1.625

/** the player walks up nodes up to this height without jumping (engine default stepheight) */
export const PLAYER_STEP_HEIGHT = 0.6

/** tolerance against floating point errors, boxes touching a node face do not overlap it */
const EPSILON = 1e-6

/** the part of the world the collision needs */
export type CollisionQuery = {
    /** the collision boxes of the node at the integer position, relative to the node center */
    boxes(x: number, y: number, z: number): readonly Box[]
    /** how far any box can reach beyond its node (nodes), 0 if absent */
    readonly overhang?: number
}

export type CollisionResult = {
    /** the position after the movement (center of the feet) */
    x: number
    y: number
    z: number
    /** the movement was stopped by a node on the axis */
    hitX: boolean
    hitY: boolean
    hitZ: boolean
    /** the player stands on a node (moving down was blocked) */
    onGround: boolean
}

/**
 * calls `visit` with every box (absolute coordinates) of the nodes that can overlap the range `min .. max`,
 * stops early if `visit` returns true
 */
function forEachBox(
    world: CollisionQuery, min: readonly number[], max: readonly number[],
    visit: (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => boolean
): boolean {
    // boxes reaching into neighbor nodes (doors, fence gates) are found by searching further
    const margin = Math.ceil(world.overhang ?? 0)
    const x0 = Math.floor(min[0]! + 0.5) - margin, x1 = Math.floor(max[0]! + 0.5) + margin
    const y0 = Math.floor(min[1]! + 0.5) - margin, y1 = Math.floor(max[1]! + 0.5) + margin
    const z0 = Math.floor(min[2]! + 0.5) - margin, z1 = Math.floor(max[2]! + 0.5) + margin
    for (let nz = z0; nz <= z1; nz++) {
        for (let ny = y0; ny <= y1; ny++) {
            for (let nx = x0; nx <= x1; nx++) {
                for (const b of world.boxes(nx, ny, nz)) {
                    if (visit(nx + b[0], ny + b[1], nz + b[2], nx + b[3], ny + b[4], nz + b[5])) {
                        return true
                    }
                }
            }
        }
    }
    return false
}

/** true if the player box does not overlap a collision box */
export function isFree(
    world: CollisionQuery, x: number, y: number, z: number, halfWidth = PLAYER_HALF_WIDTH, height = PLAYER_HEIGHT
): boolean {
    const min = [x - halfWidth, y, z - halfWidth]
    const max = [x + halfWidth, y + height, z + halfWidth]
    return !forEachBox(world, min, max, (x0, y0, z0, x1, y1, z1) =>
        x0 < max[0]! - EPSILON && x1 > min[0]! + EPSILON &&
        y0 < max[1]! - EPSILON && y1 > min[1]! + EPSILON &&
        z0 < max[2]! - EPSILON && z1 > min[2]! + EPSILON)
}

/**
 * Moves the player box by `dx, dy, dz` and stops it at the collision boxes of the nodes, all in engine coordinates:
 * the boxes are relative to the node center, a full node at integer position `n` fills `n - 0.5 .. n + 0.5`.
 * The axes are resolved one after the other (y, x, z), so the box slides along walls and floors.
 * Boxes the player is already inside of are ignored, a stuck player can move out.
 */
export function collide(
    world: CollisionQuery, x: number, y: number, z: number, dx: number, dy: number, dz: number,
    halfWidth = PLAYER_HALF_WIDTH, height = PLAYER_HEIGHT
): CollisionResult {
    // box minimum and maximum per axis (x, y, z)
    const min = [x - halfWidth, y, z - halfWidth]
    const max = [x + halfWidth, y + height, z + halfWidth]
    const hit = [false, false, false]
    // the swept range of the current axis
    const sweepMin = [0, 0, 0], sweepMax = [0, 0, 0]
    const box = [0, 0, 0, 0, 0, 0]

    const move = (a: number, delta: number) => {
        if (delta === 0) {
            return
        }
        const b = (a + 1) % 3, c = (a + 2) % 3
        for (let i = 0; i < 3; i++) {
            sweepMin[i] = min[i]!
            sweepMax[i] = max[i]!
        }
        sweepMin[a] = min[a]! + Math.min(delta, 0)
        sweepMax[a] = max[a]! + Math.max(delta, 0)

        let allowed = delta
        forEachBox(world, sweepMin, sweepMax, (x0, y0, z0, x1, y1, z1) => {
            box[0] = x0; box[1] = y0; box[2] = z0; box[3] = x1; box[4] = y1; box[5] = z1
            // only boxes overlapping the player on the two other axes, touching does not count
            if (box[b]! >= max[b]! - EPSILON || box[b + 3]! <= min[b]! + EPSILON
                || box[c]! >= max[c]! - EPSILON || box[c + 3]! <= min[c]! + EPSILON) {
                return false
            }
            if (delta > 0) {
                // the lower face has to be at or beyond the front of the box
                if (box[a]! >= max[a]! - EPSILON && box[a]! - max[a]! < allowed) {
                    allowed = Math.max(box[a]! - max[a]!, 0)
                    hit[a] = true
                }
            } else if (box[a + 3]! <= min[a]! + EPSILON && box[a + 3]! - min[a]! > allowed) {
                allowed = Math.min(box[a + 3]! - min[a]!, 0)
                hit[a] = true
            }
            return false
        })
        min[a] = min[a]! + allowed
        max[a] = max[a]! + allowed
    }

    move(1, dy)
    move(0, dx)
    move(2, dz)

    return {
        x: min[0]! + halfWidth, y: min[1]!, z: min[2]! + halfWidth,
        hitX: hit[0]!, hitY: hit[1]!, hitZ: hit[2]!,
        onGround: dy < 0 && hit[1]!
    }
}

/**
 * `collide` with step-up: a player on the ground that is blocked horizontally tries to move up by the step height,
 * then horizontally, then down again. The result is used if it got further horizontally than the blocked movement,
 * so slabs and stairs are walked up without jumping.
 */
export function walk(
    world: CollisionQuery, x: number, y: number, z: number, dx: number, dy: number, dz: number, onGround: boolean,
    stepHeight = PLAYER_STEP_HEIGHT, halfWidth = PLAYER_HALF_WIDTH, height = PLAYER_HEIGHT
): CollisionResult {
    const direct = collide(world, x, y, z, dx, dy, dz, halfWidth, height)
    if (!onGround || dy > 0 || stepHeight <= 0 || (!direct.hitX && !direct.hitZ)) {
        return direct
    }
    const up = collide(world, x, y, z, 0, stepHeight, 0, halfWidth, height)
    const side = collide(world, up.x, up.y, up.z, dx, 0, dz, halfWidth, height)
    const down = collide(world, side.x, side.y, side.z, 0, y - up.y + dy, 0, halfWidth, height)
    const directDistance = (direct.x - x) ** 2 + (direct.z - z) ** 2
    const stepDistance = (side.x - x) ** 2 + (side.z - z) ** 2
    if (stepDistance <= directDistance + EPSILON) {
        return direct
    }
    return {
        x: down.x, y: down.y, z: down.z,
        hitX: side.hitX, hitY: down.hitY, hitZ: side.hitZ,
        onGround: down.onGround
    }
}
