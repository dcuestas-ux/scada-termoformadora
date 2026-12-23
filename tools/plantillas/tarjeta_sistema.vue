<template>
  <!-- Las tres tarjetas de la fila inferior de «Operación» (NX, ABB y rendimiento) miden lo mismo y la letra se adapta
       al ancho de la tarjeta. Por defecto muestran un RESUMEN (4 datos clave); «Ver todas» cambia a la lista completa
       de variables dentro de la misma tarjeta, sin cambiar su tamaño. START/STOP y el permisivo van en la tarjeta. -->
  <div class="apm-tj-c">
    <div class="apm-tj" v-if="p">
      <div class="apm-cab">
        <span class="apm-tj-nombre">{{ titulo }}</span>
        <span class="apm-tj-enlace"><i class="apm-dot" :class="claseEnlace"></i>{{ textoEnlace }}</span>
      </div>
      <div class="apm-tj-fila">
        <span class="apm-tj-estado" :class="'apm-e-' + estadoVisual"><i class="apm-dot"></i>{{ textoEstado }}</span>
        <span class="apm-tj-cmd" :class="'apm-c-' + (p.comando ? p.comando.estado : 'NINGUNO')" :title="p.comando ? p.comando.detalle : ''">{{ textoComando }}</span>
      </div>

      <div class="apm-tj-cuerpo">
        <!-- resumen: 4 datos clave -->
        <template v-if="!todas">
          <div class="apm-tj-resumen">
            <div class="apm-tj-dato" v-for="d in resumen" :key="d.et" :class="{ 'apm-viejo': d.viejo }">
              <div class="apm-tj-et">{{ d.et }}</div>
              <div class="apm-tj-grande" :class="d.clase">{{ d.texto }}<small v-if="d.unidad"> {{ d.unidad }}</small></div>
            </div>
          </div>
        </template>
        <!-- lista completa de variables -->
        <div v-else class="apm-tj-vars">
          <div class="apm-tj-var" v-for="t in p.tags" :key="t.nombre" :class="{ 'apm-viejo': t.haceS > 10 || t.guardado }" :title="t.guardado ? 'último valor guardado en el broker: sin dato en vivo' : 'actualizado hace ' + t.haceS + ' s'">
            <span class="apm-tj-n">{{ t.nombre }}</span>
            <span v-if="typeof t.valor === 'boolean'" class="apm-chip" :class="t.valor ? 'apm-si' : 'apm-no'">{{ t.valor ? 'SÍ' : 'NO' }}</span>
            <span v-else class="apm-tj-v">{{ fmt(t.valor) }}</span>
          </div>
          <div v-if="!p.tags.length" class="apm-tj-vacio">Sin variables recibidas</div>
        </div>
        <button type="button" class="apm-tj-mas" @click="todas = !todas">{{ todas ? 'Volver al resumen' : 'Ver las ' + p.tags.length + ' variables' }}</button>
      </div>

      <div class="apm-tj-acciones">
        <button type="button" class="apm-tj-btn apm-tj-start" @click="orden('START')"><span class="apm-tj-ico" aria-hidden="true">▶</span>START {{ p.sis === 'nx' ? 'línea NX' : 'robot ABB' }}</button>
        <button type="button" class="apm-tj-btn apm-tj-stop" @click="orden('STOP')"><span class="apm-tj-ico" aria-hidden="true">■</span>STOP {{ p.sis === 'nx' ? 'línea NX' : 'robot ABB' }}</button>
      </div>

      <!-- pie: misma altura en NX y ABB, para que los botones START/STOP queden alineados entre tarjetas -->
      <div v-if="p.sis === 'nx'" class="apm-tj-pie">
        <div class="apm-tj-pasos" title="Paso activo del Grafcet: robot, termoformadora E16 e inspección E18">
          <span><i>Carga</i> {{ pasos[0].texto }}</span>
        </div>
        <div class="apm-tj-pasos">
          <span><i>E16</i> {{ pasos[1].texto }}</span><span><i>E18</i> {{ pasos[2].texto }}</span>
        </div>
      </div>
      <!-- solo ABB: permisivo operativo y aviso de que el STOP no sustituye la seguridad de la celda -->
      <div v-else class="apm-tj-pie">
        <label class="apm-tj-perm" @click.prevent="alternarPermisivo" title="Línea acoplada: si la línea NX o el robot se detienen o fallan, se manda STOP al otro, y no deja arrancar el robot si la línea NX no está en marcha. Nunca bloquea un STOP. No es una función de seguridad.">
          <span>LÍNEA ACOPLADA · banda y robot paran juntos</span>
          <span class="apm-tj-sw" :class="{ 'apm-tj-sw-on': p.permisivo }" role="switch" :aria-checked="!!p.permisivo" tabindex="0"
                @keydown.enter.prevent="alternarPermisivo" @keydown.space.prevent="alternarPermisivo"><i></i></span>
        </label>
        <div class="apm-tj-aviso" title="El STOP del panel detiene la operación por MQTT. No sustituye las funciones de seguridad de la celda robotizada (paro de emergencia, puertas, zonas). El permisivo solo puede bloquear un START del robot; un STOP nunca se bloquea.">
          <b>STOP operativo:</b> no sustituye la seguridad de la celda.
        </div>
      </div>
    </div>
    <div v-else class="apm-tj-vacio">Esperando datos…</div>
  </div>
</template>

<script>
export default {
  data () { return { todas: false } },
  computed: {
    p () { return this.msg && this.msg.payload && this.msg.payload.sis ? this.msg.payload : null },
    titulo () { return this.p.sis === 'nx' ? 'Línea NX' : 'Robot ABB' },
    sinCom () { return this.p.enlace === 'DESCONECTADO' || this.p.enlace === 'SIN_SENAL' },
    estadoVisual () { return this.sinCom ? 'SIN_COM' : this.p.estado },
    textoEstado () {
      if (this.sinCom) return 'SIN COMUNICACIÓN'
      return ({ EN_MARCHA: 'EN MARCHA', DETENIDO: 'DETENIDO', FALLA: 'FALLA', SIN_DATO: 'SIN DATO' })[this.p.estado] || this.p.estado
    },
    claseEnlace () { return this.p.enlace === 'EN_LINEA' || this.p.enlace === 'ACTIVO' ? 'apm-d-ok' : 'apm-d-off' },   // con datos llegando es normal
    textoEnlace () { if (this.sinCom && this.p.guardado) return 'Sin señal · dato guardado'; return ({ EN_LINEA: 'En línea', ACTIVO: 'Activo', DESCONECTADO: 'Desconectado', SIN_SENAL: 'Sin señal' })[this.p.enlace] || this.p.enlace },
    textoComando () {
      const c = this.p.comando
      if (!c) return 'Sin comandos enviados'
      const e = ({ ENVIADO: 'ENVIADO', CONFIRMADO: 'CONFIRMADO', SIN_RESPUESTA: 'SIN CONFIRMACIÓN', SIN_CAMBIO: 'SIN CAMBIO',
                   BLOQUEADO: 'BLOQUEADO', RECHAZADO: 'RECHAZADO' })[c.estado] || c.estado
      const extra = c.estado === 'CONFIRMADO' && typeof c.latenciaMs === 'number' ? c.latenciaMs + ' ms' : 'hace ' + c.haceS + ' s'
      return c.cmd + ' · ' + e + ' · ' + extra
    },
    // los 4 datos clave de cada sistema; si una variable no llega se muestra «—», no se oculta
    resumen () {
      const nx = [
        { et: 'Banda', nombre: 'banda', bool: true },
        { et: 'Piezas tomadas', nombre: 'piezas_tomadas' },
        { et: 'Conformes', nombre: 'conformes' },
        { et: 'Rechazadas', nombre: 'rechazadas', mal: true }
      ]
      const abb = [
        { et: 'Programa', nombre: 'programa', bool: true, si: 'EN CICLO', no: 'DETENIDO' },
        { et: 'Piezas cargadas', nombre: 'piezas_cargadas' },
        { et: 'Tomas fallidas', nombre: 'tomas_fallidas', mal: true },
        { et: 'Respuesta del robot', nombre: 'respuesta_s', unidad: 's', alt: 'ciclo_robot' }
      ]
      return (this.p.sis === 'nx' ? nx : abb).map(d => {
        let t = this.tag(d.nombre)
        if (!t && d.alt) t = this.tag(d.alt)
        const v = t ? t.valor : null
        let texto = v === null || v === undefined ? '—' : (typeof v === 'boolean' ? (v ? (d.si || 'SÍ') : (d.no || 'NO')) : this.fmt(v))
        const clase = d.bool && typeof v === 'boolean' ? (v ? 'apm-g-ok' : 'apm-g-off') : (d.mal && v > 0 ? 'apm-g-mal' : '')
        return { et: d.et, texto, unidad: d.unidad && v !== null && v !== undefined ? d.unidad : '', clase, viejo: t && (t.haceS > 10 || t.guardado) }
      })
    },
    pasos () {
      // el PLC publica «R1 · Espera pieza»: al operador le sirve el nombre del paso, no el código
      const corto = (n) => { const t = this.tag(n); return t ? String(t.valor).replace(/^[A-Za-z]+[0-9]+\s*·\s*/, '') : '—' }
      const largo = corto
      return [{ et: 'Robot', texto: largo('paso_robot') }, { et: 'E16', texto: corto('paso_E16') }, { et: 'E18', texto: corto('paso_E18') }]
    }
  },
  methods: {
    tag (n) { return this.p.tags.find(t => t.nombre === n) || null },
    txt (n) { const t = this.tag(n); return t ? (typeof t.valor === 'boolean' ? (t.valor ? 'SÍ' : 'NO') : this.fmt(t.valor)) : '—' },
    fmt (v) { return typeof v === 'number' ? (Number.isInteger(v) ? v : v.toFixed(2)) : String(v) },
    orden (cmd) { this.send({ topic: 'cmd', payload: { sis: this.p.sis, cmd } }) },
    alternarPermisivo () { this.send({ topic: 'permisivo', payload: !this.p.permisivo }) }
  }
}
</script>

<style>
/* altura única de la fila inferior (NX · ABB · rendimiento): las tres tarjetas miden lo mismo */
.apm-tj-c, .apm-kpi-c { width: 100%; height: 260px; container-type: inline-size; }
.apm-tj, .apm-kpi { height: 100%; font-size: clamp(11px, 3.05cqw, 14.5px); }
.apm-tj { display: flex; flex-direction: column; gap: 0.35em; color: var(--apm-text); }
.apm-tj-enlace { display: inline-flex; align-items: center; font-size: 0.92em; color: var(--apm-text-2); }
.apm-tj-fila { display: flex; align-items: center; gap: 0.6em; }
.apm-tj-estado { display: inline-flex; align-items: center; flex: none; padding: 0.2em 0.8em;
                 font-size: 1em; font-weight: 700; letter-spacing: 0.3px; border: 1px solid currentColor; }
.apm-tj-estado.apm-e-EN_MARCHA { background: var(--apm-running-bg); border: 2px solid var(--apm-running); color: var(--apm-running); }
.apm-tj-estado.apm-e-EN_MARCHA .apm-dot { background: var(--apm-running); }
.apm-tj-estado.apm-e-FALLA { background: var(--apm-fault); border-color: var(--apm-fault); color: #fff; }
.apm-tj-estado.apm-e-FALLA .apm-dot { background: #fff; }
.apm-e-EN_MARCHA { color: var(--apm-running); background: var(--apm-running-bg); }
.apm-e-EN_MARCHA .apm-dot { background: var(--apm-running); }
.apm-e-DETENIDO, .apm-e-SIN_DATO { color: var(--apm-stopped); background: var(--apm-stopped-bg); }
.apm-e-FALLA { color: var(--apm-fault); background: var(--apm-fault-bg); }
.apm-e-FALLA .apm-dot { background: var(--apm-fault); animation: apm-parpadeo 1s infinite; }
.apm-e-SIN_COM { color: var(--apm-offline); background: var(--apm-offline-bg); border-style: dashed; }
.apm-e-SIN_COM .apm-dot { background: var(--apm-offline); }
.apm-tj-cmd { flex: 1; min-width: 0; padding: 0.22em 0.6em; font-size: 0.92em;
              white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border: 1px solid var(--apm-border-suave);
              background: var(--apm-surface); color: var(--apm-text-2); }
.apm-c-ENVIADO { border-color: var(--apm-warning); background: var(--apm-warning-bg); color: var(--apm-warning); }
.apm-c-CONFIRMADO { border-color: var(--apm-running); background: var(--apm-running-bg); color: var(--apm-running); }
.apm-c-SIN_RESPUESTA { border-color: var(--apm-fault); background: var(--apm-fault-bg); color: var(--apm-fault); }   /* es una alarma ALTA */
.apm-c-RECHAZADO { border-color: var(--apm-noresp); background: var(--apm-noresp-bg); color: var(--apm-noresp); }
.apm-c-BLOQUEADO { border-color: var(--apm-warning); background: var(--apm-warning-bg); color: var(--apm-warning); }

/* cuerpo: ocupa el espacio que dejan el encabezado y las acciones, sea resumen o lista */
.apm-tj-cuerpo { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; gap: 0.35em; position: relative; }
.apm-tj-resumen { display: grid; grid-template-columns: 1fr 1fr; gap: 0.4em 0.7em; }
.apm-tj-dato { background: var(--apm-surface); border: 1px solid var(--apm-border-suave); padding: 0.1em 0.6em; min-width: 0; }
.apm-tj-et { font-size: 0.78em; color: var(--apm-text-2); text-transform: uppercase; letter-spacing: 0.4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-tj-grande { font-size: 1.45em; font-weight: 700; line-height: 1.15; font-variant-numeric: tabular-nums; }
.apm-tj-grande small { font-size: 0.55em; font-weight: 400; color: var(--apm-text-2); }
.apm-g-ok { color: var(--apm-running); } .apm-g-off { color: var(--apm-stopped); } .apm-g-mal { color: var(--apm-text); }   /* un contador no es una alarma */
.apm-tj-pasos { display: flex; flex-wrap: wrap; gap: 0 0.9em; font-size: 0.85em; color: var(--apm-text); white-space: nowrap; overflow: hidden; }
.apm-tj-pie { height: 3.35em; display: flex; flex-direction: column; justify-content: space-between; }
.apm-tj-pasos i { font-style: normal; color: var(--apm-text-2); margin-right: 0.2em; }
.apm-tj-mas { align-self: flex-end; margin-top: auto; border: 0; background: none; padding: 0; font: inherit; font-size: 0.85em; font-weight: 600;
              color: var(--apm-accent); cursor: pointer; }
.apm-tj-mas:hover { text-decoration: underline; }
.apm-tj-vars { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: 1fr 1fr; column-gap: 1em; align-content: start; }
.apm-tj-var { display: flex; justify-content: space-between; align-items: center; height: 1.45em; border-bottom: 1px solid var(--apm-border-suave); }
.apm-tj-n { font-family: var(--apm-mono); font-size: 0.9em; color: var(--apm-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-tj-v { font-size: 1em; font-weight: 700; white-space: nowrap; }
.apm-viejo .apm-tj-v, .apm-viejo .apm-chip, .apm-viejo .apm-tj-grande { opacity: 0.45; }
.apm-chip { padding: 0 0.55em; border-radius: 3px; font-size: 0.85em; font-weight: 700; line-height: 1.5; }
.apm-si { color: var(--apm-running); background: var(--apm-running-bg); }
.apm-no { color: var(--apm-stopped); background: var(--apm-stopped-bg); }
.apm-tj-vacio { grid-column: 1 / -1; font-size: 0.92em; font-style: italic; color: var(--apm-text-2); padding: 6px 0; }

/* acciones */
.apm-tj-acciones { display: grid; grid-template-columns: 1fr 1fr; gap: 0.6em; }
.apm-tj-btn { border: 2px solid var(--apm-stop); border-radius: 2px; height: 2.5em; font: inherit; font-weight: 700; cursor: pointer; letter-spacing: 0.3px; }
.apm-tj-start { background: var(--apm-start); color: var(--apm-stop); } .apm-tj-stop { background: var(--apm-stop); color: #fff; }
.apm-tj-btn:hover { filter: brightness(1.08); } .apm-tj-btn:active { filter: brightness(0.92); }
.apm-tj-ico { font-size: 0.8em; margin-right: 0.3em; }
.apm-tj-perm { display: flex; justify-content: space-between; align-items: center; gap: 0.6em; font-size: 0.85em; color: var(--apm-text); cursor: pointer; margin: 0; }
.apm-tj-perm span:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-tj-sw { flex: none; width: 2.5em; height: 1.35em; border-radius: 1em; background: var(--apm-border); position: relative; transition: background 0.15s; }
.apm-tj-sw i { position: absolute; top: 0.15em; left: 0.15em; width: 1.05em; height: 1.05em; border-radius: 50%; background: #fff; transition: left 0.15s; }
.apm-tj-sw-on { background: var(--apm-accent); } .apm-tj-sw-on i { left: 1.3em; }
.apm-tj-aviso { font-size: 0.8em; line-height: 1.3; padding: 0.2em 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
                color: var(--apm-text-2); border-top: 1px solid var(--apm-border-suave); }
.apm-tj-aviso b { color: var(--apm-text); }
@keyframes apm-parpadeo { 50% { opacity: 0.35; } }
</style>
