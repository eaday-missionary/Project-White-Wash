import * as THREE from 'three'

/** Two small batches: soft dust and sparse, slowly drifting image-painted streaks. */
export function createVoidAtmosphere(
  scene: THREE.Scene,
  atlas: THREE.Texture
): {
  update: (elapsed: number, camera: THREE.Camera) => void
  dispose: () => void
} {
  let seed = 74291
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
  const geometries: THREE.InstancedBufferGeometry[] = []
  const materials: THREE.ShaderMaterial[] = []
  const meshes = [false, true].map((streak) => {
    const count = streak ? 28 : 420
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3)
    )
    geometry.setIndex([0, 1, 2, 1, 3, 2])
    const centers: number[] = [],
      parameters: number[] = [],
      timing: number[] = []
    for (let i = 0; i < count; i++) {
      const z = random() * 2 - 1,
        angle = random() * Math.PI * 2
      const radius = 1000 + random() * 4200
      const ring = Math.sqrt(1 - z * z) * radius
      centers.push(Math.cos(angle) * ring, Math.sin(angle) * ring, z * radius)
      parameters.push(
        streak ? 5 + random() * 10 : 10 + random() * 14,
        streak ? 90 + random() * 230 : 10 + random() * 14,
        random() * Math.PI * 2,
        Math.floor(random() * 10)
      )
      timing.push(random() * 40, 14 + random() * 20, random() * Math.PI * 2)
    }
    geometry.setAttribute(
      'center',
      new THREE.InstancedBufferAttribute(new Float32Array(centers), 3)
    )
    geometry.setAttribute(
      'parameters',
      new THREE.InstancedBufferAttribute(new Float32Array(parameters), 4)
    )
    geometry.setAttribute('timing', new THREE.InstancedBufferAttribute(new Float32Array(timing), 3))
    geometry.instanceCount = count
    const material = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        origin: { value: new THREE.Vector3() },
        atlas: { value: atlas },
        streak: { value: streak }
      },
      vertexShader: `
        attribute vec3 center; attribute vec4 parameters; attribute vec3 timing;
        uniform float time; uniform vec3 origin; uniform bool streak;
        varying vec2 atmosphereUv; varying float opacity; varying float image;
        void main() {
          atmosphereUv = position.xy + 0.5; image = parameters.w;
          float cycle = mod(time + timing.x, timing.y) / timing.y;
          float envelope = smoothstep(0.0, 0.10, cycle) * (1.0 - smoothstep(0.20, 0.36, cycle));
          opacity = streak ? envelope * 0.22 : 0.32 + 0.12 * sin(time * 0.23 + timing.z);
          vec3 drift = vec3(sin(time * 0.035 + timing.z), cos(time * 0.027 + timing.z), sin(time * 0.02 + timing.z)) * 32.0;
          vec4 view = modelViewMatrix * vec4(center + origin + drift, 1.0);
          vec2 offset = position.xy * parameters.xy;
          float c = cos(parameters.z), s = sin(parameters.z);
          view.xy += mat2(c, -s, s, c) * offset;
          gl_Position = projectionMatrix * view;
        }
      `,
      fragmentShader: `
        uniform sampler2D atlas; uniform bool streak;
        varying vec2 atmosphereUv; varying float opacity; varying float image;
        void main() {
          float coverage;
          if (streak) {
            vec2 tile = vec2(mod(image, 2.0), 4.0 - floor(image / 2.0));
            vec2 atlasUv = (tile * vec2(260.0, 516.0) + vec2(2.0) + atmosphereUv * vec2(256.0, 512.0)) / vec2(520.0, 2580.0);
            vec4 ink = texture2D(atlas, atlasUv);
            coverage = ink.a * ink.r;
          } else coverage = exp(-dot(atmosphereUv - 0.5, atmosphereUv - 0.5) * 22.0) * (1.0 - smoothstep(0.3, 0.5, length(atmosphereUv - 0.5)));
          gl_FragColor = vec4(vec3(0.83, 0.87, 0.94), coverage * opacity);
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = streak ? 'void-brush-streaks' : 'void-soft-particles'
    mesh.frustumCulled = false
    mesh.renderOrder = -10
    scene.add(mesh)
    geometries.push(geometry)
    materials.push(material)
    return mesh
  })
  return {
    update(elapsed, camera): void {
      materials.forEach((material) => {
        material.uniforms.time.value = elapsed
        // Follow the viewer to keep the sparse field endless, while retaining world orientation.
        material.uniforms.origin.value.copy(camera.position)
      })
    },
    dispose(): void {
      scene.remove(...meshes)
      geometries.forEach((geometry) => geometry.dispose())
      materials.forEach((material) => material.dispose())
    }
  }
}
