<template>
  <!-- Ritmo de producción: piezas por minuto frente al ideal y, con una orden del MES, frente al ritmo requerido para cumplirla.
       Reemplaza a la gráfica de real frente a plan, que siempre es una recta y no ayuda a decidir. -->
  <div class="apm-ri" v-if="p">
    <div class="apm-cab"><span>Ritmo</span><small>piezas buenas por minuto</small></div>
    <template v-if="p.iniciado">
      <div class="apm-ri-cifras">
        <div class="apm-ri-c"><div class="apm-ri-et">Actual · 5 min</div><div class="apm-ri-v" :class="clase">{{ coma(p.actual) }}</div></div>
        <div class="apm-ri-c"><div class="apm-ri-et">Ideal</div><div class="apm-ri-v">{{ coma(p.ideal) }}</div></div>
        <div class="apm-ri-c" v-if="p.requerido !== null"><div class="apm-ri-et">Requerido</div><div class="apm-ri-v apm-ri-req">{{ coma(p.requerido) }}</div></div>
      </div>
      <svg viewBox="0 0 300 86" class="apm-ri-svg" role="img" aria-label="Piezas buenas por minuto en los últimos minutos">
        <line x1="22" x2="298" y1="78" y2="78" class="apm-ri-eje" />
        <text x="19" :y="yv(p.ideal) + 3" class="apm-ri-t apm-ri-r">{{ coma(p.ideal) }}</text>
        <rect v-for="(b, i) in p.barras" :key="b.t" :x="26 + i * 23" :y="yv(b.n)" width="18" :height="Math.max(0.5, 78 - yv(b.n))"
              :class="b.parcial ? 'apm-ri-parcial' : (b.n >= p.ideal * 0.9 ? 'apm-ri-bien' : 'apm-ri-bajo')">
          <title>{{ hora(b.t) }} · {{ b.n }} piezas{{ b.parcial ? ' (minuto en curso)' : '' }}</title>
        </rect>
        <line x1="22" x2="298" :y1="yv(p.ideal)" :y2="yv(p.ideal)" class="apm-ri-ideal" />
        <line v-if="p.requerido !== null" x1="22" x2="298" :y1="yv(p.requerido)" :y2="yv(p.requerido)" class="apm-ri-requerido" />
      </svg>
      <div class="apm-ri-pie" v-if="p.orden">{{ decision }}</div>
    </template>
    <div v-else class="apm-ri-espera">Aún no hay datos del turno…</div>
  </div>
</template>

<script>
export default {
  computed: {
    p () { return this.msg && this.msg.payload && 'ideal' in this.msg.payload ? this.msg.payload : null },
    escala () { return Math.max(this.p.ideal, this.p.requerido || 0, ...this.p.barras.map(b => b.n), 1) * 1.15 },
    clase () {
      const r = this.p.actual / this.p.ideal
      return r >= 0.9 ? 'apm-ri-ok' : (r >= 0.7 ? 'apm-ri-av' : 'apm-ri-mal')
    },
    // lo que se puede decidir con estos números, en una o dos frases
    decision () {
      const p = this.p
      if (p.orden) {
        if (p.restante <= 0) return 'La orden ya está cumplida: cada pieza de más es excedente.'
        if (p.minsHastaFin !== null && p.minsHastaFin <= 0) return `La ventana de la orden ya cerró y faltan ${p.restante} piezas.`
        if (p.etaMin === null) return `Faltan ${p.restante} piezas y no hay ritmo para estimar cuándo terminan.`
        if (p.llega === false) return `A este ritmo faltan ${p.etaMin.toFixed(0)} min y la ventana cierra en ${p.minsHastaFin.toFixed(0)}: no alcanza. Hay que recuperar ${this.coma(p.requerido)}/min o pedir más tiempo.`
        return `A este ritmo la orden termina en ${p.etaMin.toFixed(0)} min (faltan ${p.restante} piezas)` + (p.minsHastaFin !== null ? `; la ventana cierra en ${p.minsHastaFin.toFixed(0)}.` : '.')
      }
      const pct = Math.round(p.actual / p.ideal * 100)
      return `Ritmo al ${pct} % del ideal. Cada minuto parado cuesta ${this.coma(p.ideal)} piezas.`
    }
  },
  methods: {
    yv (v) { return 78 - 68 * Math.min(1, v / this.escala) },
    coma (x) { return x === null || x === undefined ? '—' : Number(x).toFixed(1).replace('.', ',') },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) }
  }
}
</script>

<style>
.apm-ri { width: 100%; height: 222px; overflow: hidden; display: flex; flex-direction: column; gap: 4px; color: var(--apm-text); }
.apm-ri-cifras { display: flex; justify-content: space-between; gap: 6px; }
.apm-ri-c { min-width: 0; }
.apm-ri-et { font-size: 10.5px; color: var(--apm-text-2); text-transform: uppercase; letter-spacing: 0.3px; white-space: nowrap; }
.apm-ri-v { font-size: 24px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.apm-ri-ok { color: var(--apm-running); } .apm-ri-av, .apm-ri-mal { color: var(--apm-warning); }   /* ritmo bajo: mirar; no es una alarma */
.apm-ri-req { color: var(--apm-accent); }
.apm-ri-svg { width: 100%; height: auto; display: block; }
.apm-ri-t { fill: var(--apm-text-2); font-family: var(--apm-fuente); font-size: 8.5px; }
.apm-ri-r { text-anchor: end; }
.apm-ri-eje { stroke: var(--apm-border); stroke-width: 1; }
.apm-ri-bien { fill: #6B7F95; } .apm-ri-bajo { fill: var(--apm-warning); } .apm-ri-parcial { fill: var(--apm-equipo); }
.apm-ri-ideal { stroke: var(--apm-running); stroke-width: 1.2; stroke-dasharray: 4 3; }
.apm-ri-requerido { stroke: var(--apm-accent); stroke-width: 1.2; }
.apm-ri-pie { font-size: 12px; color: var(--apm-text-2); line-height: 1.35; }
.apm-ri-espera { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 10px 0; }
</style>
