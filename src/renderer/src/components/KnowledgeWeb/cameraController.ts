import { PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export function createCameraController(
  canvas: HTMLCanvasElement,
  radius: number
): {
  camera: PerspectiveCamera
  controls: OrbitControls
  resize: (width: number, height: number) => void
  reset: () => void
} {
  const camera = new PerspectiveCamera(46, 1, 0.1, Math.max(20000, radius * 35))
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.1
  controls.minDistance = 12
  controls.maxDistance = Math.max(100000, radius * 9)
  controls.rotateSpeed = 0.65
  controls.zoomSpeed = 0.8
  controls.panSpeed = 0.7
  controls.screenSpacePanning = true
  let distance = radius * 3
  const direction = new Vector3(0.22, 0.12, 1).normalize()
  function reset(): void {
    // Reset also clears any remaining damping momentum.
    controls.enableDamping = false
    controls.reset()
    controls.target.set(0, 0, 0)
    camera.position.copy(direction).multiplyScalar(distance)
    camera.lookAt(controls.target)
    controls.update()
    controls.enableDamping = true
  }
  function resize(width: number, height: number): void {
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    const vertical = (camera.fov * Math.PI) / 360
    const limitingAngle = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect))
    distance = (radius / Math.sin(limitingAngle)) * 1.1
  }
  reset()
  return { camera, controls, resize, reset }
}
