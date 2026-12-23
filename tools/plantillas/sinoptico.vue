<template>
  <div class="apm-sin" v-if="p">
    <!-- la línea como una sola: arranca en orden y para entera. Los START / STOP de cada equipo siguen en sus tarjetas -->
    <div class="apm-linea" v-if="p.linea">
      <div class="apm-linea-bot">
        <button type="button" class="apm-linea-start" :disabled="p.linea.arrancando" @click="linea('arrancar')"><span aria-hidden="true">▶</span> {{ p.linea.arrancando ? 'ARRANCANDO…' : 'ARRANCAR LÍNEA' }}</button>
        <button type="button" class="apm-linea-stop" @click="linea('parar')"><span aria-hidden="true">■</span> PARAR LÍNEA</button>
      </div>
      <small :class="{ 'apm-linea-sep': !p.linea.acoplada }">{{ p.linea.acoplada ? 'Línea acoplada: banda y robot paran juntos' : 'Equipos separados: cada uno se opera solo' }}</small>
      <!-- lo que bajó a los equipos y lo que ellos demuestran estar aplicando: enviado no es aplicado -->
      <small v-if="p.receta" class="apm-receta" title="La orden se envía a los equipos. «Aplicada» solo cuando el equipo lo muestra: la línea, en cada pieza inspeccionada; el robot, con el producto leído de su controlador.">
        <span>Enviado: <b>{{ p.receta.producto }}</b> · lote <b>{{ p.receta.lote }}</b> · mín <b>{{ g(p.receta.minimo) }} g</b></span>
        <span>Línea: <b :class="'apm-receta-' + p.receta.nx">{{ textoReceta(p.receta.nx) }}</b> · Robot: <b :class="'apm-receta-' + p.receta.abb">{{ textoReceta(p.receta.abb) }}</b></span>
      </small>
    </div>
    <!-- Proporción 1000 × 162 (≈ 6,2 : 1): a 1366 px de ancho mide ≈ 205 px de alto.
         De izquierda a derecha: oreo → banda de entrada (P1) → robot sobre la termoformadora E16 (P2)
         → transferencia → inspección E18 (peso y resultado, datos de P1) → encajado E19.
         El robot y la termoformadora van juntos para dar más espacio a las cajas de la derecha: cada texto cabe en su caja. -->
    <svg viewBox="0 0 1000 162" class="apm-sin-svg" role="img" aria-label="Sinóptico de la línea E16, desde la entrada hasta el encajado">
      <text x="10" y="12" class="apm-t apm-t-tit">Sinóptico de la línea</text>
      <text x="990" y="12" class="apm-t apm-t-r apm-t-sec">{{ p.ciclo ? 'Ciclo por pieza ' + coma(p.ciclo) + ' s' : 'Sin ciclo medido' }}</text>

      <!-- ── Oreo: origen de las bandejas (sin estado propio) ── -->
      <rect x="10" y="98" width="52" height="38" rx="3" class="apm-cuerpo" />
      <text x="36" y="114" class="apm-t apm-t-c apm-t-eq">Oreo</text>
      <text x="36" y="128" class="apm-t apm-t-c apm-t-sec">bandejas</text>

      <!-- ── Banda de entrada (NX · P1) ── -->
      <g :class="'apm-s-' + estado(p.nx)">
        <rect x="72" y="112" width="260" height="14" rx="7" class="apm-banda apm-contorno" />
        <!-- la superficie solo se mueve si el motor de la banda está en marcha (dato real) -->
        <line x1="84" y1="119" x2="320" y2="119" class="apm-banda-sup" :class="{ 'apm-anim': p.nx.banda }" />
        <circle cx="84" cy="119" r="7" class="apm-rodillo" />
        <circle cx="320" cy="119" r="7" class="apm-rodillo" />
        <rect x="329" y="95" width="4" height="24" class="apm-tope" />
        <rect v-if="p.nx.piezaEnToma" x="303" y="99" width="22" height="12" rx="3" class="apm-pieza" />
        <!-- pieza en tránsito: si P1 publica su posición (posicion_pieza, 0–100 %) se dibuja ahí.
             Si no (el P1 real no la publica), se dibuja mientras el motor de la banda está en marcha y
             la pieza aún no llega al sensor, recorriendo la banda en el tiempo que P1 tarda de verdad
             (medido entre el arranque del motor y la detección en la zona de toma) -->
        <rect v-if="enTransito" :key="'pieza-' + p.nx.entrada" x="0" y="99" width="22" height="12" rx="3"
              class="apm-pieza apm-transito" :style="{ transform: 'translateX(' + xPieza + 'px)' }" />
        <rect v-else-if="viajando" :key="'viaje-' + viaje" x="90" y="99" width="22" height="12" rx="3"
              class="apm-pieza apm-viaje" :style="{ '--rec': '213px', animationDuration: durViaje + 's' }" />
        <text x="202" y="144" class="apm-t apm-t-c apm-t-eq">Banda de entrada · NX</text>
        <text x="202" y="158" class="apm-t apm-t-c apm-t-sec">
          <tspan class="apm-t-estado">{{ textoEstado(p.nx) }}</tspan><tspan v-if="typeof p.nx.entrada === 'number'"> · entrada {{ p.nx.entrada }} piezas</tspan>
        </text>
      </g>

      <!-- ── Sensor de la zona de toma y señal NX → ABB (cian: comunicación, no estado) ── -->
      <!-- Solo se muestra como activa si P1 está comunicado: sin comunicación, el último valor
           retenido no es un dato actual y no debe parecerlo -->
      <circle v-if="tomaActiva" cx="294" cy="96" r="9" class="apm-halo" />
      <circle cx="294" cy="96" r="5" class="apm-sensor" :class="{ 'apm-detecta': tomaActiva }" />
      <text x="284" y="80" class="apm-t apm-t-r apm-t-sec">Sensor de toma</text>
      <path d="M 294 90 V 42 H 346" class="apm-senal" :class="{ 'apm-senal-on': tomaActiva }" />
      <text x="318" y="18" class="apm-t apm-t-c apm-t-sec" :class="{ 'apm-t-acento': tomaActiva }">señal NX → ABB</text>

      <!-- ── Robot delta IRB 360 (ABB · P2), sobre la termoformadora ── -->
      <g :class="'apm-s-' + estado(p.abb)">
        <rect x="346" y="22" width="230" height="40" rx="3" class="apm-cuerpo apm-contorno" />
        <text x="461" y="38" class="apm-t apm-t-c apm-t-eq">IRB 360 · ABB</text>
        <text x="461" y="53" class="apm-t apm-t-c apm-t-sec">
          <tspan class="apm-t-estado">{{ textoEstado(p.abb) }}</tspan><tspan v-if="!sinComAbb && (p.abb.piezaTomada || p.abb.programa != null)"> · {{ p.abb.piezaTomada ? 'llevando pieza' : (p.abb.programa ? 'esperando pieza' : 'programa detenido') }}</tspan>
        </text>
        <text v-if="!sinComNx &amp;&amp; p.nx.pasoRobot" x="461" y="83" class="apm-t apm-t-c apm-t-sec">NX · {{ sinCodigo(p.nx.pasoRobot) }}</text>
        <!-- efector: sobre la zona de toma esperando; sobre la termoformadora cuando lleva la pieza (dato real) -->
        <g :class="{ 'apm-mueve': p.abb.piezaTomada }">
          <line x1="391" y1="62" :x2="ex" :y2="ey" class="apm-brazo" />
          <line x1="461" y1="62" :x2="ex" :y2="ey" class="apm-brazo" />
          <line x1="531" y1="62" :x2="ex" :y2="ey" class="apm-brazo" />
          <circle :cx="ex" :cy="ey" r="5" class="apm-efector" />
          <rect v-if="p.abb.piezaTomada" :x="ex - 11" :y="ey + 6" width="22" height="12" rx="3" class="apm-pieza" />
        </g>
      </g>

      <!-- ── Termoformadora E16 (sin estado propio reportado) ── -->
      <rect x="381" y="98" width="160" height="50" rx="3" class="apm-cuerpo" />
      <rect v-for="i in p.cavidades" :key="i"
            :x="390 + ((i - 1) % 4) * 37" :y="103 + Math.floor((i - 1) / 4) * 16" width="33" height="13" rx="2"
            class="apm-cavidad" :class="{ 'apm-llena': i <= llenas, 'apm-activa': p.abb.cavidadLlena && i === llenas }" />
      <text x="461" y="144" class="apm-t apm-t-c apm-t-sec">{{ num(p.abb.cargadas) }} cargadas<tspan v-if="!sinComNx &amp;&amp; p.nx.pasoE16"> · {{ sinCodigo(p.nx.pasoE16) }}</tspan></text>
      <text x="461" y="158" class="apm-t apm-t-c apm-t-eq">Termoformadora E16</text>

      <!-- ── Banda de transferencia BT-02 (P1: BT02_Run) ── -->
      <g :class="'apm-s-' + estBt02">
        <rect x="547" y="112" width="120" height="14" rx="7" class="apm-banda apm-contorno" />
        <line x1="559" y1="119" x2="655" y2="119" class="apm-banda-sup" :class="{ 'apm-anim': estBt02 === 'EN_MARCHA' }" />
        <circle cx="559" cy="119" r="7" class="apm-rodillo" />
        <circle cx="655" cy="119" r="7" class="apm-rodillo" />
        <rect v-if="xTransferencia !== null" :x="xTransferencia" y="99" width="22" height="12" rx="3" class="apm-pieza">
          <title>{{ p.nx.etapaTransferencia === 'DESCARGA' ? 'Último evento: descarga de E16' : 'Último evento: transporte hacia E18' }}</title>
        </rect>
        <text x="607" y="158" class="apm-t apm-t-c apm-t-eq">Transferencia</text>
      </g>

      <!-- ── Inspección E18 (P1): peso y detector de metales, simulados por su gemelo ── -->
      <g :class="'apm-s-' + estE18">
        <title>{{ tituloE18 }}</title>
        <rect x="673" y="98" width="160" height="50" rx="3" class="apm-cuerpo apm-contorno" />
        <text x="753" y="114" class="apm-t apm-t-c apm-t-num apm-t-dato" :class="{ 'apm-t-mal': ins && ins.rechazada }">{{ ins ? g(ins.peso) + ' g' : '—' }}</text>
        <text x="753" y="128" class="apm-t apm-t-c apm-t-sec apm-t-dato" :class="ins ? (ins.rechazada ? 'apm-t-mal' : 'apm-t-ok') : ''">{{ ins ? ins.resultado : 'sin pieza' }}</text>
        <text x="753" y="142" class="apm-t apm-t-c apm-t-sec apm-t-dato">{{ sinCodigo(p.nx.pasoE18) }}</text>
        <text x="753" y="158" class="apm-t apm-t-c apm-t-eq">Inspección E18</text>
      </g>

      <!-- ── Encajado E19: las piezas conformes que salen de la inspección ── -->
      <g :class="sinComNx ? 'apm-s-SIN_COM' : ''">
        <polygon points="833,119 843,123 833,127" class="apm-punta" />
        <rect x="843" y="98" width="147" height="50" rx="3" class="apm-cuerpo" />
        <text x="916" y="120" class="apm-t apm-t-c apm-t-num apm-t-dato">{{ num(p.nx.conformes) }}</text>
        <text x="916" y="135" class="apm-t apm-t-c apm-t-sec apm-t-dato">piezas conformes</text>
        <text x="916" y="158" class="apm-t apm-t-c apm-t-eq">Encajado E19</text>
      </g>

      <!-- ── Peso en el tiempo (miniatura): la gráfica completa está en Calidad ── -->
      <g v-if="mini">
        <title>Promedio del peso de cada 5 piezas. La franja es lo habitual de esta línea; la línea roja, el mínimo. Detalle en Calidad.</title>
        <text x="673" y="31" class="apm-t apm-t-sec">Peso en el tiempo</text>
        <text x="990" y="31" class="apm-t apm-t-r apm-t-sec" :class="{ 'apm-t-ojo': mini.ojo }">{{ mini.texto }}</text>
        <rect x="673" y="36" width="317" height="48" class="apm-mini-fondo" />
        <rect v-if="mini.franja" x="673" :y="mini.franja.y" width="317" :height="mini.franja.h" class="apm-mini-franja" />
        <line x1="673" x2="990" :y1="mini.yMin" :y2="mini.yMin" class="apm-mini-min" />
        <path :d="mini.linea" class="apm-mini-linea" />
        <circle :cx="mini.ux" :cy="mini.uy" r="2.8" :class="mini.ojo ? 'apm-mini-ojo' : 'apm-mini-punto'" />
        <text x="990" y="93" class="apm-t apm-t-r apm-t-sec">mín {{ g(p.minimoG) }} g · ahora {{ g(mini.ultima) }} g</text>
      </g>

      <!-- ── Aviso de proceso ── -->
      <text v-if="p.esperaS" x="730" y="46" class="apm-t apm-t-c apm-t-alarma">Pieza esperando al robot: {{ p.esperaS }} s</text>
    </svg>
  </div>
  <div v-else class="apm-sin-vacio">Esperando datos de la línea…</div>
</template>

<script>
export default {
  data () { return { viaje: 0, durViaje: 3, t0: null } },
  computed: {
    p () { return this.msg && this.msg.payload && this.msg.payload.nx && this.msg.payload.abb ? this.msg.payload : null },
    tomaActiva () { return this.p.nx.piezaEnToma && this.estado(this.p.nx) !== 'SIN_COM' },
    enTransito () {
      const x = this.p.nx.posicion
      return !this.p.nx.piezaEnToma && typeof x === 'number' && x >= 0 && x < 100
    },
    // de 90 (inicio de la banda) a 303 (zona de toma)
    xPieza () { return 90 + Math.min(100, Math.max(0, this.p.nx.posicion)) / 100 * (303 - 90) },
    // motor de la banda en marcha y la pieza todavía no llegó al sensor
    bandaOn () { return !!(this.p && this.p.nx.banda && !this.p.nx.piezaEnToma && !this.sinComNx) },
    viajando () { return this.bandaOn && typeof this.p.nx.posicion !== 'number' },
    ex () { return this.p.abb.piezaTomada ? 461 : 314 },
    ey () { return this.p.abb.piezaTomada ? 88 : 90 },
    llenas () {
      const c = this.p && this.p.abb.cargadas
      return typeof c === 'number' ? c % this.p.cavidades : 0
    },
    // Aguas abajo (datos de P1): sin comunicación con P1 se atenúan, igual que la banda de entrada
    sinComNx () { return this.estado(this.p.nx) === 'SIN_COM' },
    sinComAbb () { return this.estado(this.p.abb) === 'SIN_COM' },
    estBt02 () { return this.sinComNx ? 'SIN_COM' : (this.p.nx.transferencia ? 'EN_MARCHA' : 'DETENIDO') },
    xTransferencia () {
      if (this.sinComNx) return null
      return ({ DESCARGA: 562, TRANSPORTE: 612 })[this.p.nx.etapaTransferencia] ?? null
    },
    rechazando () { return /^I[34]/.test(String(this.p.nx.pasoE18 || '')) },   // I3/I4: el cilindro rechaza la pieza
    estE18 () {
      if (this.sinComNx) return 'SIN_COM'
      if (this.rechazando) return 'RECHAZO'
      return this.p.nx.estado === 'EN_MARCHA' ? 'EN_MARCHA' : 'DETENIDO'
    },
    ins () { return this.p.insp || null },
    mini () {
      const t = this.p.tend
      if (!t || t.puntos.length < 2 || this.sinComNx) return null     // sin comunicación, lo viejo no se muestra como actual
      const valores = t.puntos.map(q => q.media).concat([this.p.minimoG], t.base ? [t.base.desde, t.base.hasta] : [])
      const lo = Math.min(...valores) - 2, hi = Math.max(...valores) + 2
      const Y = v => 82 - 44 * (v - lo) / (hi - lo)
      const n = t.puntos.length, X = i => 675 + 311 * i / (n - 1)
      const ultima = t.puntos[n - 1].media
      const textos = { ESTABLE: 'habitual', BAJO: 'bajó de lo habitual', ALTO: 'subió de lo habitual', DESPLAZADO_BAJO: 'desplazándose abajo', DESPLAZADO_ALTO: 'desplazándose arriba' }
      return {
        linea: t.puntos.map((q, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(q.media).toFixed(1)).join(' '),
        franja: t.base ? { y: Y(t.base.hasta), h: Y(t.base.desde) - Y(t.base.hasta) } : null,
        yMin: Y(this.p.minimoG), ux: X(n - 1), uy: Y(ultima), ultima: Math.round(ultima * 10) / 10,
        texto: textos[this.p.estadoPeso] || 'midiendo lo habitual',
        ojo: !!textos[this.p.estadoPeso] && this.p.estadoPeso !== 'ESTABLE'
      }
    },
    tituloE18 () {
      const i = this.ins
      return i ? 'Pieza ' + i.pieza + ' · ' + this.g(i.peso) + ' g · ' + i.resultado + (i.causa ? ' · ' + i.causa : '')
               : 'Sin inspecciones todavía'
    }
  },
  watch: {
    // cada vez que el motor arranca, una pieza nueva empieza su recorrido; al llegar al sensor se mide cuánto tardó
    bandaOn (v) {
      if (v) { this.viaje++; this.t0 = Date.now() }
    },
    'p.nx.piezaEnToma' (v) {
      if (v && this.t0) { this.durViaje = Math.min(8, Math.max(1, (Date.now() - this.t0) / 1000)); this.t0 = null }
    }
  },
  methods: {
    textoReceta (e) { return ({ APLICADO: 'aplicada ✔', PENDIENTE: 'por comprobar', SIN_DATO: 'sin confirmar', DISTINTO: 'NO la aplica' })[e] || '—' },
    linea (accion) { this.send({ topic: 'linea', payload: { accion } }) },
    // el PLC publica «I0 · Reposo»: se muestra solo el nombre del paso
    sinCodigo (v) { return v ? String(v).replace(/^[A-Za-z]+[0-9]+\s*·\s*/, '') : '—' },
    num (v) { return typeof v === 'number' ? v : '—' },
    g (x) { return x === null || x === undefined ? '—' : Number(x).toLocaleString('es-CO', { maximumFractionDigits: 1 }) },
    coma (x) { return Number(x).toFixed(1).replace('.', ',') },
    estado (s) {
      if (s.enlace === 'DESCONECTADO' || s.enlace === 'SIN_SENAL') return 'SIN_COM'
      return s.estado
    },
    textoEstado (s) {
      const e = this.estado(s)
      return ({ EN_MARCHA: 'EN MARCHA', DETENIDO: 'DETENIDO', FALLA: 'FALLA', SIN_DATO: 'SIN DATO', SIN_COM: 'SIN COMUNICACIÓN' })[e] || e
    }
  }
}
</script>

<style>
.apm-sin { width: 100%; position: relative; }
.apm-linea { position: absolute; left: 0.6%; top: 13%; z-index: 2; display: flex; flex-direction: column; gap: 3px; }
.apm-linea-bot { display: flex; gap: 6px; }
.apm-linea button { height: 28px; padding: 0 10px; border: 2px solid var(--apm-stop); border-radius: 2px; font: inherit; font-size: 12px; font-weight: 700; letter-spacing: 0.3px; cursor: pointer; white-space: nowrap; }
.apm-linea-start { background: var(--apm-start); color: var(--apm-stop); }
.apm-linea-stop { background: var(--apm-stop); color: #fff; }
.apm-linea button:disabled { opacity: 0.55; cursor: wait; }
.apm-linea small { font-size: 11px; color: var(--apm-text-2); }
.apm-linea small.apm-linea-sep { color: var(--apm-warning); font-weight: 700; }
.apm-linea small.apm-receta { display: flex; flex-direction: column; line-height: 1.3; }
.apm-receta b { color: var(--apm-text); font-weight: 700; }
.apm-receta b.apm-receta-PENDIENTE, .apm-receta b.apm-receta-SIN_DATO { color: var(--apm-text-2); font-weight: 400; }
.apm-receta b.apm-receta-DISTINTO { color: var(--apm-warning); }
.apm-sin-svg { width: 100%; height: auto; display: block; }
.apm-sin-vacio { font-size: 12px; font-style: italic; color: var(--apm-text-2); padding: 8px; }

/* texto */
.apm-t { fill: var(--apm-text); font-family: var(--apm-fuente); font-size: 11px; }
.apm-t-c { text-anchor: middle; } .apm-t-r { text-anchor: end; }
.apm-t-tit { font-size: 11px; font-weight: 700; letter-spacing: 0.4px; }
.apm-t-eq { font-size: 11px; font-weight: 600; }
.apm-t-sec, .apm-t .apm-t-sec { fill: var(--apm-text-2); font-size: 10px; font-weight: 400; }
.apm-t-num { font-size: 13px; font-weight: 700; }
.apm-t-ok { fill: var(--apm-running); font-weight: 600; }
.apm-t-mal { fill: var(--apm-text) !important; font-weight: 700; }
.apm-t-acento { fill: var(--apm-accent); font-weight: 600; }
.apm-t-alarma { fill: var(--apm-warning); font-size: 11px; font-weight: 700; }   /* es una alarma MEDIA */
.apm-t-estado { font-weight: 700; }
.apm-t-ojo { fill: var(--apm-warning) !important; font-weight: 700; }
.apm-mini-fondo { fill: var(--apm-surface); stroke: var(--apm-border-suave); }
.apm-mini-franja { fill: #DDEFF7; }
.apm-mini-min { stroke: var(--apm-running); stroke-width: 1.1; stroke-dasharray: 5 3; }
.apm-mini-linea { fill: none; stroke: var(--apm-deep); stroke-width: 1.5; }
.apm-mini-punto { fill: var(--apm-deep); }
.apm-mini-ojo { fill: var(--apm-warning); stroke: var(--apm-warning); }

/* cuerpos: siempre grises */
.apm-cuerpo { fill: var(--apm-equipo-claro); stroke: var(--apm-border); stroke-width: 1.5; }
.apm-banda { fill: var(--apm-equipo); }
.apm-banda-sup { stroke: var(--apm-banda-sup); stroke-width: 2.5; stroke-dasharray: 9 11; }
.apm-anim { animation: apm-cinta 0.8s linear infinite; }
@keyframes apm-cinta { to { stroke-dashoffset: -20; } }
.apm-rodillo { fill: var(--apm-rodillo); stroke: var(--apm-equipo-claro); stroke-width: 1.5; }
.apm-tope { fill: var(--apm-rodillo); }
.apm-punta { fill: var(--apm-rodillo); }
.apm-brazo { stroke: var(--apm-rodillo); stroke-width: 3; stroke-linecap: round; }
.apm-efector { fill: var(--apm-rodillo); }
.apm-mueve .apm-brazo { stroke: var(--apm-accent); }
.apm-mueve .apm-efector { fill: var(--apm-accent); }

/* producto */
.apm-pieza { fill: var(--apm-pieza); stroke: var(--apm-pieza-borde); stroke-width: 1.2; }
/* entre dos lecturas (1 s) la pieza se desliza: interpola entre datos reales, no inventa posiciones */
.apm-transito { transition: transform 1s linear; }
.apm-cavidad { fill: var(--apm-stopped-bg); stroke: var(--apm-border); stroke-width: 1; }
.apm-llena { fill: var(--apm-pieza); stroke: var(--apm-pieza-borde); }
.apm-activa { stroke: var(--apm-accent); stroke-width: 2.5; }

/* pieza que recorre una banda: una pasada (entrada) o en bucle corto (transferencia) */
.apm-viaje { animation: apm-viaje 3s linear forwards; }
@keyframes apm-viaje { from { transform: translateX(0); } to { transform: translateX(var(--rec)); } }

/* sensor y señal NX → ABB (cian: comunicación entre sistemas) */
.apm-sensor { fill: var(--apm-equipo); stroke: var(--apm-rodillo); stroke-width: 1.2; }
.apm-detecta { fill: var(--apm-accent); stroke: var(--apm-accent); }
.apm-halo { fill: var(--apm-accent); opacity: 0.22; }
.apm-senal { fill: none; stroke: var(--apm-border); stroke-width: 1.5; stroke-dasharray: 4 4; }
.apm-senal-on { stroke: var(--apm-accent); stroke-width: 2.5; animation: apm-cinta 0.6s linear infinite; }

/* estado del equipo: en el CONTORNO y en el texto, nunca en el cuerpo entero */
.apm-s-EN_MARCHA .apm-contorno { stroke: var(--apm-running); stroke-width: 2.5; fill: var(--apm-running-bg); }   /* encendido: más claro */
.apm-s-EN_MARCHA .apm-t-estado { fill: var(--apm-running); }
.apm-s-DETENIDO .apm-contorno, .apm-s-SIN_DATO .apm-contorno { stroke: var(--apm-stopped); stroke-width: 1.5; }
.apm-s-DETENIDO .apm-t-estado, .apm-s-SIN_DATO .apm-t-estado { fill: var(--apm-stopped); }
.apm-s-FALLA .apm-contorno { stroke: var(--apm-fault); stroke-width: 2.5; fill: #E9D3D0; animation: apm-parpadeo-s 1s infinite; }
.apm-s-FALLA .apm-t-estado { fill: var(--apm-fault); }
/* inspección rechazando una pieza (cilindro fuera): no es una falla, es el proceso trabajando → sin color de alarma */
.apm-s-RECHAZO .apm-contorno { stroke: #3A4A5E; stroke-width: 3.5; }
.apm-s-SIN_COM .apm-contorno { stroke: var(--apm-offline); stroke-width: 2; stroke-dasharray: 6 4; }
/* sin comunicación: lo que muestra el equipo son valores viejos, se atenúan (el contorno violeta no) */
.apm-s-SIN_COM .apm-banda-sup, .apm-s-SIN_COM .apm-rodillo, .apm-s-SIN_COM .apm-pieza,
.apm-s-SIN_COM .apm-brazo, .apm-s-SIN_COM .apm-efector, .apm-s-SIN_COM .apm-t-dato { opacity: 0.4; }
.apm-s-SIN_COM .apm-anim { animation: none; }
.apm-s-SIN_COM .apm-t-estado { fill: var(--apm-offline); }
@keyframes apm-parpadeo-s { 50% { stroke-opacity: 0.35; } }
</style>
