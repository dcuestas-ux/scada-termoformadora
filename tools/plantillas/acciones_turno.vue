<template>
  <!-- Acciones del turno: reiniciar, datos del turno (responsable y trabajadores) y cerrar turno. Cerrar pide el responsable,
       los trabajadores y las observaciones del supervisor: salen en el informe. Cada ventana hace de confirmación. -->
  <div class="apm-at">
    <div class="apm-at-botones">
      <button type="button" class="apm-at-btn apm-at-gris" @click="abrir('reiniciar')">Reiniciar turno</button>
      <button type="button" class="apm-at-btn apm-at-borde" @click="abrir('datos')">Datos del turno</button>
      <button v-if="d && d.paroProg" type="button" class="apm-at-btn apm-at-pp-on" @click="terminarParo">Terminar paro programado</button>
      <button v-else type="button" class="apm-at-btn apm-at-borde" :disabled="d && d.enFalla" :title="d && d.enFalla ? 'Con un equipo en falla no se puede declarar un paro programado' : 'Lavado, cambio, mantenimiento o descanso: no cuenta en el OEE'" @click="abrir('paro')">Paro programado</button>
      <button type="button" class="apm-at-btn apm-at-acento" @click="abrir('cerrar')">Cerrar turno</button>
    </div>
    <div class="apm-at-quien" v-if="d">
      <template v-if="d.datos.responsable || d.datos.trabajadores">
        Responsable: <b>{{ d.datos.responsable || '—' }}</b><template v-if="d.datos.trabajadores"> · Trabajadores: {{ d.datos.trabajadores }}</template>
      </template>
      <template v-else>Responsable del turno sin registrar</template>
    </div>

    <Teleport to="body">
      <div v-if="modo" class="apm-at-fondo" @click.self="cerrar">
        <div class="apm-at-modal" role="dialog" aria-modal="true">
          <template v-if="modo === 'reiniciar'">
            <h3>Reiniciar el turno</h3>
            <p>Pone el OEE, las pérdidas y la línea de tiempo en cero y empieza un turno nuevo ahora mismo. <b>No</b> publica ningún registro para el MES.</p>
            <div class="apm-at-pie"><button type="button" class="apm-at-btn apm-at-borde" @click="cerrar">Cancelar</button>
              <button type="button" class="apm-at-btn apm-at-gris" @click="reiniciar">Reiniciar turno</button></div>
          </template>
          <template v-else-if="modo === 'paro'">
            <h3>Declarar un paro programado</h3>
            <label>Tipo
              <select v-model="paroTipo"><option v-for="(n, k) in tipos" :key="k" :value="k">{{ n }}</option></select></label>
            <label>Duración prevista (minutos)
              <input type="number" v-model.number="paroMin" min="1" max="480" step="1" /></label>
            <label>Motivo <small>({{ paroTipo === 'OTRO' ? 'obligatorio' : 'opcional' }})</small>
              <input type="text" v-model="paroMotivo" maxlength="140" /></label>
            <p class="apm-at-nota">Desde ahora, estar detenida no cuenta contra el OEE. Lo que pase de la duración prevista vuelve a contar como paro. El SCADA no detiene la línea: hágalo con STOP.</p>
            <div class="apm-at-pie"><button type="button" class="apm-at-btn apm-at-borde" @click="cerrar">Cancelar</button>
              <button type="button" class="apm-at-btn apm-at-acento" :disabled="!paroValido" @click="declararParo">Declarar paro</button></div>
          </template>
          <template v-else>
            <h3>{{ modo === 'cerrar' ? 'Cerrar el turno' : 'Datos del turno' }}</h3>
            <label>Responsable del turno
              <input type="text" v-model="responsable" maxlength="60" placeholder="Nombre y apellido" /></label>
            <label>Trabajadores <small>(separados por comas)</small>
              <input type="text" v-model="trabajadores" maxlength="240" placeholder="Ana Gómez, Luis Pérez" /></label>
            <template v-if="modo === 'cerrar'">
              <label>Observaciones del supervisor <small>({{ observaciones.length }}/800)</small>
                <textarea v-model="observaciones" maxlength="800" rows="4" placeholder="Novedades del turno, causas de los paros, acciones pendientes…"></textarea></label>
              <p class="apm-at-nota">Se publica el registro para el MES, se envía el informe (PDF) y el OEE empieza de cero. Las observaciones salen en el informe.</p>
            </template>
            <div class="apm-at-pie"><button type="button" class="apm-at-btn apm-at-borde" @click="cerrar">Cancelar</button>
              <button type="button" class="apm-at-btn apm-at-acento" @click="enviar">{{ modo === 'cerrar' ? 'Cerrar turno' : 'Guardar' }}</button></div>
          </template>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script>
export default {
  data () {
    return { ultimo: null, modo: null, responsable: '', trabajadores: '', observaciones: '', paroTipo: 'CIP', paroMin: 30, paroMotivo: '',
             tipos: { CIP: 'Lavado CIP', CAMBIO: 'Cambio de formato o producto', MANTENIMIENTO: 'Mantenimiento preventivo', DESCANSO: 'Descanso o alimentación', REUNION: 'Reunión de turno', OTRO: 'Otro paro planeado' } }
  },
  watch: {
    // se conserva el último dato del panel: los mensajes que envía esta misma tarjeta no deben borrarlo
    msg: {
      immediate: true,
      handler (m) { if (m && m.payload && m.payload.datos) this.ultimo = m.payload }
    }
  },
  computed: {
    d () { return this.ultimo },
    paroValido () { return this.paroMin >= 1 && this.paroMin <= 480 && (this.paroTipo !== 'OTRO' || this.paroMotivo.trim().length > 0) }
  },
  methods: {
    abrir (modo) {
      this.modo = modo
      if (this.d && this.d.datos) { this.responsable = this.d.datos.responsable || ''; this.trabajadores = this.d.datos.trabajadores || '' }
      this.observaciones = ''
      this.paroMotivo = ''
    },
    declararParo () {
      this.modo = null
      this.send({ topic: 'paro_prog', payload: { accion: 'iniciar', tipo: this.paroTipo, duracion_min: this.paroMin, motivo: this.paroMotivo } })
    },
    terminarParo () { this.send({ topic: 'paro_prog', payload: { accion: 'terminar' } }) },
    cerrar () { this.modo = null },
    reiniciar () { this.modo = null; this.send({ topic: 'reiniciar', payload: 'reiniciar' }) },
    enviar () {
      const payload = { responsable: this.responsable, trabajadores: this.trabajadores }
      if (this.modo === 'cerrar') { payload.observaciones = this.observaciones; this.send({ topic: 'cerrar', payload }) }
      else this.send({ topic: 'datos', payload })
      this.modo = null
    }
  }
}
</script>

<style>
.apm-at { width: 100%; display: flex; flex-direction: column; gap: 6px; }
.apm-at-botones { display: grid; grid-template-columns: 1fr 1fr 1.15fr 1fr; gap: 8px; }
.apm-at-pp-on { background: var(--apm-cyan); color: var(--apm-navy); }
.apm-at-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.apm-at-modal select { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid var(--apm-border); border-radius: 1px; font: inherit; font-size: 13.5px; font-weight: 400; color: var(--apm-text); background: #fff; }
.apm-at-btn { border: 1px solid transparent; border-radius: 2px; height: 34px; padding: 0 12px; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; letter-spacing: 0.2px; }
.apm-at-gris { background: var(--apm-stopped); color: #fff; }
.apm-at-acento { background: var(--apm-navy); color: #fff; }
.apm-at-borde { background: #fff; color: var(--apm-text); border-color: var(--apm-border); }
.apm-at-btn:hover { filter: brightness(1.08); } .apm-at-btn:active { filter: brightness(0.93); }
.apm-at-ico { margin-right: 4px; }
.apm-at-quien { font-size: 12px; color: var(--apm-text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-at-quien b { color: var(--apm-text); }
.apm-at-fondo { position: fixed; inset: 0; background: rgba(24, 35, 47, 0.45); display: flex; align-items: center; justify-content: center; z-index: 2000; }
.apm-at-modal { width: min(520px, 92vw); background: #fff; border-radius: 2px; border-top: 4px solid var(--apm-navy); padding: 16px 20px 18px; box-shadow: 0 10px 40px rgba(0, 0, 0, 0.3);
                font-family: var(--apm-fuente); color: var(--apm-text); }
.apm-at-modal h3 { margin: 0 0 10px; font-size: 17px; }
.apm-at-modal p { font-size: 13px; line-height: 1.45; margin: 0 0 12px; }
.apm-at-modal label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 10px; }
.apm-at-modal label small { font-weight: 400; color: #647180; }
.apm-at-modal input, .apm-at-modal textarea { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #C8D1DA; border-radius: 4px;
                                               font: inherit; font-size: 13.5px; font-weight: 400; color: #18232F; background: #fff; resize: vertical; }
.apm-at-modal input:focus, .apm-at-modal textarea:focus { outline: 2px solid var(--apm-blue); outline-offset: -1px; }
.apm-at-nota { color: #647180; }
.apm-at-pie { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
</style>
