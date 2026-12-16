import test from 'node:test'
import assert from 'node:assert/strict'
import { stations, stops, spawn, sample } from '../../src/world/route.ts'
import { nextStop, whereabouts } from '../../src/ui/navigation.ts'

test('all station tickets and shaft levels follow actual positions', () => {
  for (const [i, station] of stations.entries()) {
    const here = whereabouts(spawn(i))
    assert.equal(here.index, i)
    assert.ok(here.name.includes(station.label))
  }
  assert.equal(whereabouts(sample((stops.descent + stops.base) / 2)).name, '竖井 · 螺旋梯')
})

test('tour hints skip side rooms and follow the direction of travel', () => {
  assert.equal(nextStop(stops.entry, 1), '竖井上层')
  assert.equal(nextStop(stops.descent, 1), '竖井底层')
  assert.equal(nextStop(stops.descent, -1), '竖井上层')
  assert.equal(nextStop(stations[4].s, 1), '走廊尽头')
  assert.equal(nextStop(stations[4].s, -1), '走廊 2')
  assert.equal(nextStop(stops.end, 1), '终点')
})
