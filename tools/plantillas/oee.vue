<template>
  <div class="apm-oee" v-if="p">
    <div class="apm-cab"><span>OEE de la línea</span><small>{{ p.porPrograma ? 'tiempo programado' : 'turno completo' }} | meta {{ pct(p.refRobot) }}, a mano {{ pct(p.refManual) }}</small></div>

    <template v-if="p.iniciado">
      <!-- arriba: el número grande a la izquierda y los tres factores a la derecha -->
      <div class="apm-oee-top">
        <div class="apm-oee-ppal">
          <div class="apm-oee-num">{{ pct(p.oee) }}</div>
          <div class="apm-oee-estado" :class="p.enMarcha ? 'apm-oee-marcha' : (p.paroProgAhora || (p.porPrograma && !p.programadoAhora) ? 'apm-oee-libre' : 'apm-oee-paro')">
            <i class="apm-dot"></i>{{ p.enMarcha ? 'Línea en marcha' : (p.paroProgAhora ? 'Paro programado' : (p.porPrograma && !p.programadoAhora ? 'Sin programa' : 'Línea parada')) }}
          </div>
        </div>
        <div class="apm-oee-factores">
          <div class="apm-oee-barra" v-for="f in factores" :key="f.nombre">
            <span class="apm-oee-et">{{ f.nombre }}</span>
            <span class="apm-oee-pista"><span class="apm-oee-valor" :style="{ width: ancho(f.valor) }"></span></span>
            <span class="apm-oee-pct">{{ pct(f.valor) }}</span>
          </div>
        </div>
      </div>

      <div class="apm-oee-datos">
        <span :class="{ 'apm-oee-limite': p.turnoS >= p.maxTurnoS, 'apm-oee-limite-cerca': p.turnoS < p.maxTurnoS && p.turnoS >= p.maxTurnoS * 0.93 }" :title="'Límite de un turno: ' + hms(p.maxTurnoS)">Turno <b>{{ hms(p.turnoS) }}</b> de {{ hms(p.maxTurnoS) }}</span>
        <span v-if="p.porPrograma" :title="'Utilización del turno: ' + pct(p.utilizacion) + ' · OEE sobre el turno completo: ' + pct(p.oeeTurno)">Programado <b>{{ hms(p.progS) }}</b> ({{ pct(p.utilizacion) }})</span>
        <span v-if="p.paroProgS">Paro programado <b>{{ hms(p.paroProgS) }}</b></span>
        <span>En marcha <b>{{ hms(p.marchaS) }}</b></span>
        <span>Paros <b>{{ hms(Math.max(0, p.progS - p.marchaS)) }}</b></span>
        <span><b>{{ p.buenas }}</b> buenas · <b>{{ p.malas }}</b> {{ p.origen === 'inspeccion' ? 'rechazadas' : 'fallidas' }}</span>
      </div>
      <!-- orden de producción que manda el MES: avance frente a la meta y proyección al final de la ventana -->
      <div v-if="p.orden" class="apm-oee-orden" :class="{ 'apm-oee-riesgo': p.orden.riesgo }"
           :title="p.orden.avisos.join(' · ') || 'Orden del MES'">
        <span class="apm-oee-pista apm-oee-pista-orden"><span class="apm-oee-valor" :style="{ width: ancho(p.orden.avance) }"></span></span>
        <span>Orden <b>{{ p.orden.id }}</b>: <span :title="p.orden.buenas + ' buenas · ' + p.orden.rechazadas + ' rechazadas'">{{ p.orden.producido }} / {{ p.orden.meta }} buenas</span> · lote {{ p.orden.lote }}/{{ p.orden.lotes }}<template v-if="p.orden.cumplida">, cumplida<template v-if="p.orden.excedente"> (+{{ p.orden.excedente }})</template></template><template v-else-if="p.orden.proyeccion !== null"> · proy. {{ p.orden.proyeccion }}<template v-if="p.orden.riesgo"> (no alcanza)</template></template><template v-if="p.orden.avisos.length">, con aviso</template><template v-if="p.cola && p.cola.length"> · <span :title="'En cola: ' + p.cola.map(c => c.id).join(', ')">{{ p.cola.length }} en cola</span></template></span>
      </div>
    </template>
    <div v-else class="apm-oee-espera">Iniciando el turno…</div>

    <div class="apm-oee-cierre">
      <template v-if="p.ultimoCierre">
        Último cierre <b>{{ horaCorta(p.ultimoCierre.ts) }}</b> ·
        <a href="/informe/turno" target="_blank" rel="noopener">informe</a>
        <template v-if="p.ultimoCierre.pdf"> · <a href="/informe/turno.pdf" download>PDF</a></template>
        · <a href="/informe/historial" target="_blank" rel="noopener">historial</a>
      </template>
      <template v-else>Sin cierres de turno todavía</template>
      | MES {{ p.mesAck ? 'recibió a las ' + horaCorta(p.mesAck) : 'sin acuse' }}
    </div>
  </div>
</template>

<script>
export default {
  computed: {
    Math () { return Math },
    p () { return this.msg && this.msg.payload && 'refRobot' in this.msg.payload ? this.msg.payload : null },
    factores () {
      return [
        { nombre: 'Disponibilidad', valor: this.p.D },
        { nombre: 'Rendimiento', valor: this.p.R },
        { nombre: 'Calidad', valor: this.p.C }
      ]
    }
  },
  methods: {
    pct (x) { return x === null || x === undefined ? '—' : (x * 100).toFixed(1).replace('.', ',') + ' %' },
    ancho (x) { return (x === null || x === undefined ? 0 : Math.max(0, Math.min(1, x)) * 100) + '%' },
    horaCorta (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) },
    hms (s) {
      s = Math.max(0, s)
      const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = s % 60
      return (h ? h + ':' : '') + String(m).padStart(h ? 2 : 1, '0') + ':' + String(z).padStart(2, '0')
    }
  }
}
</script>

<style>
.apm-oee { width: 100%; height: 227px; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; gap: 4px; color: var(--apm-text); }
.apm-oee-top { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 16px; }
.apm-oee-ppal { display: flex; flex-direction: column; gap: 2px; }
.apm-oee-num { font-size: 46px; font-weight: 700; line-height: 1; font-variant-numeric: tabular-nums; }
.apm-oee-estado { display: inline-flex; align-items: center; font-size: 12.5px; color: var(--apm-text-2); }
.apm-oee-marcha .apm-dot { background: var(--apm-running); }
.apm-oee-libre .apm-dot { background: var(--apm-stopped); }
.apm-oee-paro { color: var(--apm-warning); }
.apm-oee-paro .apm-dot { background: var(--apm-warning); }
.apm-oee-factores { display: flex; flex-direction: column; gap: 7px; }
.apm-oee-barra { display: grid; grid-template-columns: 92px 1fr 52px; align-items: center; gap: 8px; font-size: 12.5px; }
.apm-oee-et { color: var(--apm-text-2); }
.apm-oee-pista { height: 11px; border-radius: 2px; background: var(--apm-stopped-bg); border: 1px solid var(--apm-border); overflow: hidden; }
.apm-oee-valor { display: block; height: 100%; background: var(--apm-accent); transition: width 0.6s ease; }
.apm-oee-pct { text-align: right; font-weight: 700; }
.apm-oee-datos { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; color: var(--apm-text-2);
                 padding-top: 4px; border-top: 1px solid var(--apm-border-suave); }
.apm-oee-datos b { color: var(--apm-text); }
.apm-oee-limite, .apm-oee-limite b { color: var(--apm-fault) !important; font-weight: 700; }
.apm-oee-limite-cerca, .apm-oee-limite-cerca b { color: var(--apm-warning) !important; font-weight: 700; }
.apm-oee-orden { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--apm-text-2); }
.apm-oee-orden b { color: var(--apm-text); }
.apm-oee-pista-orden { flex: 0 0 56px; height: 8px; }
.apm-oee-riesgo { color: var(--apm-warning); }
.apm-oee-espera { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 10px 0; }
.apm-oee-cierre { font-size: 11px; color: var(--apm-text-2); padding-top: 4px; border-top: 1px solid var(--apm-border-suave); }
.apm-oee-cierre b { color: var(--apm-text); }
.apm-oee-cierre a { color: var(--apm-accent); font-weight: 600; }
</style>
