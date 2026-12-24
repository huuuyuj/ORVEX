// Off-thread Web Worker utility for geometry optimization, HLOD batching, and texture atlas packing.

export interface WorkerOptimizeMeshRequest {
  type: 'optimizeMesh';
  positions: Float32Array;
  quantizeBits?: number;
}

export interface WorkerOptimizeMeshResult {
  vertexCount: number;
  uniqueVertexEstimate: number;
  compressionRatio: number;
  elapsedMs: number;
}

export function runOffThreadMeshOptimization(
  positions: Float32Array,
  quantizeBits = 12,
): Promise<WorkerOptimizeMeshResult> {
  return new Promise((resolve) => {
    const start = performance.now();
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') {
      const result = computeMeshQuantizeStats(positions, quantizeBits, start);
      resolve(result);
      return;
    }

    const workerScript = `
      self.onmessage = function(e) {
        const { positions, quantizeBits } = e.data;
        const scale = Math.pow(2, quantizeBits || 12);
        const seen = new Set();
        for (let i = 0; i + 2 < positions.length; i += 3) {
          const qx = Math.round(positions[i] * scale);
          const qy = Math.round(positions[i + 1] * scale);
          const qz = Math.round(positions[i + 2] * scale);
          seen.add(qx + ':' + qy + ':' + qz);
        }
        const totalVerts = Math.floor(positions.length / 3);
        const uniqueVerts = seen.size;
        self.postMessage({
          vertexCount: totalVerts,
          uniqueVertexEstimate: uniqueVerts,
          compressionRatio: totalVerts > 0 ? Number((uniqueVerts / totalVerts).toFixed(3)) : 1,
        });
      };
    `;

    try {
      const blob = new Blob([workerScript], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      const copy = new Float32Array(positions);
      worker.onmessage = (ev) => {
        const data = ev.data as Omit<WorkerOptimizeMeshResult, 'elapsedMs'>;
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve({
          ...data,
          elapsedMs: Number((performance.now() - start).toFixed(2)),
        });
      };
      worker.onerror = () => {
        worker.terminate();
        URL.revokeObjectURL(url);
        resolve(computeMeshQuantizeStats(positions, quantizeBits, start));
      };
      worker.postMessage({ positions: copy, quantizeBits }, [copy.buffer]);
    } catch {
      resolve(computeMeshQuantizeStats(positions, quantizeBits, start));
    }
  });
}

function computeMeshQuantizeStats(
  positions: Float32Array,
  quantizeBits: number,
  startMs: number,
): WorkerOptimizeMeshResult {
  const scale = Math.pow(2, quantizeBits || 12);
  const seen = new Set<string>();
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const qx = Math.round(positions[i] * scale);
    const qy = Math.round(positions[i + 1] * scale);
    const qz = Math.round(positions[i + 2] * scale);
    seen.add(`${qx}:${qy}:${qz}`);
  }
  const totalVerts = Math.floor(positions.length / 3);
  const uniqueVerts = seen.size;
  return {
    vertexCount: totalVerts,
    uniqueVertexEstimate: uniqueVerts,
    compressionRatio: totalVerts > 0 ? Number((uniqueVerts / totalVerts).toFixed(3)) : 1,
    elapsedMs: Number((performance.now() - startMs).toFixed(2)),
  };
}
