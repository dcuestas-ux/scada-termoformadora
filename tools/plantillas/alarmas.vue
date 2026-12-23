<template>
  <!-- Gestión de alarmas (ANSI/ISA-18.2): lo que está activo, lo que el operador suprimió (con motivo y vencimiento)
       y si el sistema de alarmas del turno está dentro de lo que una persona puede atender. -->
  <div class="apm-al" v-if="d">
    <div class="apm-cab">
      <span>Gestión de alarmas <small>indicadores del turno en curso, frente a las referencias ISA-18.2 y EEMUA 191 por operador</small></span>
      <span v-if="s" class="apm-al-ventana">{{ duracion(s.ventanaS) }} de turno<template v-if="s.indicativo"> · menos de 30 min: las tasas solo orientan</template></span>
    </div>

    <div class="apm-al-kpis" v-if="s">
      <div v-for="k in indicadores" :key="k.nombre" class="apm-al-kpi" :class="'apm-al-' + k.estado">
        <span>{{ k.nombre }}</span>
        <b>{{ k.valor }}</b>
        <small>{{ k.referencia }}</small>
      </div>
    </div>

    <div class="apm-al-cuerpo">
      <div class="apm-al-col">
        <div class="apm-al-caja apm-al-activas">
          <div class="apm-al-titulo">Activas ahora ({{ activas.length }})</div>
          <div class="apm-al-scroll">
            <table v-if="activas.length">
              <thead><tr><th>Prioridad</th><th>Sistema</th><th>Alarma</th><th>Desde</th><th>Estado</th><th></th></tr></thead>
              <tbody>
                <tr v-for="a in activas" :key="a.clave">
                  <td><b class="apm-al-prio" :class="'apm-al-prio-' + a.prioridad">{{ a.prioridad }}</b></td>
                  <td>{{ a.sistema }}</td>
                  <td class="apm-al-msg" :title="a.mensaje">{{ a.mensaje }}</td>
                  <td>{{ hora(a.desde) }}</td>
                  <td>{{ a.reconocida ? 'Reconocida' : 'Sin reconocer' }}</td>
                  <td class="apm-al-acc">
                    <button v-if="!a.reconocida" type="button" class="apm-al-btn apm-al-btn-fuerte apm-al-reconocer" :title="'Reconocer solo esta alarma: ' + a.mensaje" @click="reconocer(a)">Reconocer</button>
                    <button v-if="a.ficha" type="button" class="apm-al-btn apm-al-quehacer" @click="verFicha(a)">Qué hacer</button>
                    <button v-if="a.prioridad !== 'ALTA'" type="button" class="apm-al-btn" @click="abrir(a)">Suprimir</button>
                    <span v-else class="apm-al-no" title="Las alarmas de prioridad ALTA se atienden: no se pueden suprimir">No se suprime</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="apm-al-vacio">Sin alarmas activas</div>
          </div>
        </div>

        <div class="apm-al-caja apm-al-supr">
          <div class="apm-al-titulo">Suprimidas ({{ d.suprimidas.length }}) <small>{{ d.supresionesTurno }} supresión(es) en el turno</small></div>
          <div class="apm-al-scroll">
            <table v-if="d.suprimidas.length">
              <thead><tr><th>Alarma</th><th>Motivo</th><th>Por</th><th>Vuelve en</th><th></th></tr></thead>
              <tbody>
                <tr v-for="x in d.suprimidas" :key="x.clave">
                  <td class="apm-al-msg" :title="x.mensaje"><b>{{ x.sistema }}</b> · {{ x.mensaje }}
                    <em :class="{ 'apm-al-sigue': x.activa }">{{ x.activa ? 'la causa sigue' : 'ahora en normal' }}</em></td>
                  <td class="apm-al-msg" :title="x.motivo + (x.detalle ? ': ' + x.detalle : '')">{{ x.motivo }}<template v-if="x.detalle">: {{ x.detalle }}</template></td>
                  <td>{{ x.por }}</td>
                  <td>{{ restante(x.restanteS) }}</td>
                  <td class="apm-al-acc"><button type="button" class="apm-al-btn" @click="restituir(x)">Restituir</button></td>
                </tr>
              </tbody>
            </table>
            <div v-else class="apm-al-vacio">No hay alarmas suprimidas</div>
          </div>
        </div>
      </div>

      <div class="apm-al-col">
        <div class="apm-al-caja apm-al-frec">
          <div class="apm-al-titulo">Las que más se activaron</div>
          <div class="apm-al-scroll">
            <table v-if="s && s.frecuentes.length">
              <tbody>
                <tr v-for="f in s.frecuentes" :key="f.clave">
                  <td class="apm-al-veces">{{ f.veces }}×</td>
                  <td class="apm-al-msg" :title="f.mensaje"><b>{{ f.sistema }}</b> · {{ f.mensaje }}
                    <em v-if="esRepetitiva(f.clave)" class="apm-al-sigue">repetitiva</em></td>
                  <td class="apm-al-acc">
                    <button v-if="f.ficha" type="button" class="apm-al-btn apm-al-quehacer" @click="verFicha(f)">Qué hacer</button>
                    <span v-if="estaSuprimida(f.clave)" class="apm-al-no">Suprimida</span>
                    <button v-else-if="f.prioridad !== 'ALTA'" type="button" class="apm-al-btn" @click="abrir(f)">Suprimir</button>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-else class="apm-al-vacio">Ninguna alarma en este turno</div>
          </div>
        </div>

        <div class="apm-al-caja apm-al-rep" v-if="s">
          <div class="apm-al-titulo">Reparto por prioridad <small>referencia: 5 % alta · 15 % media · 80 % baja</small></div>
          <div v-for="p in reparto" :key="p.nombre" class="apm-al-barra">
            <span>{{ p.nombre }}</span>
            <div><i :class="'apm-al-prio-' + p.nombre" :style="{ width: p.pct + '%' }"></i><u :style="{ left: p.ref + '%' }"></u></div>
            <b>{{ p.n }} · {{ p.pct }} %</b>
          </div>
          <div class="apm-al-nota">Se reconocieron {{ s.reconocidas }} de {{ s.anunciadas }}<template v-if="s.medianaReconocerS !== null"> (mitad antes de {{ duracion(s.medianaReconocerS) }})</template> · fugaces: {{ s.fugaces }} · activaciones ocultas por supresión: {{ s.ocultadas }}</div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="ficha" class="apm-fi-fondo" @click.self="ficha = null">
        <div class="apm-fi" role="dialog" aria-modal="true" aria-label="Ficha de la alarma">
          <div class="apm-fi-cab"><b class="apm-fi-prio" :class="'apm-fi-' + ficha.prioridad">{{ ficha.prioridad }}</b>
            <div><h3>{{ ficha.sistema }} · {{ ficha.mensaje }}</h3><small>Responder: <b>{{ ficha.ficha.cuando.toLowerCase() }}</b>. {{ ficha.ficha.porque }}</small></div></div>
          <h4>Qué hacer</h4>
          <ol><li v-for="(t, i) in ficha.ficha.accion" :key="'a' + i">{{ t }}</li></ol>
          <h4>Causa probable</h4>
          <ul><li v-for="(t, i) in ficha.ficha.causas" :key="'c' + i">{{ t }}</li></ul>
          <h4>Si no se atiende</h4>
          <p>{{ ficha.ficha.consecuencia }}</p>
          <div class="apm-fi-pie"><span>Ver la ficha no reconoce la alarma.</span><button type="button" @click="ficha = null">Cerrar</button></div>
        </div>
      </div>
      <div v-if="elegida" class="apm-al-fondo" @click.self="elegida = null">
        <div class="apm-al-modal" role="dialog" aria-modal="true">
          <h3>Suprimir una alarma</h3>
          <p><b>{{ elegida.sistema }}</b> · {{ elegida.mensaje }}</p>
          <label>Motivo
            <select v-model="motivo"><option value="" disabled>Elegir…</option><option v-for="(n, k) in d.opciones.motivos" :key="k" :value="k">{{ n }}</option></select></label>
          <label>Detalle <small>({{ motivo === 'OTRO' ? 'obligatorio' : 'opcional' }})</small>
            <input type="text" v-model="detalle" maxlength="140" /></label>
          <label>Durante
            <span class="apm-al-tiempos"><button v-for="m in d.opciones.minutos" :key="m" type="button" :class="{ 'apm-al-t-on': minutos === m }" @click="minutos = m">{{ m }} min</button></span></label>
          <label v-if="!conAcceso">Quién la suprime
            <input type="text" v-model="por" maxlength="60" placeholder="Nombre y apellido" /></label>
          <p v-else-if="yo && yo.rol === 'supervisor'">La suprime <b>{{ yo.nombre }}</b>.</p>
          <p v-else class="apm-al-falta">Para suprimir hay que iniciar sesión como supervisor (celda «Entrar» de la barra).</p>
          <p class="apm-al-nota">No suena ni sale en la franja durante ese tiempo; sigue a la vista en esta página. Al vencer, si la causa sigue, vuelve a sonar. Queda en la bitácora, en el informe y en el registro para el MES. Suprimir no arregla la causa.</p>
          <div class="apm-al-pie">
            <button type="button" class="apm-al-btn" @click="elegida = null">Cancelar</button>
            <button type="button" class="apm-al-btn apm-al-btn-fuerte" :disabled="!valido" @click="suprimir">Suprimir</button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script>
export default {
  data () { return { ultimo: null, elegida: null, motivo: '', detalle: '', minutos: 15, por: '', ficha: null } },
  watch: {
    msg: { immediate: true, handler (m) { if (m && m.payload && m.payload.activas) this.ultimo = m.payload } }
  },
  computed: {
    d () { return this.ultimo },
    s () { return this.d && this.d.stats },
    activas () {
      const rango = { ALTA: 0, MEDIA: 1, BAJA: 2 }
      return [...this.d.activas].sort((a, b) => (rango[a.prioridad] - rango[b.prioridad]) || (b.desde - a.desde))
    },
    indicadores () {
      const s = this.s, r = this.d.ref
      const nivel = (v, bien, limite) => v <= bien ? 'bien' : (v <= limite ? 'justo' : 'mal')
      return [
        { nombre: 'Anunciadas en el turno', valor: s.anunciadas, referencia: this.coma(s.porHora) + ' por hora', estado: 'neutro' },
        { nombre: 'Promedio en 10 min', valor: this.coma(s.por10min), referencia: 'aceptable ≤ ' + r.por10min + ' · máximo ' + r.por10minMax, estado: nivel(s.por10min, r.por10min, r.por10minMax) },
        { nombre: 'Pico en 10 min', valor: s.pico10min, referencia: 'referencia ≤ ' + r.pico10min, estado: s.pico10min <= r.pico10min ? 'bien' : 'mal' },
        { nombre: 'Tiempo en avalancha', valor: this.coma(s.pctAvalancha) + ' %', referencia: 'más de 10 en 10 min · < ' + r.pctAvalancha + ' %', estado: s.pctAvalancha < r.pctAvalancha ? 'bien' : 'mal' },
        { nombre: 'Repetitivas', valor: s.repetitivas.length, referencia: '3 o más veces en 60 s · meta 0', estado: s.repetitivas.length ? 'mal' : 'bien' },
        { nombre: 'Obsoletas', valor: s.obsoletas.length, referencia: 'activas más de ' + Math.round(this.d.obsoletaS / 60) + ' min · < ' + r.obsoletas, estado: s.obsoletas.length === 0 ? 'bien' : (s.obsoletas.length < r.obsoletas ? 'justo' : 'mal') }
      ]
    },
    reparto () {
      const s = this.s, total = s.anunciadas || 0
      return ['ALTA', 'MEDIA', 'BAJA'].map(n => ({ nombre: n, n: s.porPrioridad[n] || 0, pct: total ? Math.round(100 * (s.porPrioridad[n] || 0) / total) : 0, ref: this.d.ref.prioridad[n] }))
    },
    conAcceso () { return !!(this.d && this.d.acceso && this.d.acceso.activo) },
    yo () { return (this.conAcceso && this.$socket && this.d.acceso.sesiones[this.$socket.id]) || null },
    valido () {
      const quien = this.conAcceso ? !!(this.yo && this.yo.rol === 'supervisor') : !!this.por.trim()
      return !!this.motivo && quien && (this.motivo !== 'OTRO' || this.detalle.trim().length >= 5)
    }
  },
  methods: {
    verFicha (a) { this.ficha = Object.assign({}, a) },
    abrir (a) { this.elegida = a; this.motivo = ''; this.detalle = ''; this.minutos = 15; this.por = this.d.responsable || this.por },
    suprimir () {
      this.send({ topic: 'solicitud', payload: { de: 'alarma', decision: 'suprimir', clave: this.elegida.clave, motivo: this.motivo, detalle: this.detalle, minutos: this.minutos, por: this.por } })
      this.elegida = null
    },
    restituir (x) { this.send({ topic: 'solicitud', payload: { de: 'alarma', decision: 'restituir', clave: x.clave } }) },
    reconocer (a) { this.send({ topic: 'solicitud', payload: { de: 'alarma', decision: 'reconocer', clave: a.clave } }) },
    estaSuprimida (clave) { return this.d.suprimidas.some(x => x.clave === clave) },
    esRepetitiva (clave) { return this.s.repetitivas.some(x => x.clave === clave) },
    coma (x) { return String(x).replace('.', ',') },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) },
    duracion (s) {
      s = Math.round(s)
      const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60)
      return h ? h + ' h ' + m + ' min' : (m ? m + ' min' : s + ' s')
    },
    restante (s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
  }
}
</script>

<style>
.apm-al { width: 100%; height: 496px; display: flex; flex-direction: column; gap: 6px; color: var(--apm-text); }
.apm-al-ventana { font-size: 11.5px; font-weight: 400; color: var(--apm-text-2); }
.apm-al-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; }
.apm-al-kpi { background: #fff; border: 1px solid var(--apm-border-suave); border-left: 4px solid var(--apm-border); padding: 5px 8px; display: flex; flex-direction: column; min-width: 0; }
.apm-al-kpi span { font-size: 12px; font-weight: 700; color: var(--apm-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-al-kpi b { font-size: 25px; line-height: 1.15; }
.apm-al-kpi small { font-size: 10.5px; color: var(--apm-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* desempeño del sistema de alarmas: no son alarmas, así que sin rojo */
.apm-al-bien { border-left-color: var(--apm-border); }
.apm-al-justo { border-left-color: var(--apm-warning); }
.apm-al-mal { border-left-color: var(--apm-warning); background: var(--apm-warning-bg); }
.apm-al-cuerpo { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.75fr) minmax(0, 1fr); gap: 6px; }
.apm-al-col { display: flex; flex-direction: column; gap: 6px; min-height: 0; min-width: 0; }
.apm-al-caja { background: #fff; border: 1px solid var(--apm-border-suave); padding: 5px 8px 6px; display: flex; flex-direction: column; min-height: 0; }
.apm-al-activas { flex: 1.45; } .apm-al-supr { flex: 1; } .apm-al-frec { flex: 1; }
.apm-al-titulo { font-size: 12.5px; font-weight: 700; color: var(--apm-navy); margin-bottom: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-al-titulo small { font-weight: 400; color: var(--apm-text-2); font-size: 11px; margin-left: 6px; }
.apm-al-scroll { flex: 1; min-height: 0; overflow-y: auto; }
.apm-al table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.apm-al th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.3px; color: var(--apm-text-2); background: var(--apm-cab-bg); padding: 2px 6px; position: sticky; top: 0; }
.apm-al td { padding: 3px 6px; border-bottom: 1px solid var(--apm-border-suave); white-space: nowrap; vertical-align: middle; }
.apm-al td.apm-al-msg { white-space: normal; width: 100%; line-height: 1.3; }
.apm-al-supr td.apm-al-msg { width: 50%; }
.apm-al-msg em { font-style: normal; font-size: 10.5px; color: var(--apm-text-2); margin-left: 4px; }
.apm-al-msg em.apm-al-sigue { color: var(--apm-warning); font-weight: 700; }
.apm-al-veces { font-weight: 700; text-align: right; }
.apm-al-acc { text-align: right; }
.apm-al-acc .apm-al-btn + .apm-al-btn, .apm-al-acc .apm-al-btn + .apm-al-no { margin-left: 6px; }
.apm-al-acc { white-space: nowrap; }
.apm-al-no { font-size: 11px; color: var(--apm-text-2); }
.apm-al-vacio { font-size: 12.5px; color: var(--apm-text-2); padding: 8px 2px; }
.apm-al-pie-caja { text-align: right; padding-top: 4px; }
.apm-al-prio { font-size: 10.5px; padding: 1px 5px; }
.apm-al-prio-ALTA { background: var(--apm-fault); color: #fff; }
.apm-al-prio-MEDIA { background: var(--apm-warning-solido); color: #231600; }
.apm-al-prio-BAJA { background: var(--apm-equipo-claro); color: var(--apm-text); }
.apm-al-btn { border: 1px solid var(--apm-border); background: #fff; color: var(--apm-text); border-radius: 2px; font: inherit; font-size: 12px; font-weight: 700; padding: 3px 10px; cursor: pointer; }
.apm-al-btn:hover { filter: brightness(0.96); }
.apm-al-btn-fuerte { background: var(--apm-navy); border-color: var(--apm-navy); color: #fff; }
.apm-al-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.apm-al-barra { display: grid; grid-template-columns: 48px 1fr 66px; align-items: center; gap: 6px; font-size: 12px; margin: 2px 0; }
.apm-al-barra > div { position: relative; height: 10px; background: var(--apm-cab-bg); }
.apm-al-barra i { position: absolute; left: 0; top: 0; bottom: 0; }
.apm-al-barra u { position: absolute; top: -2px; bottom: -2px; width: 2px; background: var(--apm-navy); }
.apm-al-barra b { text-align: right; font-size: 11.5px; }
.apm-al-nota { font-size: 11.5px; color: var(--apm-text-2); line-height: 1.4; margin-top: 3px; }
.apm-al-fondo { position: fixed; inset: 0; background: rgba(24, 35, 47, 0.45); display: flex; align-items: center; justify-content: center; z-index: 2000; }
.apm-al-modal { width: min(500px, 92vw); max-height: 94vh; overflow-y: auto; background: #fff; border-radius: 2px; border-top: 4px solid var(--apm-navy); padding: 14px 20px 16px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3); font-family: var(--apm-fuente); color: var(--apm-text); }
.apm-al-modal h3 { margin: 0 0 8px; font-size: 17px; }
.apm-al-modal p { font-size: 13px; line-height: 1.45; margin: 0 0 10px; }
.apm-al-modal label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 9px; }
.apm-al-modal label small { font-weight: 400; color: #647180; }
.apm-al-modal input, .apm-al-modal select { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #C8D1DA; border-radius: 2px; font: inherit; font-size: 13.5px; font-weight: 400; color: #18232F; background: #fff; }
.apm-al-tiempos { display: flex; gap: 6px; margin-top: 4px; }
.apm-al-tiempos button { flex: 1; border: 1px solid #C8D1DA; background: #fff; color: #18232F; font: inherit; font-size: 13px; padding: 6px 0; cursor: pointer; }
.apm-al-tiempos button.apm-al-t-on { background: var(--apm-navy); border-color: var(--apm-navy); color: #fff; font-weight: 700; }
.apm-al-modal p.apm-al-nota { color: #647180; font-size: 12px; }
.apm-al-modal p.apm-al-falta { color: var(--apm-warning); font-weight: 700; }
.apm-al-pie { display: flex; justify-content: flex-end; gap: 8px; }
.apm-al-modal .apm-al-btn { height: 34px; font-size: 13px; padding: 0 14px; }
</style>
