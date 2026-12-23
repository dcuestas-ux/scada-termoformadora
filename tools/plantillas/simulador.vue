<template>
  <!-- Página «Simulador»: solo existe al practicar con el simulador. No forma parte de la entrega en funcionamiento. -->
  <div class="apm-sm" v-if="d">
    <div class="apm-cab">
      <span>Simulador de la planta <small>para practicar y explorar: aquí se provoca lo que en la planta pasa solo</small></span>
    </div>

    <div class="apm-sm-sw">
      <button type="button" :class="{ 'apm-sm-on': d.jornada }" :aria-pressed="d.jornada" @click="enviar('jornada')">
        <b>{{ d.jornada ? '■ Detener la jornada' : '▶ Empezar la jornada' }}</b>
        <small>{{ d.jornada ? 'Llegan órdenes y van pasando cosas' : 'Órdenes sin parar y sucesos cada cierto tiempo' }}</small>
      </button>
      <button type="button" :class="{ 'apm-sm-on': d.operador }" :aria-pressed="d.operador" @click="enviar('operador')">
        <b>Operador simulado: {{ d.operador ? 'SÍ' : 'NO' }}</b>
        <small>{{ d.operador ? 'Reconoce, decide, rearma y arranca solo' : 'El operador es usted' }}</small>
      </button>
      <div class="apm-sm-prox">
        <span>Próximo suceso</span>
        <b>{{ d.proximo ? d.proximo.nombre : '—' }}</b>
        <small>{{ d.proximo ? 'en ' + mmss(d.proximo.enS) : 'la jornada está detenida' }}</small>
      </div>
    </div>

    <div class="apm-sm-cuerpo">
      <div class="apm-sm-col">
        <div class="apm-sm-grupo" v-for="g in grupos" :key="g.titulo">
          <div class="apm-sm-titulo">{{ g.titulo }}</div>
          <div class="apm-sm-bot">
            <button v-for="s in g.sucesos" :key="s.clave" type="button" :class="{ 'apm-sm-correo': s.clave === 'cierre_mes' }" @click="enviar('suceso', s.clave)">{{ s.nombre }}</button>
          </div>
        </div>
      </div>
      <div class="apm-sm-col apm-sm-der">
        <div class="apm-sm-mira">
          <div class="apm-sm-titulo">Qué mirar</div>
          <p>{{ d.mira || 'Empiece la jornada o provoque un suceso: aquí se explica qué debe pasar en el SCADA.' }}</p>
        </div>
        <div class="apm-sm-hist">
          <div class="apm-sm-titulo">Lo último que pasó</div>
          <ul v-if="d.historia.length"><li v-for="(h, i) in d.historia" :key="h.ts + '-' + i"><span>{{ hora(h.ts) }}</span> {{ h.texto }}</li></ul>
          <p v-else>Nada todavía.</p>
        </div>
      </div>
    </div>
    <div class="apm-sm-pie">El operador simulado nunca cierra el turno. «El MES pide cerrar turno» y «Cerrar turno» envían el correo de verdad.</div>
  </div>
  <div v-else class="apm-sm-vacio">Esperando al simulador…</div>
</template>

<script>
export default {
  data () { return { ultimo: null } },
  watch: { msg: { immediate: true, handler (m) { if (m && m.payload && m.payload.sucesos) this.ultimo = m.payload } } },
  computed: {
    d () { return this.ultimo },
    grupos () {
      const de = (claves) => claves.map(c => this.d.sucesos.find(s => s.clave === c)).filter(Boolean)
      return [
        { titulo: 'El MES manda', sucesos: de(['orden', 'orden_otro', 'urgente', 'aviso', 'futura', 'minimo', 'mala']) },
        { titulo: 'El MES pide', sucesos: de(['paro_mes', 'pp_mes', 'cierre_mes']) },
        { titulo: 'En la planta pasa', sucesos: de(['atasco', 'falla_robot', 'rearmar', 'sin_senal', 'ignora']) },
        { titulo: 'Calidad', sucesos: de(['deriva', 'peso_normal', 'rechazo']) }
      ]
    }
  },
  methods: {
    enviar (accion, valor) { this.send({ topic: 'sim', payload: { accion, valor } }) },
    mmss (s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) }
  }
}
</script>

<style>
.apm-sm { width: 100%; height: 496px; display: flex; flex-direction: column; gap: 8px; color: var(--apm-text); }
.apm-sm-vacio { font-size: 13px; font-style: italic; color: var(--apm-text-2); padding: 10px; }
.apm-sm-sw { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.apm-sm-sw > button, .apm-sm-prox { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; padding: 8px 12px; border: 2px solid var(--apm-border); background: #fff; color: var(--apm-text); border-radius: 2px; font: inherit; min-width: 0; }
.apm-sm-sw > button { cursor: pointer; }
.apm-sm-sw > button b { font-size: 16px; }
.apm-sm-sw > button small, .apm-sm-prox small { font-size: 12px; color: var(--apm-text-2); }
.apm-sm-sw > button.apm-sm-on { background: var(--apm-navy); border-color: var(--apm-navy); color: #fff; }
.apm-sm-sw > button.apm-sm-on small { color: #C9DAEA; }
.apm-sm-prox { border-width: 1px; }
.apm-sm-prox span { font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--apm-text-2); }
.apm-sm-prox b { font-size: 15px; }
.apm-sm-cuerpo { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr); gap: 8px; }
.apm-sm-col { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.apm-sm-grupo, .apm-sm-mira, .apm-sm-hist { background: #fff; border: 1px solid var(--apm-border-suave); padding: 6px 10px 8px; }
.apm-sm-titulo { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: var(--apm-text-2); margin-bottom: 5px; }
.apm-sm-bot { display: flex; flex-wrap: wrap; gap: 6px; }
.apm-sm-bot button { border: 1px solid var(--apm-border); background: var(--apm-group-bg); color: var(--apm-text); border-radius: 2px; font: inherit; font-size: 12.5px; font-weight: 700; padding: 6px 10px; cursor: pointer; }
.apm-sm-bot button:hover { border-color: var(--apm-navy); }
.apm-sm-bot button.apm-sm-correo { border-style: dashed; }
.apm-sm-mira p { font-size: 14px; line-height: 1.45; margin: 0; }
.apm-sm-hist { flex: 1; min-height: 0; overflow: hidden; }
.apm-sm-hist ul { list-style: none; margin: 0; padding: 0; }
.apm-sm-hist li { font-size: 12.5px; line-height: 1.35; padding: 3px 0; border-bottom: 1px solid var(--apm-border-suave); }
.apm-sm-hist li span { font-family: var(--apm-mono); color: var(--apm-text-2); margin-right: 6px; }
.apm-sm-hist p { font-size: 12.5px; color: var(--apm-text-2); margin: 0; }
.apm-sm-pie { font-size: 11.5px; color: var(--apm-text-2); }
</style>
