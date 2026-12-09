import {
  Vector3,
  Line3,
  CurvePath,
  LineCurve3,
  QuadraticBezierCurve3,
  CubicBezierCurve3
} from 'three'

export interface NodeObstacle {
  center: Vector3
  radius: number
}

/** Visibility routing around conservative spheres keeps threads outside every node face. */
export function routeThread(
  start: Vector3,
  end: Vector3,
  source: NodeObstacle,
  target: NodeObstacle,
  obstacles: readonly NodeObstacle[],
  bendFractions: readonly [number, number] = [0.32, 0.36]
): Vector3[] {
  const outward = start.clone().sub(source.center).normalize()
  const inward = end.clone().sub(target.center).normalize()
  const separation = source.center.distanceTo(target.center)
  const extension = (
    point: Vector3,
    direction: Vector3,
    own: NodeObstacle,
    fraction: number
  ): Vector3 => {
    let reach = Math.max(own.radius + 12 - point.distanceTo(own.center), separation * fraction)
    // A long straight exit still cannot pierce another topic: shorten only for an obstacle.
    for (const obstacle of obstacles) {
      if (obstacle === own) continue
      const relative = obstacle.center.clone().sub(point)
      const along = relative.dot(direction)
      const perpendicularSq = relative.lengthSq() - along * along
      const radius = obstacle.radius + 5
      if (along > 0 && perpendicularSq < radius * radius)
        reach = Math.min(reach, along - Math.sqrt(radius * radius - perpendicularSq))
    }
    return point.clone().addScaledVector(direction, Math.max(4, reach))
  }
  const exit = extension(start, outward, source, bendFractions[0])
  const entry = extension(end, inward, target, bendFractions[1])
  const segment = new Line3()
  const nearest = new Vector3()
  const clear = (a: Vector3, b: Vector3): boolean => {
    segment.set(a, b)
    return obstacles.every(
      ({ center, radius }) =>
        segment.closestPointToPoint(center, true, nearest).distanceTo(center) >= radius + 2
    )
  }
  if (clear(exit, entry)) return [start, exit, entry, end]
  const points = [exit, entry]
  for (const obstacle of obstacles) {
    const { center, radius } = obstacle
    const supportRadius = Math.max(
      radius * 1.9 + 12,
      obstacle === source || obstacle === target ? separation * 0.28 : 0
    )
    // Twenty-six support points form a coarse shell; connections are visibility checked.
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++) {
          if (!(x || y || z)) continue
          const point = new Vector3(x, y, z).normalize().multiplyScalar(supportRadius).add(center)
          if (obstacles.every((o) => point.distanceTo(o.center) > o.radius + 3)) points.push(point)
        }
  }
  const distance = points.map(() => Infinity)
  const previous = points.map(() => -1)
  const visited = new Set<number>()
  const estimate = points.map((point) => point.distanceTo(entry))
  distance[0] = 0
  while (visited.size < points.length) {
    let current = -1
    for (let i = 0; i < points.length; i++)
      if (
        !visited.has(i) &&
        (current < 0 || distance[i] + estimate[i] < distance[current] + estimate[current])
      )
        current = i
    if (current < 0 || !Number.isFinite(distance[current])) break
    if (current === 1) {
      const route = [end, entry]
      for (let i = previous[1]; i >= 0; i = previous[i]) route.push(points[i])
      return [start, ...route.reverse()]
    }
    visited.add(current)
    for (let i = 0; i < points.length; i++) {
      if (visited.has(i)) continue
      const candidate = distance[current] + points[current].distanceTo(points[i])
      if (candidate < distance[i] && clear(points[current], points[i])) {
        distance[i] = candidate
        previous[i] = current
      }
    }
  }
  throw new Error('Unable to route a clear thread between these nodes.')
}

/** Round all routing joins into tangent-continuous curves, retaining planar exits. */
export function smoothThread(route: Vector3[], obstacles: readonly NodeObstacle[]): Vector3[] {
  const safe = (points: Vector3[]): boolean =>
    obstacles.every(({ center, radius }) => {
      // Endpoints may be inside their own conservative sphere, but never re-enter it.
      const distances = points.map((point) => point.distanceTo(center))
      const first = distances.findIndex((distance) => distance >= radius + 1)
      let last = distances.length - 1
      while (last >= 0 && distances[last] < radius + 1) last--
      return first >= 0 && distances.slice(first, last + 1).every((distance) => distance >= radius)
    })
  const start = route[0],
    end = route[route.length - 1]
  // Prefer one broad cubic arc. Control handles keep the original planar exit directions,
  // but the direction changes gradually along the entire stroke, without straight elbows.
  for (const reach of [1.7, 1.25, 0.85]) {
    const curve = new CubicBezierCurve3(
      start,
      start.clone().lerp(route[1], reach),
      end.clone().lerp(route[route.length - 2], reach),
      end
    )
    const points = curve.getSpacedPoints(256)
    if (safe(points)) return points
  }
  // Crowded graphs may need the visibility route; soften those joins as broadly as clearance allows.
  for (const rounding of [0.48, 0.32, 0.18, 0.08, 0.025]) {
    const curve = new CurvePath<Vector3>()
    let previous = route[0]
    for (let i = 1; i < route.length - 1; i++) {
      const corner = route[i]
      const cut =
        Math.min(corner.distanceTo(route[i - 1]), corner.distanceTo(route[i + 1])) * rounding
      const before = corner
        .clone()
        .addScaledVector(route[i - 1].clone().sub(corner).normalize(), cut)
      const after = corner
        .clone()
        .addScaledVector(route[i + 1].clone().sub(corner).normalize(), cut)
      curve.add(new LineCurve3(previous, before))
      curve.add(new QuadraticBezierCurve3(before, corner, after))
      previous = after
    }
    curve.add(new LineCurve3(previous, route[route.length - 1]))
    const points = curve.getSpacedPoints(192)
    if (safe(points)) return points
  }
  throw new Error('Unable to smooth a thread safely around nearby topics.')
}
