import { Euler, Quaternion, Vector3 } from "three"

const DEG = Math.PI / 180

/**
 * Converts a node position (engine coordinates) into the scene: the viewer mirrors x because
 * the engine uses a left-handed coordinate system.
 */
export function toScenePosition(p: { x: number, y: number, z: number }, target = new Vector3()): Vector3 {
    return target.set(-p.x, p.y, p.z)
}

/**
 * The camera orientation for a look direction in the engine's convention (degrees): yaw 0 looks
 * along +z, yaw 90 along -x; a positive pitch looks down.
 */
export function lookToQuaternion(yaw: number, pitch: number, target = new Quaternion()): Quaternion {
    // three.js cameras look along -z: turned by 180 degrees, x mirrored (yaw keeps its sign), pitch up is positive
    return target.setFromEuler(new Euler(-pitch * DEG, yaw * DEG + Math.PI, 0, "YXZ"))
}

/** the look direction of yaw and pitch in engine coordinates */
export function lookDirection(yaw: number, pitch: number): { x: number, y: number, z: number } {
    const cp = Math.cos(pitch * DEG)
    return { x: -Math.sin(yaw * DEG) * cp, y: -Math.sin(pitch * DEG), z: Math.cos(yaw * DEG) * cp }
}
