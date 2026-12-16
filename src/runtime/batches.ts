import { Box3, BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3, type Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Section } from '../world/assembly.ts'

export type Batch = {
  section: Section
  mesh: Mesh
}

// Metres. Keep cells small around the shaft.
const cellSize: Record<Section, number> = {
  'transition-01': 7,
  shaft: 4.8,
  'corridor-02': 5.5,
}

// White-model positions already use world metres. Keep the material boundary
// and a shared vertex buffer per group. Only triangle indices are partitioned.
export function batchSection(section: Section, meshes: Mesh[]) {
  const batches: Batch[] = []
  const groups = new Map<Material, Mesh[]>()
  for (const mesh of meshes) {
    const material = mesh.material
    if (Array.isArray(material) || material.transparent) {
      mesh.geometry.computeBoundingBox()
      batches.push({ section, mesh })
      continue
    }
    if (!groups.has(material)) groups.set(material, [])
    groups.get(material)!.push(mesh)
  }

  for (const [material, group] of groups) {
    const merged = mergeGeometries(group.map(({ geometry }) => geometry))
    const position = merged.attributes.position
    const indices = merged.index!.array
    const spanning: number[] = []
    const cells = new Map<number, number[]>()
    const size = cellSize[section]
    const p = position.array
    const edge = (a: number, b: number) =>
      Math.abs(p[a] - p[b]) + Math.abs(p[a + 1] - p[b + 1]) + Math.abs(p[a + 2] - p[b + 2])
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3
      // Long wall polygons would inflate an entire cell's bounds.
      if (edge(a, b) > size / 2 || edge(a, c) > size / 2 || edge(b, c) > size / 2) {
        spanning.push(i)
        continue
      }
      const x = Math.floor((p[a] + p[b] + p[c]) / (3 * size))
      const y = Math.floor((p[a + 1] + p[b + 1] + p[c + 1]) / (3 * size))
      const z = Math.floor((p[a + 2] + p[b + 2] + p[c + 2]) / (3 * size))
      const key = x + 1024 * (y + 1024 * z)
      let cell = cells.get(key)
      if (!cell) cells.set(key, (cell = []))
      cell.push(i)
    }
    // Tiny remnants cost a draw each. Keep them with the long faces.
    for (const [key, cell] of cells) {
      if (cell.length >= 64) continue
      spanning.push(...cell)
      cells.delete(key)
    }
    if (spanning.length) cells.set(-1, spanning)
    for (const cell of cells.values()) {
      const g = new BufferGeometry()
      g.setAttribute('position', position)
      const corners = new (indices instanceof Uint16Array ? Uint16Array : Uint32Array)(
        cell.length * 3,
      )
      for (let i = 0; i < cell.length; i++) {
        const k = cell[i]
        corners[3 * i] = indices[k]
        corners[3 * i + 1] = indices[k + 1]
        corners[3 * i + 2] = indices[k + 2]
      }
      g.setIndex(new BufferAttribute(corners, 1))
      // computeBoundingBox() would include all vertices of the shared buffer.
      const mesh = new Mesh(g, material)
      const box = new Box3(),
        point = new Vector3()
      for (const i of corners) box.expandByPoint(point.fromBufferAttribute(position, i))
      g.boundingBox = box
      g.boundingSphere = box.getBoundingSphere(new Sphere())
      mesh.frustumCulled = false
      batches.push({ section, mesh })
    }
  }
  return batches
}
