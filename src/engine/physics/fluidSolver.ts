import { EntityData } from '../core/types';

export interface SphParticle {
  emitterId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  density: number;
  pressure: number;
  radius: number;
  color: [number, number, number];
  age: number;
}

export class SphFluidSolver {
  public particles: SphParticle[] = [];
  private spawnAccum = new Map<string, number>();

  public clear(): void {
    this.particles.length = 0;
    this.spawnAccum.clear();
  }

  public step(entities: EntityData[], dt: number): void {
    const safeDt = Math.min(0.033, Math.max(0.001, dt));
    const emitters = entities.filter((e) => e.active && e.fluidEmitter?.enabled);
    const activeIds = new Set(emitters.map((e) => e.id));

    // Remove particles belonging to deleted/disabled emitters or expired age
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      if (!activeIds.has(p.emitterId) || p.age > 14.0) {
        this.particles.splice(i, 1);
      }
    }

    // Spawn new fluid droplets per emitter
    for (const em of emitters) {
      const fe = em.fluidEmitter!;
      const existingCount = this.particles.reduce(
        (acc, p) => (p.emitterId === em.id ? acc + 1 : acc),
        0,
      );
      const maxForEmitter = Math.min(400, Math.max(16, Math.round(fe.maxParticles)));
      let accum = (this.spawnAccum.get(em.id) ?? 0) + fe.emissionRate * safeDt;
      const toSpawn = Math.min(Math.floor(accum), Math.max(0, maxForEmitter - existingCount));
      accum -= Math.floor(accum);
      this.spawnAccum.set(em.id, accum);

      for (let s = 0; s < toSpawn; s++) {
        const idx = existingCount + s;
        const angle = idx * 2.39996323;
        const radial = Math.min(0.32, 0.06 + (idx % 7) * 0.035);
        this.particles.push({
          emitterId: em.id,
          x: em.transform.position[0] + Math.cos(angle) * radial,
          y: em.transform.position[1] - (s * 0.04),
          z: em.transform.position[2] + Math.sin(angle) * radial,
          vx: Math.cos(angle) * 0.55,
          vy: -0.6,
          vz: Math.sin(angle) * 0.55,
          density: fe.restDensity,
          pressure: 0,
          radius: Math.max(0.05, fe.particleRadius),
          color: [
            fe.fluidColor?.[0] ?? 0.16,
            fe.fluidColor?.[1] ?? 0.68,
            fe.fluidColor?.[2] ?? 0.96,
          ],
          age: 0,
        });
      }
    }

    const n = this.particles.length;
    if (n === 0) return;

    const firstFe = emitters[0]?.fluidEmitter;
    const h = Math.max(0.28, (firstFe?.particleRadius ?? 0.14) * 3.0);
    const h2 = h * h;
    const restDensity = Math.max(100, (firstFe?.restDensity ?? 1.0) * 1000);
    const stiffness = Math.max(2, 12 + (firstFe?.surfaceTension ?? 0.4) * 18);
    const viscosity = Math.max(0.01, firstFe?.viscosity ?? 0.18);
    const gravityY = -9.81 * (firstFe?.gravityScale ?? 1.0);

    // 1. Density & Tait/linear EOS Pressure pass
    for (let i = 0; i < n; i++) {
      const pi = this.particles[i];
      let rho = 0;
      for (let j = 0; j < n; j++) {
        const pj = this.particles[j];
        const dx = pi.x - pj.x;
        const dy = pi.y - pj.y;
        const dz = pi.z - pj.z;
        const r2 = dx * dx + dy * dy + dz * dz;
        if (r2 < h2) {
          const diff = h2 - r2;
          rho += (diff * diff * diff) / (h2 * h2 * h2);
        }
      }
      pi.density = Math.max(1.0, rho * restDensity * 0.65);
      pi.pressure = stiffness * Math.max(-0.35, pi.density / restDensity - 1.0);
    }

    // Collect solid scene obstacles (exclude fluid emitters themselves & triggers)
    const obstacles = entities.filter(
      (e) =>
        e.active &&
        !e.fluidEmitter &&
        (e.collider?.enabled || e.meshRenderer?.enabled) &&
        !e.collider?.isTrigger,
    );

    // 2. Pressure gradient + viscosity + integration + collision response
    for (let i = 0; i < n; i++) {
      const pi = this.particles[i];
      let fx = 0;
      let fy = gravityY;
      let fz = 0;

      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const pj = this.particles[j];
        const dx = pi.x - pj.x;
        const dy = pi.y - pj.y;
        const dz = pi.z - pj.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > 1e-6 && distSq < h2) {
          const dist = Math.sqrt(distSq);
          const w = 1.0 - dist / h;
          const pressureTerm = ((pi.pressure + pj.pressure) * 0.5 * w) / dist;
          fx += dx * pressureTerm * 1.45;
          fy += dy * pressureTerm * 1.45;
          fz += dz * pressureTerm * 1.45;

          const viscFactor = viscosity * w;
          fx += (pj.vx - pi.vx) * viscFactor * 4.0;
          fy += (pj.vy - pi.vy) * viscFactor * 4.0;
          fz += (pj.vz - pi.vz) * viscFactor * 4.0;
        }
      }

      pi.vx = (pi.vx + fx * safeDt) * 0.994;
      pi.vy = (pi.vy + fy * safeDt) * 0.994;
      pi.vz = (pi.vz + fz * safeDt) * 0.994;

      pi.x += pi.vx * safeDt;
      pi.y += pi.vy * safeDt;
      pi.z += pi.vz * safeDt;
      pi.age += safeDt;

      // Ground plane y = 0 collision
      const minY = pi.radius * 0.7;
      if (pi.y < minY) {
        pi.y = minY;
        if (pi.vy < 0) pi.vy *= -0.28;
        pi.vx *= 0.94;
        pi.vz *= 0.94;
      }

      // Scene obstacle bounds collision (AABB / Sphere)
      for (const obs of obstacles) {
        const hx = Math.abs(obs.transform.scale[0] * (obs.collider?.size[0] ?? 1)) * 0.5;
        const hy = Math.abs(obs.transform.scale[1] * (obs.collider?.size[1] ?? 1)) * 0.5;
        const hz = Math.abs(obs.transform.scale[2] * (obs.collider?.size[2] ?? 1)) * 0.5;
        const cx = obs.transform.position[0] + (obs.collider?.center[0] ?? 0);
        const cy = obs.transform.position[1] + (obs.collider?.center[1] ?? 0);
        const cz = obs.transform.position[2] + (obs.collider?.center[2] ?? 0);

        const clampedX = Math.max(cx - hx, Math.min(cx + hx, pi.x));
        const clampedY = Math.max(cy - hy, Math.min(cy + hy, pi.y));
        const clampedZ = Math.max(cz - hz, Math.min(cz + hz, pi.z));
        const dx = pi.x - clampedX;
        const dy = pi.y - clampedY;
        const dz = pi.z - clampedZ;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < pi.radius * pi.radius && d2 > 1e-8) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          const nz = dz / d;
          const pen = pi.radius - d;
          pi.x += nx * pen;
          pi.y += ny * pen;
          pi.z += nz * pen;
          const vn = pi.vx * nx + pi.vy * ny + pi.vz * nz;
          if (vn < 0) {
            pi.vx -= 1.3 * vn * nx;
            pi.vy -= 1.3 * vn * ny;
            pi.vz -= 1.3 * vn * nz;
          }
        }
      }
    }
  }
}
