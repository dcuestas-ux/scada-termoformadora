<template>
  <div class="apm-in" v-if="p">
    <div class="apm-cab">
      <span>Inspección E18 <small>rechaza por debajo de {{ num(p.minimo) }} g o con metal</small></span>
      <span class="apm-in-nota">
        <i class="apm-dot" :class="p.pendiente ? 'apm-d-aviso' : ''"></i>Rechazo de prueba pendiente: <b>{{ p.pendiente === null ? '—' : (p.pendiente ? 'sí' : 'no') }}</b>
      </span>
    </div>

    <div class="apm-in-fila">
      <!-- última pieza: el peso a la izquierda y el detalle a la derecha, centrados en la caja -->
      <div class="apm-in-caja">
        <div class="apm-in-et">Última pieza</div>
        <div v-if="p.ultima" class="apm-in-medio">
          <div class="apm-in-peso apm-in-gigante" :class="{ 'apm-in-mal': p.ultima.rechazada }">{{ num(p.ultima.peso) }}<small> g</small></div>
          <div class="apm-in-lado">
            <span class="apm-in-res apm-in-grande" :class="p.ultima.rechazada ? 'apm-in-r' : 'apm-in-c'">{{ p.ultima.resultado || '—' }}</span>
            <div class="apm-in-detalle">Pieza <b>{{ p.ultima.pieza }}</b> · {{ hora(p.ultima.ts) }}<template v-if="p.ultima.causa"> · {{ p.ultima.causa }}</template><template v-if="p.ultima.lote"> · lote {{ p.ultima.lote }}</template></div>
            <div class="apm-in-detalle" :class="{ 'apm-in-mal': p.ultima.peso < p.minimo }">{{ margen }}</div>
          </div>
        </div>
        <div v-else class="apm-in-vacio">Esperando la primera pieza…</div>
      </div>

      <!-- calidad: el porcentaje y los conteos a la izquierda; las causas y la capacidad del peso a la derecha -->
      <div class="apm-in-caja">
        <div class="apm-in-et">Calidad · conformes ÷ inspeccionadas</div>
        <div class="apm-in-medio">
          <div class="apm-in-lado">
            <div class="apm-in-peso">{{ pct(p.calidad) }}</div>
            <div class="apm-in-sub"><b>{{ v(p.conformes) }}</b> conformes · <b :class="{ 'apm-in-mal': p.rechazadas > 0 }">{{ v(p.rechazadas) }}</b> rechazadas</div>
            <div class="apm-in-causas">
              <template v-if="causas.length"><span v-for="c in causas" :key="c[0]" class="apm-in-causa"><b>{{ c[0] }}</b> {{ c[1] }}</span></template>
              <span v-else class="apm-in-sub">Sin rechazos en este turno</span>
            </div>
          </div>
          <div v-if="p.peso" class="apm-in-cpk">
            <span class="apm-in-juicio" :class="'apm-in-j-' + juicio.clase">Cpk {{ p.peso.cpk === null ? '—' : coma(p.peso.cpk) }} · {{ juicio.texto }}</span>
            <span>bajo {{ num(p.minimo) }} g: <b>{{ p.peso.bajo }}</b> de {{ p.peso.n }}<template v-if="p.peso.pctEsperado !== null"> (esperado {{ coma(p.peso.pctEsperado) }} %)</template></span>
            <span v-if="p.peso.objetivo !== null">peso medio para Cpk 1,33: <b>{{ num(p.peso.objetivo) }} g</b></span>
            <span v-if="p.peso.n < 30" class="apm-in-aviso">menos de 30 piezas: indicativo</span>
          </div>
        </div>
      </div>

      <!-- distribución del peso y capacidad frente al mínimo (en vivo, con las piezas del turno) -->
      <div class="apm-in-caja apm-in-ancha">
        <div class="apm-in-et">Distribución del peso del turno (g)<template v-if="p.peso"> · {{ p.peso.n }} piezas</template></div>
        <svg v-if="hist" viewBox="0 0 400 104" class="apm-in-svg" role="img" aria-label="Histograma del peso de las piezas inspeccionadas con el límite mínimo">
          <line :x1="hist.x0" :x2="hist.x1" :y1="hist.y1" :y2="hist.y1" class="apm-in-eje" />
          <rect v-for="b in hist.barras" :key="b.g" :x="b.x" :y="b.y" :width="b.w" :height="b.h" :class="b.bajo ? 'apm-in-bm' : 'apm-in-bo'">
            <title>{{ b.g }}–{{ b.g + 2 }} g · {{ b.n }} piezas</title>
          </rect>
          <path v-if="hist.curva" :d="hist.curva" class="apm-in-curva" />
          <line :x1="hist.xl" :x2="hist.xl" y1="4" :y2="hist.y1" class="apm-in-umbral" />
          <text :x="hist.xl - 3" y="11" class="apm-in-t apm-in-r2 apm-in-limite">mín {{ num(p.minimo) }}</text>
          <line :x1="hist.xm" :x2="hist.xm" y1="4" :y2="hist.y1" class="apm-in-media" />
          <text :x="hist.xm + 3" y="11" class="apm-in-t">prom {{ num(p.peso.medio) }}</text>
          <g v-for="t in hist.marcas" :key="'t' + t.g">
            <line :x1="t.x" :x2="t.x" :y1="hist.y1" :y2="hist.y1 + 3" class="apm-in-eje" />
            <text :x="t.x" :y="hist.y1 + 13" class="apm-in-t apm-in-c2">{{ t.g }}</text>
          </g>
        </svg>
        <div v-else class="apm-in-vacio">Sin pesos todavía…</div>
      </div>
    </div>

    <div class="apm-in-abajo">
    <!-- peso en el tiempo: el histograma dice cómo se reparte; esto, hacia dónde va -->
    <div class="apm-in-caja apm-in-tend">
      <div class="apm-in-tend-cab">
        <span class="apm-in-et">Peso en el tiempo · promedio de cada {{ t.grupo }} piezas</span>
        <span class="apm-in-juicio" :class="'apm-in-j-' + estadoPeso.clase">{{ estadoPeso.texto }}</span>
      </div>
      <svg v-if="graf" viewBox="0 0 760 144" class="apm-in-svg" role="img" :aria-label="'Peso promedio en el tiempo: ' + estadoPeso.texto">
        <rect v-if="graf.franja" :x="graf.x0" :width="graf.x1 - graf.x0" :y="graf.franja.y" :height="graf.franja.h" class="apm-in-franja"><title>Franja habitual: {{ num(t.base.desde) }} a {{ num(t.base.hasta) }} g</title></rect>
        <g v-for="m in graf.marcasY" :key="'y' + m.g">
          <line :x1="graf.x0" :x2="graf.x1" :y1="m.y" :y2="m.y" class="apm-in-rej" />
          <text :x="graf.x0 - 5" :y="m.y + 3" class="apm-in-t apm-in-r2">{{ m.g }}</text>
        </g>
        <line v-if="graf.centro !== null" :x1="graf.x0" :x2="graf.x1" :y1="graf.centro" :y2="graf.centro" class="apm-in-centro" />
        <line v-if="graf.objetivo !== null" :x1="graf.x0" :x2="graf.x1" :y1="graf.objetivo" :y2="graf.objetivo" class="apm-in-objetivo" />
        <text v-if="graf.objetivo !== null" :x="graf.x1 + 4" :y="graf.objetivo + 3" class="apm-in-t">objetivo {{ num(t.objetivo) }}</text>
        <line :x1="graf.x0" :x2="graf.x1" :y1="graf.minimo" :y2="graf.minimo" class="apm-in-umbral apm-in-umbral-t" />
        <text :x="graf.x1 + 4" :y="graf.minimo + 3" class="apm-in-t apm-in-limite">mín {{ num(t.minimo) }}</text>
        <text v-if="graf.franja" :x="graf.x1 + 4" :y="graf.franja.etiqueta" class="apm-in-t">habitual</text>
        <path :d="graf.linea" class="apm-in-linea-t" />
        <circle v-for="p2 in graf.puntos" :key="p2.ts" :cx="p2.x" :cy="p2.y" :r="p2.fuera ? 3.6 : 1.8" :class="p2.fuera ? 'apm-in-pt-fuera' : 'apm-in-pt'">
          <title>{{ hora(p2.ts) }} · promedio {{ num(p2.media) }} g<template v-if="p2.bajo"> · {{ p2.bajo }} bajo el mínimo</template></title>
        </circle>
        <rect v-for="b in graf.bajos" :key="'b' + b.ts" :x="b.x - 1.5" :y="graf.y1 - b.h" width="3" :height="b.h" class="apm-in-bm"><title>{{ hora(b.ts) }} · {{ b.n }} pieza(s) bajo el mínimo</title></rect>
        <line :x1="graf.x0" :x2="graf.x1" :y1="graf.y1" :y2="graf.y1" class="apm-in-eje" />
        <g v-for="m in graf.marcasX" :key="'x' + m.ts">
          <line :x1="m.x" :x2="m.x" :y1="graf.y1" :y2="graf.y1 + 3" class="apm-in-eje" />
          <text :x="m.x" :y="graf.y1 + 13" class="apm-in-t apm-in-c2">{{ m.texto }}</text>
        </g>
      </svg>
      <div v-else class="apm-in-vacio">La gráfica empieza con las primeras {{ t.grupo }} piezas pesadas…</div>
      <div class="apm-in-sub apm-in-tend-pie">{{ explicacion }} Las marcas oscuras de abajo son piezas bajo el mínimo.</div>
    </div>

    <!-- últimas inspecciones -->
    <table class="apm-in-tabla">
      <thead><tr><th>Hora</th><th>Pieza</th><th class="apm-in-der">Peso (g)</th><th>Resultado</th><th>Causa</th></tr></thead>
      <tbody>
        <tr v-for="r in filas" :key="r.ts + r.pieza">
          <td class="apm-in-mono">{{ hora(r.ts) }}</td>
          <td class="apm-in-mono">{{ r.pieza }}</td>
          <!-- Se pinta en rojo por el límite de RECHAZO (495 g), no por el «minimo» que manda P1 -->
          <td class="apm-in-der" :class="{ 'apm-in-mal': r.peso !== null && r.peso < p.minimo }">{{ num(r.peso) }}</td>
          <td><span class="apm-in-res apm-in-ch" :class="r.rechazada ? 'apm-in-r' : 'apm-in-c'">{{ r.resultado || '—' }}</span></td>
          <td>{{ r.causa || '—' }}</td>
        </tr>
        <tr v-if="!filas.length"><td colspan="5" class="apm-in-vacio">Sin inspecciones todavía.</td></tr>
      </tbody>
    </table>
    </div>
    <div class="apm-in-pie">El cambio de la consigna de peso es decisión del MES / ingeniería de proceso, no del SCADA.</div>
  </div>
  <div v-else class="apm-in-vacio">Esperando datos de la inspección…</div>
</template>

<script>
export default {
  computed: {
    p () { return this.msg && this.msg.payload && 'ultima' in this.msg.payload ? this.msg.payload : null },
    causas () { return Object.entries(this.p.causas || {}) },
    filas () { return (this.p.lista || []).slice(0, 5) },   // 5 filas: con más, la página desborda a 1366 × 620
    // cuánto queda sobre (o bajo) el límite de rechazo
    margen () {
      const u = this.p.ultima
      if (!u || typeof u.peso !== 'number') return '—'
      const d = u.peso - this.p.minimo
      return this.num(Math.abs(d)) + ' g ' + (d >= 0 ? 'sobre' : 'bajo') + ' el límite de ' + this.num(this.p.minimo) + ' g'
    },
    t () { return this.p.tendencia || { puntos: [], base: null, grupo: 5, estado: 'CALCULANDO', piezas: 0, necesarias: 100, minimo: this.p.minimo, objetivo: null } },
    // «señal para mirar», no alarma: ámbar solo cuando el promedio se aparta de lo habitual de esta línea
    estadoPeso () {
      const t = this.t
      const m = {
        ESTABLE: { texto: 'dentro de lo habitual', clase: 'n' },
        BAJO: { texto: 'bajó de la franja habitual', clase: 'av' },
        ALTO: { texto: 'subió de la franja habitual', clase: 'av' },
        DESPLAZADO_BAJO: { texto: 'se está desplazando hacia abajo', clase: 'av' },
        DESPLAZADO_ALTO: { texto: 'se está desplazando hacia arriba', clase: 'av' }
      }
      return m[t.estado] || { texto: 'midiendo lo habitual: ' + Math.min(t.piezas, t.necesarias) + ' de ' + t.necesarias + ' piezas', clase: 'n' }
    },
    explicacion () {
      const t = this.t
      if (!t.base) return 'La franja habitual se fija con las primeras ' + t.necesarias + ' piezas del turno (o del producto).'
      return 'Franja habitual ' + this.num(t.base.desde) + '–' + this.num(t.base.hasta) + ' g, medida con las primeras ' + t.base.piezas + ' piezas: no es una especificación.'
    },
    graf () {
      const t = this.t, pts = t.puntos
      if (!pts.length) return null
      const x0 = 34, x1 = 694, y0 = 8, y1 = 124
      const valores = pts.map(q => q.media).concat([t.minimo], t.base ? [t.base.desde, t.base.hasta] : [], t.objetivo !== null ? [t.objetivo] : [])
      const lo = Math.floor((Math.min(...valores) - 3) / 5) * 5, hi = Math.ceil((Math.max(...valores) + 3) / 5) * 5
      const Y = g => y1 - (y1 - y0) * (g - lo) / (hi - lo)
      // el eje es el tiempo real (al menos 10 min): un paro se ve como un hueco
      const fin = pts[pts.length - 1].ts, ini = Math.min(pts[0].ts, fin - 600000)
      const X = ts => x0 + (x1 - x0) * (ts - ini) / (fin - ini)
      let linea = ''
      pts.forEach((q, i) => { linea += (i && q.ts - pts[i - 1].ts < 180000 ? ' L' : ' M') + X(q.ts).toFixed(1) + ' ' + Y(q.media).toFixed(1) })
      const paso = (hi - lo) > 30 ? 10 : 5
      const marcasY = []
      for (let g = lo; g <= hi; g += paso) marcasY.push({ g, y: Y(g) })
      const minutos = (fin - ini) / 60000
      const cada = (minutos > 90 ? 30 : (minutos > 40 ? 10 : (minutos > 20 ? 5 : 2))) * 60000
      const marcasX = []
      for (let ts = Math.ceil(ini / cada) * cada; ts <= fin; ts += cada) marcasX.push({ ts, x: X(ts), texto: this.hora(ts).slice(0, 5) })
      return {
        x0, x1, y1, linea: linea.trim(), marcasY, marcasX,
        minimo: Y(t.minimo), objetivo: t.objetivo !== null ? Y(t.objetivo) : null,
        centro: t.base ? Y(t.base.centro) : null,
        franja: t.base ? { y: Y(t.base.hasta), h: Y(t.base.desde) - Y(t.base.hasta), etiqueta: Y(t.base.hasta) + 9 } : null,
        puntos: pts.map(q => ({ ts: q.ts, media: q.media, bajo: q.bajo, x: X(q.ts), y: Y(q.media), fuera: !!t.base && (q.media < t.base.desde || q.media > t.base.hasta) })),
        bajos: pts.filter(q => q.bajo).map(q => ({ ts: q.ts, n: q.bajo, x: X(q.ts), h: 3 + 2.5 * Math.min(q.bajo, t.grupo) }))
      }
    },
    juicio () {
      const c = this.p.peso && this.p.peso.cpk
      if (c === null || c === undefined) return { texto: 'sin dato', clase: 'n' }
      return c >= 1.33 ? { texto: 'capaz', clase: 'ok' } : (c >= 1 ? { texto: 'marginal', clase: 'av' } : { texto: 'no capaz', clase: 'mal' })
    },
    // histograma en barras de 2 g, con el límite mínimo, el promedio y la curva normal ajustada
    hist () {
      const w = this.p.peso
      if (!w || !w.bins.length) return null
      const bin = 2, X0 = 26, X1 = 394, Y0 = 16, Y1 = 90
      const gs = w.bins.map(b => b.desde)
      const desde = Math.min(Math.min(...gs), w.lsl - 8) - 2
      const hasta = Math.max(Math.max(...gs) + bin, w.medio + 3 * (w.desv || 5)) + 2
      const maxN = Math.max(...w.bins.map(b => b.n))
      const pdf = g => w.desv ? w.n * bin * Math.exp(-0.5 * Math.pow((g - w.medio) / w.desv, 2)) / (w.desv * Math.sqrt(2 * Math.PI)) : 0
      let cmax = 0
      if (w.desv) for (let g = desde; g <= hasta; g += 0.5) cmax = Math.max(cmax, pdf(g))
      const ymax = Math.max(maxN, cmax) * 1.1
      const X = g => X0 + (X1 - X0) * (g - desde) / (hasta - desde)
      const Y = n => Y1 - (Y1 - Y0) * n / ymax
      const barras = w.bins.map(b => ({ g: b.desde, n: b.n, x: X(b.desde) + 0.5, w: X(b.desde + bin) - X(b.desde) - 1,
                                        y: Y(b.n), h: Y1 - Y(b.n), bajo: b.desde + bin <= w.lsl }))
      let curva = ''
      if (w.desv) for (let g = desde; g <= hasta; g += 1) curva += (curva ? ' L' : 'M') + X(g).toFixed(1) + ' ' + Y(pdf(g)).toFixed(1)
      const marcas = []
      for (let g = Math.ceil(desde / 5) * 5; g <= hasta; g += 5) marcas.push({ g, x: X(g) })
      return { barras, curva, marcas, x0: X0, x1: X1, y1: Y1, xl: X(w.lsl), xm: X(w.medio) }
    }
  },
  methods: {
    num (x) { return x === null || x === undefined ? '—' : Number(x).toLocaleString('es-CO', { maximumFractionDigits: 1 }) },
    coma (x) { return Number(x).toFixed(x % 1 === 0 || Math.abs(x) >= 10 ? 1 : 2).replace('.', ',') },
    v (x) { return x === null || x === undefined ? '—' : x },
    pct (x) { return x === null || x === undefined ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %' },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) }
  }
}
</script>

<style>
.apm-in { width: 100%; display: flex; flex-direction: column; gap: 8px; color: var(--apm-text); }
.apm-in-nota { font-size: 12px; font-weight: 400; color: var(--apm-text-2); display: inline-flex; align-items: center; }
.apm-in-nota b { color: var(--apm-text); margin-left: 4px; }
.apm-in-fila { display: grid; grid-template-columns: 1fr 1.25fr 1.75fr; gap: 8px; }
.apm-in-medio { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 0; }
.apm-in-lado { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; min-width: 0; }
.apm-in-caja { display: flex; flex-direction: column; background: var(--apm-surface); border: 1px solid var(--apm-border-suave); border-radius: 1px; padding: 8px 10px; min-width: 0; }
.apm-in-et { font-size: 11px; color: var(--apm-text-2); text-transform: uppercase; letter-spacing: 0.4px; }
.apm-in-peso { font-size: 30px; font-weight: 700; line-height: 1.15; font-variant-numeric: tabular-nums; }
.apm-in-peso small { font-size: 14px; font-weight: 400; color: var(--apm-text-2); }
.apm-in-mal { color: var(--apm-text) !important; font-weight: 700; }
.apm-in-linea { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.apm-in-sub { font-size: 12px; color: var(--apm-text-2); }
.apm-in-res { display: inline-block; padding: 1px 9px; border-radius: 1px; font-size: 12px; font-weight: 700; border: 1px solid currentColor; }
.apm-in-ch { min-width: 84px; text-align: center; }
.apm-in-c { color: var(--apm-text-2); background: var(--apm-surface); }
.apm-in-r { color: #fff; background: #3A4A5E; border-color: #3A4A5E !important; }   /* se distingue por relleno y palabra, no por color de alarma */
.apm-in-causas { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 4px; }
.apm-in-causa { font-size: 12px; padding: 1px 8px; border-radius: 1px; background: var(--apm-stopped-bg); color: var(--apm-text); }
.apm-in-svg { width: 100%; height: auto; display: block; margin-top: 2px; }
.apm-in-t { fill: var(--apm-text-2); font-family: var(--apm-fuente); font-size: 9.5px; }
.apm-in-r2 { text-anchor: end; } .apm-in-c2 { text-anchor: middle; }
.apm-in-limite { fill: var(--apm-running); font-weight: 700; }
.apm-in-eje { stroke: var(--apm-border); stroke-width: 1; }
.apm-in-umbral { stroke: var(--apm-running); stroke-width: 1.6; }
.apm-in-media { stroke: var(--apm-text); stroke-width: 1.1; }
.apm-in-curva { fill: none; stroke: var(--apm-text); stroke-width: 1; stroke-dasharray: 3 2; }
.apm-in-bo { fill: var(--apm-equipo); }
.apm-in-bm { fill: #3A4A5E; }
.apm-in-cpk { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; font-size: 12px; color: var(--apm-text-2); margin-top: 2px; }
.apm-in-cpk b { color: var(--apm-text); }
.apm-in-juicio { font-weight: 700; padding: 1px 8px; border-radius: 1px; border: 1px solid currentColor; }
.apm-in-j-ok { color: var(--apm-text); background: var(--apm-surface); }
.apm-in-j-av { color: var(--apm-warning); background: var(--apm-warning-bg); }
.apm-in-j-mal { color: var(--apm-warning); background: var(--apm-warning-bg); }
.apm-in-j-n { color: var(--apm-text-2); }
.apm-in-aviso { font-style: italic; }
.apm-in-gigante { font-size: 2.55em; line-height: 1.05; white-space: nowrap; }
.apm-in-gigante small { font-size: 0.4em; }
.apm-in-grande { font-size: 1.25em; padding: 3px 16px; margin: 4px 0 8px; }
.apm-in-detalle { font-size: 13px; color: var(--apm-text-2); line-height: 1.5; }
.apm-in-detalle b { color: var(--apm-text); }
.apm-in-abajo { display: grid; grid-template-columns: minmax(0, 2.05fr) minmax(0, 1fr); gap: 8px; align-items: stretch; }
.apm-in-tend { justify-content: space-between; padding-bottom: 5px; }
.apm-in-tend-cab { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; }
.apm-in-tend-pie { font-size: 11px; line-height: 1.35; }
.apm-in-franja { fill: #DDEFF7; }
.apm-in-rej { stroke: var(--apm-border-suave); stroke-width: 0.6; }
.apm-in-centro { stroke: var(--apm-text-2); stroke-width: 0.8; stroke-dasharray: 2 3; }
.apm-in-objetivo { stroke: var(--apm-text-2); stroke-width: 1; stroke-dasharray: 10 3 2 3; }
.apm-in-umbral-t { stroke-dasharray: 5 3; stroke-width: 1.3; }
.apm-in-linea-t { fill: none; stroke: var(--apm-deep); stroke-width: 1.5; }
.apm-in-pt { fill: var(--apm-deep); }
.apm-in-pt-fuera { fill: var(--apm-warning); stroke: var(--apm-warning); stroke-width: 1.2; }
.apm-in-tabla { width: 100%; border-collapse: collapse; font-size: 12.5px; align-self: start; }
.apm-in-tabla th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--apm-text-2);
                   background: var(--apm-page-bg); padding: 4px 8px; }
.apm-in-tabla td { padding: 3px 8px; border-bottom: 1px solid var(--apm-border-suave); }
.apm-in-der { text-align: right !important; }
.apm-in-mono { font-family: var(--apm-mono); }
.apm-in-vacio { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 6px 0; }
.apm-in-pie { font-size: 11px; color: var(--apm-text-2); }
</style>
