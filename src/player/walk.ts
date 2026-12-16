import { Box3, BufferGeometry, DoubleSide, Line3, Mesh, Ray, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshBVH } from 'three-mesh-bvh'
import { nearest, stops, type Node } from '../world/route.ts'

const radius = 0.22
const footprint = [
  [0.11, 0],
  [-0.11, 0],
  [0, 0.11],
  [0, -0.11],
]
const floor =
  /_Wall|_Construction|ObservationWindow|^Bunker_Door_[AB]|SM_Accessdoor|SM_Composite_board/i
const decoration = /fung|gravel|debris|rubble|garbage|paper|cloth|shells|styrofoam|seal|poster/i

function tree(meshes: Mesh[]) {
  const geometry = mergeGeometries(
    meshes.map(({ geometry }) => {
      const g = new BufferGeometry()
      g.setAttribute('position', geometry.getAttribute('position'))
      g.setIndex(geometry.index)
      return g
    }),
  )
  return new MeshBVH(geometry)
}

export function createWalker(meshes: Mesh[]) {
  // Walls and stair frames also support feet. Reuse that BVH for the body
  // query instead of storing the entire structure in two trees.
  const supports = (m: Mesh) => floor.test(m.userData.original)
  const floors = tree(meshes.filter(supports))
  const obstacles = tree(
    meshes.filter((m) => !supports(m) && !decoration.test(m.userData.original)),
  )
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0))
  const axis = new Line3(),
    bounds = new Box3()
  const face = new Vector3(),
    body = new Vector3(),
    normal = new Vector3()

  function ground(x: number, y: number, z: number) {
    ray.origin.set(x, y + 0.29, z)
    const h = floors.raycastFirst(ray, DoubleSide, 0, 0.58)
    if (!h || Math.abs(h.face!.normal.y) > 0.72) return h?.point.y
    return floors.raycast(ray, DoubleSide, 0, 0.58).find((i) => Math.abs(i.face!.normal.y) > 0.72)
      ?.point.y
  }

  function blocked(x: number, y: number, z: number) {
    axis.start.set(x, y + 0.49, z)
    axis.end.set(x, y + 1.56, z)
    bounds.makeEmpty().expandByPoint(axis.start).expandByPoint(axis.end).expandByScalar(radius)
    const query: Parameters<MeshBVH['shapecast']>[0] = {
      intersectsBounds: (box) => bounds.intersectsBox(box),
      intersectsTriangle(tri) {
        if (tri.closestPointToSegment(axis, face, body) >= radius) return false
        normal.subVectors(body, face).setY(0).normalize()
        return true
      },
    }
    return floors.shapecast(query) || obstacles.shapecast(query)
  }

  function stand(x: number, y: number, z: number): Node | undefined {
    const q = nearest(x, y, z)
    const spiral =
      q.s >= stops.descent &&
      q.s <= stops.base &&
      Math.hypot(q.x - x, q.z - z) < 1 &&
      Math.abs(q.y - y) < 0.32
    // Keep the measured ramp smooth even between adjacent open treads.
    const level = spiral ? q.y : y
    let h = ground(x, level, z)
    if (h === undefined && spiral) {
      const dx = (z - 180.22) * 0.014,
        dz = (58.47 - x) * 0.014
      if (
        ground(x + dx, level, z + dz) !== undefined &&
        ground(x - dx, level, z - dz) !== undefined
      )
        h = level
    }
    if (h === undefined) {
      // Allow narrow joints between adjacent plates, never an unsupported edge.
      for (const [dx, dz] of [
        [0.075, 0],
        [0, 0.075],
      ]) {
        const a = ground(x - dx, level, z - dz),
          b = ground(x + dx, level, z + dz)
        if (a !== undefined && b !== undefined && Math.abs(a - b) < 0.14) {
          h = (a + b) / 2
          break
        }
      }
    }
    if (h === undefined) return
    if (spiral) h = q.y
    // Leave a margin at open edges. A single missing sample is common on
    // slotted treads, so require support under three sides of the foot.
    let missing = 0
    for (const [dx, dz] of footprint) {
      if (ground(x + dx, h, z + dz) === undefined && ++missing > 1) return
    }
    if (blocked(x, h, z)) return
    return { x, y: h, z, s: q.s }
  }

  function advance(p: Node, dx: number, dz: number): Node {
    normal.set(0, 0, 0)
    const q = stand(p.x + dx, p.y, p.z + dz)
    if (q) return q
    // Remove the component into the obstacle, then recheck floor and clearance.
    const d = dx * normal.x + dz * normal.z
    if (d < 0) {
      const slide = stand(p.x + dx - d * normal.x, p.y, p.z + dz - d * normal.z)
      if (slide) return slide
    }
    if (!dx || !dz) return p
    return stand(p.x + dx, p.y, p.z) ?? stand(p.x, p.y, p.z + dz) ?? p
  }

  function walk(p: Node, dx: number, dz: number) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.045))
    for (let i = 0; i < n; i++) p = advance(p, dx / n, dz / n)
    return p
  }
  return { walk, stand, blocked, ground }
}
