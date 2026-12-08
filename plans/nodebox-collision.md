# Plan: nodebox collision boxes

Collide the walking player and the flying camera against the real collision shape of a node (slabs, stairs, fences,
doors, ...) instead of treating every walkable node as a full cube.

## Current state

- `src/physics.ts` knows only whole nodes: `SolidQuery.isSolid(x, y, z)` returns a boolean and `collide` sweeps the
  box axis by axis (y, x, z) against node faces at `n ± 0.5`.
- `World.isSolid` / `World.isObstacle` (`src/world.ts`, `blocksAt`) answer from `NodeInfo.walkable` only, param2 and
  the node shape are ignored.
- The export mod (`worldmods/export_mod/nodedefs.lua`) exports `node_box` but neither `collision_box` nor
  `selection_box`.
- `Mesher.collectNodeBoxes` (`src/mesh/mesher.ts`) already resolves a node box into boxes for every type (fixed,
  leveled, wallmounted, connected) including the facedir / 4dir / wallmounted rotation. It only depends on the node
  info, param2 and a connection bitmask.

## Engine behaviour to match

- `collision_box` uses the same format and types as `node_box` and is rotated / leveled / connected the same way.
- Without a `collision_box`, a `nodebox` drawtype uses its `node_box` (documented in the Lua API); every other drawtype
  collides as a full node (`regular`). Non-walkable nodes have no collision.
- Collision boxes may reach beyond their node, e.g. doors (mesh drawtype!) use
  `{-1/2, -1/2, -1/2, 1/2, 3/2, -6/16}` and fence gates `1/2 + fence_collision_extra`
  (`minetest_game/mods/doors/init.lua`). The engine therefore searches one extra node around the moving box.
- The player has `stepheight = 0.6`: slabs and stairs are walked up without jumping, full nodes need a jump.

## Steps

Each step is committed on its own with passing tests.

### 1. Export and types

- `nodedefs.lua`: export `collision_box = def.collision_box` (and `selection_box = def.selection_box`, it costs nothing
  and node picking can use it later).
- `src/types.ts`: add `collision_box?: NodeBox | null` and `selection_box?: NodeBox | null` to `NodeDefinition`.
- Regenerate the demo export (`docker compose --profile init up`) so `nodedefs.json` contains the new fields.

### 2. Extract the box resolution from the mesher

- New module `src/mesh/nodebox.ts` with a pure function, e.g.
  `resolveNodeBoxes(box: CompiledNodeBox, info: NodeInfo, param2: number, connections: number): Box[]`.
- Move `collectNodeBoxes`, the facedir / wallmounted helpers it needs (`getFaceDir`, `getWallMounted`) and `rotateBox`
  there; the mesher calls it with `info.nodeBox`.
- Also move the connection rule (`nodeboxConnects` / `connectsTo`) so the world can compute the bitmask.
- No behaviour change: the existing mesher tests must stay green.

### 3. Compiled collision shape per node

- `src/mesh/nodes.ts`: add `collisionBox: CompiledNodeBox | null` to `NodeInfo`:
  - not walkable → `null` (no boxes)
  - `collision_box` with fixed boxes → `compileNodeBox` of it (`MapNode::getCollisionBoxes` ignores a
    `collision_box` without fixed boxes)
  - else the compiled `node_box`, for every drawtype (the engine default `node_box` is `regular`)
  - else → a `regular` box (full unit cube)
- `compileNodeBox` takes the `NodeBox` instead of the whole definition.
- Track the largest extent of any collision box beyond ±0.5 in the registry (`maxCollisionOverhang`), used in step 5
  to avoid widening the search when no node needs it.

### 4. World returns boxes

- Replace the boolean query with
  ```ts
  type CollisionQuery = {
      /** the collision boxes of the node at the integer position, relative to the node center */
      boxes(x: number, y: number, z: number): readonly Box[]
  }
  ```
- `World` provides two variants, matching today's `isSolid` / `isObstacle`: unloaded positions return the unit box
  (walking, the player waits for the mapblocks) or no boxes (flying camera).
- Boxes of non-connected nodes are cached per `id * 256 + param2`; connected boxes are resolved from the six
  neighbor ids (looked up like `blocksAt`) and cached per `id * 64 + connections`.
- Implemented as `World.solidBoxes` / `World.obstacleBoxes`; `isSolid` / `isObstacle` stay until step 5 switches
  `collide` / `isFree` over and removes them.

### 5. Box based `collide` / `isFree`

- Keep the axis-by-axis sweep (y, x, z). Per axis:
  - collect the boxes of the nodes in the swept range, widened by `ceil(maxCollisionOverhang)` nodes on every axis
    (one node for doors and fence gates)
  - ignore boxes that do not overlap the player box on the two other axes (with `EPSILON`) and boxes the player is
    already inside, so a stuck player can get out
  - the allowed distance is the smallest gap to the face of a box ahead of the movement
- `isFree`: no box overlaps the player box.
- The overhang comes with the query (`CollisionQuery.overhang`, read from `NodeRegistry.maxCollisionOverhang`);
  `World.isSolid` / `isObstacle` are removed, the views use `World.solidBoxes` / `obstacleBoxes`.
- Adapter for the existing tests: `boxes = isSolid(x, y, z) ? [UNIT_BOX] : []`; the current test cases must pass
  unchanged.
- New tests: walking onto a half slab (blocked without step-up), standing on a slab top (y = 0), a rotated facedir
  slab, a door box blocking the head from the node below, a connected fence, a player starting inside a box.

### 6. Step-up

- `PLAYER_STEP_HEIGHT = 0.6` in `src/physics.ts`.
- In `walkMove` (`src/view.ts`), or as an option of `collide`: when the player is on the ground and the horizontal
  movement is blocked, try moving up by the step height, then horizontally, then down by the step height; keep that
  result if it got further horizontally than the blocked move.
- Implemented as `walk(world, x, y, z, dx, dy, dz, onGround)` in `src/physics.ts`, called by `walkMove`; the camera
  jumps up instantly (no smoothing like the engine's camera offset).
- Tests: walks up a slab and a stair step without jumping, still blocked by a full node, does not step up while
  falling.

## Notes

- The flying camera (`flyMove`) uses the same `collide`, it gets nodebox collision without extra work.
- Exports made before step 1 still get slab / stair collision through the `node_box` fallback; mesh nodes with a
  custom `collision_box` (doors, fence gates) need a new export.
- Performance: a player box widened by one node touches roughly 4 × 5 × 4 nodes per axis, about 240 lookups per frame;
  the widening is skipped when no loaded node definition has an overhanging box.
