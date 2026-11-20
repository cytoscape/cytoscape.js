interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Optional non-blocking elapsed queries, discarded whenever the clock disjoints. */
export class GlFrameTimer {
  private readonly ext: TimerExtension | null;
  private readonly pending: WebGLQuery[] = [];
  /** Most recent valid elapsed sample in milliseconds. */
  lastMs = 0;
  /** Number of valid samples read from this context. */
  readings = 0;

  /** Probe the context for asynchronous elapsed queries. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension(
      'EXT_disjoint_timer_query_webgl2',
    ) as TimerExtension | null;
  }

  /** Begin an elapsed query if a staging slot is available. */
  begin(): WebGLQuery | null {
    if (this.ext == null || this.pending.length >= 4) return null;
    const query = this.gl.createQuery();
    if (query != null) this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    return query;
  }

  /** Finish and stage the current query. */
  end(query: WebGLQuery | null): void {
    if (query == null || this.ext == null) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(query);
  }

  /** Collect completed, non-disjoint samples without waiting. */
  collect(): void {
    const { gl, ext, pending } = this;
    if (ext == null || pending.length === 0) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      this.lastMs = 0;
      this.destroy();
      return;
    }
    while (
      pending.length > 0 &&
      gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)
    ) {
      const query = pending.shift()!;
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      gl.deleteQuery(query);
      if (ms > 0) {
        this.lastMs = ms;
        this.readings++;
      }
    }
  }

  /** Drop every staged query. */
  destroy(): void {
    for (const query of this.pending) this.gl.deleteQuery(query);
    this.pending.length = 0;
  }
}
