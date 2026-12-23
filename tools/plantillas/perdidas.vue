<template>
  <div class="apm-pe" v-if="p">
    <div class="apm-cab"><span>Pérdidas del turno</span><small>en piezas, a {{ coma(p.ideal) }} s</small></div>
    <template v-if="p.iniciado && p.teorico > 0">
      <svg viewBox="0 0 400 170" class="apm-pe-svg" role="img" aria-label="Cascada de pérdidas de producción del turno">
        <g v-for="g in guias" :key="g.v">
          <line :x1="PL" x2="396" :y1="g.y" :y2="g.y" :class="g.v === 0 ? 'apm-pe-eje' : 'apm-pe-rej'" />
          <text :x="PL - 4" :y="g.y + 3" class="apm-pe-t apm-pe-der">{{ g.v }}</text>
        </g>
        <g v-for="(b, i) in barras" :key="b.et">
          <rect :x="b.x" :y="b.y" :width="BW" :height="b.h" :class="b.clase" />
          <text :x="b.x + BW / 2" :y="b.y - 4" class="apm-pe-t apm-pe-c apm-pe-v">{{ b.v }}</text>
          <text :x="b.x + BW / 2" y="164" class="apm-pe-t apm-pe-c">{{ b.et }}</text>
          <line v-if="i < barras.length - 1" :x1="b.x + BW" :x2="b.x + PASO" :y1="b.enlace" :y2="b.enlace" class="apm-pe-union" />
        </g>
      </svg>
    </template>
    <div v-else class="apm-pe-espera">Aún no hay datos del turno…</div>
  </div>
</template>

<script>
export default {
  data () { return { PL: 30, BW: 40, PASO: 73 } },
  computed: {
    p () { return this.msg && this.msg.payload && 'teorico' in this.msg.payload ? this.msg.payload : null },
    // eje vertical: de 0 a las piezas posibles
    t () { return Math.max(1, this.p.teorico) },
    guias () {
      const paso = this.t <= 8 ? 2 : Math.ceil(this.t / 4 / 5) * 5
      const g = []
      for (let v = 0; v <= this.t; v += paso) g.push({ v, y: this.y(v) })
      return g
    },
    barras () {
      const p = this.p, t = this.t
      const sec = [
        { et: 'Posibles', a: 0, b: t, v: p.teorico, clase: 'apm-pe-gris' },
        { et: 'Paros', a: t - p.paros, b: t, v: p.paros, clase: 'apm-pe-oscuro' },
        { et: 'Velocidad', a: t - p.paros - p.velocidad, b: t - p.paros, v: p.velocidad, clase: 'apm-pe-oscuro' },
        { et: 'Rechazos', a: Math.max(0, t - p.paros - p.velocidad - p.rechazos), b: t - p.paros - p.velocidad, v: p.rechazos, clase: 'apm-pe-aviso' },
        { et: 'Buenas', a: 0, b: p.buenas, v: p.buenas, clase: 'apm-pe-acento' }
      ]
      return sec.map((s, i) => ({
        et: s.et, v: s.v, clase: s.clase,
        x: this.PL + 8 + i * this.PASO,
        y: this.y(Math.max(s.a, s.b)),
        h: Math.max(1.5, Math.abs(this.y(s.a) - this.y(s.b))),
        enlace: this.y(i === 0 ? t : s.a)
      }))
    },
    mayor () {
      const c = [{ et: 'Los paros', v: this.p.paros }, { et: 'La velocidad', v: this.p.velocidad }, { et: 'Los rechazos', v: this.p.rechazos }]
      return c.sort((a, b) => b.v - a.v)[0]
    }
  },
  methods: {
    y (v) { return 18 + 126 * (1 - v / this.t) },
    coma (x) { return Number(x).toFixed(1).replace('.', ',') }
  }
}
</script>

<style>
.apm-pe { width: 100%; height: 222px; overflow: hidden; display: flex; flex-direction: column; gap: 4px; color: var(--apm-text); }
.apm-pe-svg { width: 100%; height: auto; display: block; }
.apm-pe-t { fill: var(--apm-text-2); font-family: var(--apm-fuente); font-size: 10px; }
.apm-pe-c { text-anchor: middle; } .apm-pe-der { text-anchor: end; }
.apm-pe-v { fill: var(--apm-text); font-size: 12px; font-weight: 700; }
.apm-pe-rej { stroke: var(--apm-border-suave); stroke-width: 0.8; }
.apm-pe-eje { stroke: var(--apm-border); stroke-width: 1; }
.apm-pe-union { stroke: var(--apm-border); stroke-width: 0.8; stroke-dasharray: 3 2; }
.apm-pe-gris { fill: var(--apm-equipo); }
.apm-pe-oscuro { fill: var(--apm-stopped); }
.apm-pe-aviso { fill: var(--apm-stopped); }
.apm-pe-acento { fill: var(--apm-accent); }
.apm-pe-pie { font-size: 12px; color: var(--apm-text-2); }
.apm-pe-pie b { color: var(--apm-text); }
.apm-pe-espera { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 10px 0; }
</style>
