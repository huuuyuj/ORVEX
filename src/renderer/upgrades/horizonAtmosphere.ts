import * as THREE from 'three';

/**
 * Physical Rayleigh/Mie-inspired atmospheric sky shader material (#02).
 * Lightweight single-pass ShaderMaterial safe for both discrete GPUs and software WebGL.
 */
export function createAtmosphericSkyMaterial(sunDir: THREE.Vector3 = new THREE.Vector3(0.4, 0.5, 0.7)): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSunDirection: { value: sunDir.clone().normalize() },
      uTurbidity: { value: 2.2 },
      uZenithColor: { value: new THREE.Color('#1d4b8f') },
      uHorizonColor: { value: new THREE.Color('#a7c7e7') },
      uGroundColor: { value: new THREE.Color('#2a2d34') },
      uSunColor: { value: new THREE.Color('#fff2cf') },
      uExposure: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDirection;
      uniform float uTurbidity;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGroundColor;
      uniform vec3 uSunColor;
      uniform float uExposure;
      varying vec3 vWorldDir;

      void main() {
        vec3 dir = normalize(vWorldDir);
        float elev = dir.y;
        vec3 sunDir = normalize(uSunDirection);
        float sunCos = max(dot(dir, sunDir), 0.0);

        // Smooth sky gradient (Rayleigh feel)
        float skyT = pow(clamp(elev, 0.0, 1.0), 0.52);
        vec3 col = mix(uHorizonColor, uZenithColor, skyT);

        // Below horizon ground blend
        if (elev < 0.0) {
          float gT = clamp(-elev * 3.5, 0.0, 1.0);
          col = mix(uHorizonColor * 0.75, uGroundColor, gT);
        }

        // Mie forward-scattering glow + solar disc
        float mieGlow = pow(sunCos, max(4.0, 28.0 / uTurbidity)) * (0.28 + 0.14 * uTurbidity);
        float sunDisc = smoothstep(0.9985, 0.9996, sunCos) * 2.2;
        float horizonWarm = pow(1.0 - abs(elev), 4.0) * max(0.0, 1.0 - abs(sunDir.y) * 1.4) * 0.35;

        col += uSunColor * (mieGlow + sunDisc) + vec3(1.0, 0.55, 0.25) * horizonWarm;
        col *= uExposure;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Updates sky colors smoothly from time-of-day (0..24 hours) without reallocating objects.
 */
export function updateAtmosphericSkyByHour(mat: THREE.ShaderMaterial, hours: number): void {
  const norm = ((hours % 24) + 24) % 24;
  const sunAngle = ((norm - 6) / 12) * Math.PI;
  const elev = Math.sin(sunAngle);
  const az = Math.cos(sunAngle);

  const dir = mat.uniforms.uSunDirection.value as THREE.Vector3;
  dir.set(az * 0.85, elev, 0.42).normalize();

  const zenith = mat.uniforms.uZenithColor.value as THREE.Color;
  const horizon = mat.uniforms.uHorizonColor.value as THREE.Color;
  const sunCol = mat.uniforms.uSunColor.value as THREE.Color;

  if (elev > 0.22) {
    // Daytime
    zenith.setRGB(0.11, 0.29, 0.58);
    horizon.setRGB(0.65, 0.78, 0.92);
    sunCol.setRGB(1.0, 0.95, 0.84);
  } else if (elev > -0.12) {
    // Golden sunrise / sunset
    const t = (elev + 0.12) / 0.34;
    zenith.setRGB(0.09 + 0.08 * t, 0.14 + 0.12 * t, 0.32 + 0.18 * t);
    horizon.setRGB(0.95, 0.48 + 0.24 * t, 0.28 + 0.36 * t);
    sunCol.setRGB(1.0, 0.68 + 0.24 * t, 0.36 + 0.36 * t);
  } else {
    // Night
    zenith.setRGB(0.02, 0.04, 0.09);
    horizon.setRGB(0.08, 0.11, 0.19);
    sunCol.setRGB(0.55, 0.68, 0.95);
  }
}

/**
 * Water shoreline foam & depth ripple shader material (#03).
 */
export function createShorelineWaterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uShallowColor: { value: new THREE.Color('#2ca6b8') },
      uDeepColor: { value: new THREE.Color('#0c3852') },
      uFoamColor: { value: new THREE.Color('#eaf8ff') },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWaveHeight;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w1 = sin(p.x * 0.45 + uTime * 1.45) * 0.14;
        float w2 = cos(p.z * 0.55 + uTime * 1.15) * 0.11;
        p.y += w1 + w2;
        vWaveHeight = w1 + w2;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uFoamColor;
      varying vec2 vUv;
      varying float vWaveHeight;
      void main() {
        float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
        float shoreBand = smoothstep(0.14, 0.0, edgeDist);
        float ripple = sin(edgeDist * 55.0 - uTime * 3.2) * 0.5 + 0.5;
        float crestFoam = smoothstep(0.12, 0.24, vWaveHeight) * 0.45;
        float foamMask = clamp(shoreBand * (0.55 + 0.45 * ripple) + crestFoam, 0.0, 1.0);
        vec3 waterCol = mix(uDeepColor, uShallowColor, clamp(shoreBand + 0.35, 0.0, 1.0));
        vec3 finalCol = mix(waterCol, uFoamColor, foamMask);
        gl_FragColor = vec4(finalCol, mix(0.84, 0.96, foamMask));
      }
    `,
  });
}

/**
 * GPU-instanced wind-swaying & actor-trample grass field (#04).
 * Pre-computes transforms once and animates blades entirely on the GPU vertex shader.
 */
export function createWindGrassField(params: {
  count?: number;
  spread?: number;
  baseColor?: string;
  tipColor?: string;
}): { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial; dispose: () => void } {
  const count = Math.max(50, Math.min(8000, params.count ?? 1200));
  const spread = params.spread ?? 28;

  const geo = new THREE.PlaneGeometry(0.16, 0.72, 1, 3);
  geo.translate(0, 0.36, 0);

  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWindStrength: { value: 0.28 },
      uActorPos: { value: new THREE.Vector3(0, -100, 0) },
      uBaseColor: { value: new THREE.Color(params.baseColor ?? '#1e4220') },
      uTipColor: { value: new THREE.Color(params.tipColor ?? '#6db046') },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uWindStrength;
      uniform vec3 uActorPos;
      varying float vHeight;
      void main() {
        vHeight = uv.y;
        vec3 localPos = position;
        vec4 instWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float sway = sin(uTime * 2.1 + instWorld.x * 0.45 + instWorld.z * 0.35) * uWindStrength;
        localPos.x += sway * vHeight * vHeight;
        localPos.z += sway * 0.4 * vHeight * vHeight;

        vec2 toBlade = instWorld.xz - uActorPos.xz;
        float dist = length(toBlade);
        if (dist < 1.8) {
          float push = (1.0 - dist / 1.8) * 0.55 * vHeight;
          vec2 dir = dist > 0.01 ? toBlade / dist : vec2(1.0, 0.0);
          localPos.xz += dir * push;
        }
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(localPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBaseColor;
      uniform vec3 uTipColor;
      varying float vHeight;
      void main() {
        vec3 col = mix(uBaseColor, uTipColor, smoothstep(0.0, 1.0, vHeight));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.name = 'OrvexWindGrassField';
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Deterministic pseudo-random distribution so scenes stay stable across reloads
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i++) {
    const x = (rand() - 0.5) * spread;
    const z = (rand() - 0.5) * spread;
    const s = 0.75 + rand() * 0.55;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(s, s * (0.85 + rand() * 0.4), s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    color.setHSL(0.28 + (rand() - 0.5) * 0.04, 0.45, 0.36 + rand() * 0.14);
    mesh.setColorAt(i, color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();

  return {
    mesh,
    material,
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}
