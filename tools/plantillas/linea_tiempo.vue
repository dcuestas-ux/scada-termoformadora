<template>
  <!-- Línea de tiempo del turno. Fluida: las filas ocupan todo el ancho y alto de la tarjeta (nombre · barra · % en marcha),
       sin espacios en blanco a los lados ni abajo. -->
  <div class="apm-tl" v-if="p">
    <div class="apm-cab">
      <span>Línea de tiempo del turno
        <small v-if="p.inicio">desde las {{ hora(p.inicio) }} ({{ duracion(p.ahora - p.inicio) }})</small></span>
      <span class="apm-tl-leyenda">
        <span v-for="e in leyenda" :key="e.clave"><i :class="'apm-tl-cuadro apm-tl-' + e.clave"></i>{{ e.texto }}</span>
      </span>
    </div>

    <div v-if="p.inicio" class="apm-tl-cuerpo">
      <div v-for="f in p.filas" :key="f.clave" class="apm-tl-fila" :class="{ 'apm-tl-fila-prog': f.clave === 'programa' }">
        <span class="apm-tl-nombre" :class="{ 'apm-tl-fuerte': f.clave === 'linea' }">{{ f.nombre }}</span>
        <span class="apm-tl-pista">
          <i v-for="t in marcas" :key="'m' + t" class="apm-tl-rej" :style="{ left: pos(t) }"></i>
          <i v-for="(s, j) in f.segmentos" :key="j" class="apm-tl-seg" :class="'apm-tl-' + s.estado"
             :style="{ left: pos(s.desde), width: ancho(s.desde, s.hasta) }"
             :title="f.nombre + ' · ' + texto(s.estado) + ' · ' + hora(s.desde) + ' – ' + hora(s.hasta) + ' (' + duracion(s.hasta - s.desde) + ')'"></i>
        </span>
        <span class="apm-tl-pct">{{ f.clave === 'programa' ? enEstado(f, 'PROGRAMADO') : enMarcha(f) }} <small>{{ f.clave === 'programa' ? 'programado' : 'en marcha' }}</small></span>
      </div>
      <div class="apm-tl-fila apm-tl-eje">
        <span></span>
        <span class="apm-tl-pista apm-tl-pista-eje">
          <b v-for="t in marcas" :key="'e' + t" :style="{ left: pos(t) }">{{ etiqueta(t) }}</b>
        </span>
        <span></span>
      </div>
    </div>
    <div v-else class="apm-tl-espera">Iniciando el turno…</div>
  </div>
</template>

<script>
export default {
  computed: {
    p () { return this.msg && this.msg.payload && 'filas' in this.msg.payload ? this.msg.payload : null },
    // Marcas de tiempo «redondas» según el largo del turno: como máximo ~8 en el eje
    paso () {
      const d = Math.max(1, this.p.ahora - this.p.inicio)
      const pasos = [10, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map(s => s * 1000)
      return pasos.find(s => d / s <= 7) || 7200000
    },
    marcas () {
      const r = []
      for (let t = Math.ceil(this.p.inicio / this.paso) * this.paso; t <= this.p.ahora; t += this.paso) r.push(t)
      return r
    },
    leyenda () {
      const prog = this.p && this.p.filas.find(f => f.clave === 'programa')
      const extra = !prog ? [] : [{ clave: 'PROGRAMADO', texto: 'Programado' }]
        .concat(prog.segmentos.some(s => s.estado === 'PARO_PROG') ? [{ clave: 'PARO_PROG', texto: 'Paro programado' }] : [])
      return extra.concat([
        { clave: 'EN_MARCHA', texto: 'En marcha' }, { clave: 'DETENIDO', texto: 'Detenido' },
        { clave: 'FALLA', texto: 'Falla' }, { clave: 'SIN_COM', texto: 'Sin comunicación' }
      ])
    }
  },
  methods: {
    frac (t) {
      const d = Math.max(1, this.p.ahora - this.p.inicio)
      return (Math.min(Math.max(t, this.p.inicio), this.p.ahora) - this.p.inicio) / d
    },
    pos (t) { return (this.frac(t) * 100).toFixed(3) + '%' },
    ancho (a, b) { return Math.max(0.25, (this.frac(b) - this.frac(a)) * 100).toFixed(3) + '%' },
    etiqueta (t) {
      const f = new Date(t), dos = n => String(n).padStart(2, '0')
      return dos(f.getHours()) + ':' + dos(f.getMinutes()) + (this.paso < 60000 ? ':' + dos(f.getSeconds()) : '')
    },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) },
    duracion (ms) {
      const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = s % 60
      return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`)
    },
    texto (e) { return ({ PROGRAMADO: 'programado', PARO_PROG: 'paro programado', SIN_PROGRAMA: 'sin programa del MES', EN_MARCHA: 'en marcha', DETENIDO: 'detenido', FALLA: 'falla', SIN_COM: 'sin comunicación', SIN_DATO: 'sin dato' })[e] || e },
    enEstado (f, estado) {
      let total = 0, si = 0
      for (const s of f.segmentos) { const d = s.hasta - s.desde; total += d; if (s.estado === estado) si += d }
      return total ? (si / total * 100).toFixed(1).replace('.', ',') + ' %' : '—'
    },
    enMarcha (f) {
      let total = 0, marcha = 0
      for (const s of f.segmentos) { const d = s.hasta - s.desde; total += d; if (s.estado === 'EN_MARCHA') marcha += d }
      return total ? (marcha / total * 100).toFixed(1).replace('.', ',') + ' %' : '—'
    }
  }
}
</script>

<style>
.apm-tl { width: 100%; height: 163px; display: flex; flex-direction: column; gap: 6px; color: var(--apm-text); }
.apm-tl-leyenda { display: inline-flex; gap: 12px; font-size: 11.5px; font-weight: 400; color: var(--apm-text-2); letter-spacing: 0; }
.apm-tl-cuadro { display: inline-block; width: 11px; height: 11px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
/* el cuerpo reparte la altura: tres filas iguales y el eje */
.apm-tl-cuerpo { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: space-between; }
.apm-tl-fila { display: grid; grid-template-columns: 78px 1fr 118px; align-items: center; gap: 10px; flex: 1; min-height: 0; }
.apm-tl-eje { flex: 0 0 18px; }
.apm-tl-fila-prog { flex: 0.55; }
.apm-tl-fila-prog .apm-tl-pista { min-height: 9px; }
.apm-tl-PROGRAMADO { background: var(--apm-accent); }
.apm-tl-SIN_PROGRAMA { background: transparent; }
.apm-tl-PARO_PROG { background: var(--apm-cyan); }
.apm-tl-nombre { font-size: 13px; font-weight: 600; white-space: nowrap; }
.apm-tl-fuerte { font-weight: 700; }
.apm-tl-pct { font-size: 13px; font-weight: 700; white-space: nowrap; text-align: right; }
.apm-tl-pct small { font-weight: 400; color: var(--apm-text-2); font-size: 11.5px; }
.apm-tl-pista { position: relative; height: 80%; max-height: 30px; min-height: 16px; background: var(--apm-stopped-bg); border-radius: 2px; overflow: hidden; }
.apm-tl-pista-eje { background: none; overflow: visible; height: 16px; }
.apm-tl-pista-eje b { position: absolute; top: 2px; transform: translateX(-50%); font-weight: 400; font-size: 11px; color: var(--apm-text-2); white-space: nowrap; }
.apm-tl-seg { position: absolute; top: 0; bottom: 0; }
.apm-tl-rej { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--apm-border-suave); z-index: 2; }
/* estados: mismos colores que el resto del SCADA */
.apm-tl-EN_MARCHA { background: var(--apm-equipo); }
.apm-tl-DETENIDO, .apm-tl-SIN_DATO { background: #3A4A5E; }
.apm-tl-FALLA { background: var(--apm-fault); }
.apm-tl-SIN_COM { background: var(--apm-offline); }
.apm-tl-espera { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 8px 0; }
</style>
