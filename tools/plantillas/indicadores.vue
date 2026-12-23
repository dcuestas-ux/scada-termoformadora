<template>
  <!-- Misma altura y letra adaptativa que las tarjetas de NX y ABB (ver tarjeta_sistema.vue) -->
  <div class="apm-kpi-c">
    <div class="apm-kpi" v-if="p">
      <div class="apm-cab"><span>Rendimiento del ciclo</span></div>
      <div class="apm-kpi-ppal">
        <div>
          <div class="apm-kpi-et">Ciclo por pieza</div>
          <div class="apm-kpi-num">{{ p.ciclo !== null ? coma(p.ciclo, 1) + ' s' : '—' }}</div>
        </div>
        <div class="apm-kpi-ref">
          <div><i class="apm-ref apm-ref-meta"></i>Meta con robot <b>{{ coma(p.meta, 1) }} s</b></div>
          <div><i class="apm-ref apm-ref-manual"></i>Carga a mano <b>{{ coma(p.manual, 1) }} s</b></div>
        </div>
      </div>
      <!-- escala 0–12 s: pista neutra, marcas de referencia y aguja del ciclo medido -->
      <div class="apm-escala">
        <div class="apm-marca apm-ref-meta" :style="{ left: pct(p.meta) }"></div>
        <div class="apm-marca apm-ref-manual" :style="{ left: pct(p.manual) }"></div>
        <div v-if="p.ciclo !== null" class="apm-aguja" :style="{ left: pct(p.ciclo) }"></div>
      </div>
      <div class="apm-kpi-nota">
        {{ p.ciclo !== null ? 'Últimas cargas' : (p.cicloUltimo ? 'Sin cargas recientes (último: ' + coma(p.cicloUltimo, 1) + ' s)' : 'Sin cargas suficientes') }}
      </div>
      <div class="apm-kpi-grid">
        <div class="apm-kpi-d"><div class="apm-kpi-et">Piezas / hora</div><div class="apm-kpi-med">{{ v(p.piezasHora) }}</div></div>
        <div class="apm-kpi-d"><div class="apm-kpi-et">Frente a carga a mano</div><div class="apm-kpi-med">{{ p.mejoraManual !== null ? (p.mejoraManual > 0 ? '−' : '+') + Math.abs(p.mejoraManual) + ' %' : '—' }}</div></div>
        <div class="apm-kpi-d"><div class="apm-kpi-et">Piezas cargadas</div><div class="apm-kpi-med">{{ v(p.cargadas) }}</div></div>
        <div class="apm-kpi-d"><div class="apm-kpi-et">Tomas fallidas</div><div class="apm-kpi-med">{{ v(p.fallidas) }}<small v-if="p.pctFallidas !== null"> · {{ coma(p.pctFallidas, 1) }} %</small></div></div>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  computed: {
    p () { return this.msg && this.msg.payload && 'meta' in this.msg.payload ? this.msg.payload : null }
  },
  methods: {
    v (x) { return x === null || x === undefined ? '—' : x },
    coma (x, d) { return Number(x).toFixed(d).replace('.', ',') },
    pct (s) { return Math.max(0, Math.min(100, s / 12 * 100)) + '%' }
  }
}
</script>

<style>
.apm-kpi { display: flex; flex-direction: column; gap: 0.4em; color: var(--apm-text); }
.apm-kpi-ppal { display: flex; justify-content: space-between; align-items: flex-end; }
.apm-kpi-et { font-size: 0.78em; color: var(--apm-text-2); text-transform: uppercase; letter-spacing: 0.4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-kpi-num { font-size: 2.3em; font-weight: 700; line-height: 1.05; color: var(--apm-text); }
.apm-kpi-ref { font-size: 0.92em; color: var(--apm-text-2); text-align: right; line-height: 1.6; }
.apm-kpi-ref b { color: var(--apm-text); }
.apm-ref { display: inline-block; width: 12px; height: 3px; margin-right: 6px; vertical-align: middle; }
.apm-ref-meta { background: var(--apm-running); }
.apm-ref-manual { background: #8495A8; }
.apm-escala { position: relative; height: 10px; margin: 0.2em 0 0.2em; border-radius: 2px;
              background: var(--apm-stopped-bg); border: 1px solid var(--apm-border); flex: none; }
.apm-marca { position: absolute; top: -4px; bottom: -4px; width: 3px; margin-left: -1px; }
.apm-aguja { position: absolute; top: -5px; bottom: -5px; width: 6px; margin-left: -3px; border-radius: 1px;
             background: var(--apm-accent); transition: left 0.6s ease; }
.apm-kpi-nota { font-size: 0.88em; color: var(--apm-text-2); }
/* los cuatro datos se reparten el resto de la altura, igual que el resumen de las tarjetas vecinas */
.apm-kpi-grid { flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 0.4em 0.7em; }
.apm-kpi-d { background: var(--apm-surface); border: 1px solid var(--apm-border-suave); padding: 0.3em 0.6em; min-width: 0; }
.apm-kpi-med { font-size: 1.45em; font-weight: 700; line-height: 1.15; font-variant-numeric: tabular-nums; }
.apm-kpi-med small { font-size: 0.55em; font-weight: 400; color: var(--apm-text-2); }
</style>
