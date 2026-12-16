import { Box3, Camera, Frustum, Matrix4, Plane, Vector3 } from 'three'
import { zoneAt, type Node } from '../world/route.ts'
import type { Section } from '../world/assembly.ts'
import type { Batch } from './batches.ts'

// The openings form a tree. Removing an opening separates the listed
// sections from the rest. A sightline between the two sets must pass through it.
function opening(
  beyond: Section,
  x: number,
  y: number,
  z: number,
  dx: number,
  dz: number,
  width: number,
  height: number,
) {
  const centre = new Vector3(x, y + height / 2, z)
  const normal = new Vector3(dx, 0, dz).normalize()
  const right = new Vector3(-normal.z, 0, normal.x)
  const up = new Vector3(0, 1, 0)
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([u, v]) =>
    centre
      .clone()
      .addScaledVector(right, u * (width / 2 + 0.32))
      .addScaledVector(up, v * (height / 2 + 0.32)),
  )
  const bounds = new Box3().setFromPoints(corners).expandByScalar(0.35)
  const sides = corners.map(() => new Plane())
  const threshold = new Plane().setFromNormalAndCoplanarPoint(normal, centre)
  let reverse = false,
    near = false,
    inView = false
  const support = new Vector3()
  return {
    update(eye: Vector3, section: Section, frustum: Frustum) {
      reverse = section === beyond
      near = threshold.distanceToPoint(eye) * (reverse ? -1 : 1) > -1
      inView = frustum.intersectsBox(bounds)
      if (!near && inView) {
        for (let i = 0; i < 4; i++) {
          const plane = sides[i].setFromCoplanarPoints(eye, corners[i], corners[(i + 1) % 4])
          if (plane.distanceToPoint(centre) < 0) plane.negate()
        }
      }
    },
    allows(section: Section, box: Box3) {
      if (near || reverse === (section === beyond) || box.intersectsBox(bounds)) return true
      if (!inView) return false
      for (const side of sides) {
        const n = side.normal
        support.set(
          n.x > 0 ? box.max.x : box.min.x,
          n.y > 0 ? box.max.y : box.min.y,
          n.z > 0 ? box.max.z : box.min.z,
        )
        if (side.distanceToPoint(support) < 0) return false
      }
      return true
    },
  }
}

export function createVisibility(batches: Batch[]) {
  const doors = [
    opening('transition-01', 49.23, 12.67, 180.34, -1, 0, 2.28, 2.47),
    opening('corridor-02', 62.45, -15.79, 173.08, 0.5, -0.866, 2.28, 2.45),
  ]
  const frustum = new Frustum(),
    matrix = new Matrix4()
  return (camera: Camera, position: Node) => {
    const zone = zoneAt(position)
    const section = zone === 'utility' ? 'corridor-02' : zone
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    )
    for (const door of doors) door.update(camera.position, section, frustum)
    for (const batch of batches) {
      const box = batch.mesh.geometry.boundingBox!
      batch.mesh.visible =
        frustum.intersectsBox(box) &&
        (batch.section === section || doors.every((door) => door.allows(batch.section, box)))
    }
  }
}
