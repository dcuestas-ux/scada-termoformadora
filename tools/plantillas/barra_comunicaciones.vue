<template>
  <div class="apm-com" v-if="p">
    <div class="apm-hd">
      <div class="apm-hd-marca">
        <svg width="28" height="28" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="none" stroke="#00BCD4" stroke-width="2.4"/><path d="M20 7.5 C20 7.5 11.5 17.5 11.5 24 a8.5 8.5 0 0 0 17 0 C28.5 17.5 20 7.5 20 7.5 Z" fill="#fff"/><path d="M16 25 a4.2 4.2 0 0 0 3.6 4.1" fill="none" stroke="#00BCD4" stroke-width="2" stroke-linecap="round"/></svg>
        <div><b>Lácteos Fúquene</b><span>Línea E16</span></div>
      </div>
      <nav class="apm-hd-tabs">
        <button v-for="s in secciones" :key="s.ruta" type="button" :class="{ 'apm-hd-tab-on': pagina === s.nombre }" @click="ir(s.ruta)">{{ s.nombre }}</button>
      </nav>
      <div class="apm-hd-estados">
        <div><span>{{ p.internet ? 'MQTT · internet' : 'MQTT' }}</span><b><i :class="p.broker ? 'apm-d-ok' : 'apm-d-off'"></i>{{ p.broker ? 'Conectado' : 'Sin conexión' }}</b></div>
        <div><span>Línea NX</span><b><i :class="clase(p.nx)"></i>{{ texto(p.nx) }}</b></div>
        <div><span>Robot ABB</span><b><i :class="clase(p.abb)"></i>{{ texto(p.abb) }}</b></div>
      </div>
      <div v-if="p.auto.disponible" class="apm-hd-auto" :class="{ 'apm-hd-auto-on': p.auto.activo }" role="switch" :aria-checked="p.auto.activo" tabindex="0" title="Modo automático de órdenes: las órdenes limpias arrancan solas tras 30 s y los casos especiales esperan su decisión. Se apaga solo al reiniciar el SCADA. No sustituye la seguridad de la celda."
           @click="alternarAuto" @keydown.enter.prevent="alternarAuto" @keydown.space.prevent="alternarAuto">
        <span>Modo automático</span><b><span class="apm-sw" :class="{ 'apm-sw-on': p.auto.activo }"><i></i></span>{{ p.auto.activo ? 'Activo' : 'Apagado' }}</b>
      </div>
      <button v-if="p.acceso && p.acceso.activo" type="button" class="apm-hd-sesion" :class="{ 'apm-hd-sesion-on': yo }" :title="yo ? 'Sesión de ' + yo.nombre : 'Sin sesión: solo se puede ver y pulsar STOP'" @click="abrirSesion">
        <span>{{ yo ? yo.rol : 'Sin sesión' }}</span><b>{{ yo ? nombreCorto : 'Entrar' }}</b>
      </button>
      <button type="button" class="apm-hd-sonido" :class="{ 'apm-hd-sonido-ojo': sonido !== 'activo' && sinReconocer }" @click="tocarSonido" title="Aviso sonoro de alarmas. El navegador pide un clic en la página antes de dejar sonar.">
        <span>Sonido</span><b>{{ sonido === 'activo' ? 'Activo' : (sonido === 'apagado' ? 'Apagado' : 'Clic para activar') }}</b>
      </button>
      <button type="button" class="apm-hd-alarmas" :class="{ 'apm-hd-alarmas-hay': hay('ALTA'), 'apm-hd-alarmas-media': !hay('ALTA') && hay('MEDIA'), 'apm-hd-alarmas-on': pagina === 'Alarmas' }" title="Abrir la gestión de alarmas" @click="ir('/alarmas')">
        <span>{{ p.suprimidas ? 'Alarmas · ' + p.suprimidas + ' supr. ›' : 'Alarmas ›' }}</span><b>{{ p.alarmas.length }}<small v-if="sinReconocer"> ({{ sinReconocer }} sin reconocer)</small></b>
      </button>
      <div class="apm-hd-hora">{{ hora(p.hora) }}</div>
    </div>
    <Teleport to="body">
      <div v-if="aviso && !ventana" class="apm-aviso" :class="{ 'apm-aviso-bien': aviso.bien }" role="status">
        <span>{{ aviso.texto }}</span>
        <button v-if="!aviso.bien && !yo" type="button" @click="abrirSesion">Iniciar sesión</button>
      </div>
      <div v-if="ventana" class="apm-ses-fondo" @click.self="cerrarVentana" @keydown.esc="cerrarVentana">
        <div class="apm-ses" role="dialog" aria-modal="true">
          <template v-if="!yo">
            <h3>Iniciar sesión</h3>
            <label>Usuario<input ref="usuario" type="text" v-model="usuario" maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" @keydown.enter="entrar" /></label>
            <label>Contraseña<input type="password" v-model="clave" maxlength="128" autocomplete="off" @keydown.enter="entrar" /></label>
            <p v-if="errorSesion" class="apm-ses-error">{{ errorSesion }}</p>
            <p class="apm-ses-nota">Ver el panel y pulsar <b>STOP</b> no piden sesión. Se cierra sola tras un rato sin usarla y al recargar la página.</p>
            <div class="apm-ses-pie"><button type="button" @click="cerrarVentana">Cancelar</button>
              <button type="button" class="apm-ses-fuerte" :disabled="!usuario.trim() || !clave" @click="entrar">Entrar</button></div>
          </template>
          <template v-else>
            <h3>{{ yo.nombre }}</h3>
            <p>Sesión abierta como <b>{{ yo.rol }}</b>. Lo que haga queda en la bitácora con su nombre.</p>
            <div class="apm-ses-pie"><button type="button" @click="cerrarVentana">Seguir</button>
              <button type="button" class="apm-ses-fuerte" @click="salir">Cerrar sesión</button></div>
          </template>
        </div>
      </div>
    </Teleport>
    <!-- Franja de alarmas de ALTURA FIJA: si el panel se desplazara al aparecer una alarma,
         el operador podría pulsar un botón distinto del que apuntaba. -->
    <!-- Solicitud del MES (paro o cierre de turno): el MES pide, decide el operador. Tiene prioridad sobre la franja de alarmas. -->
    <div v-if="p.solicitud" key="franja-mes" class="apm-franja apm-franja-mes">
      <span class="apm-franja-txt"><b>El MES solicita {{ p.solicitud.accion === 'PARO' ? 'PARO de la línea' : 'CERRAR EL TURNO' }}</b>
        · {{ p.solicitud.motivo || 'sin motivo' }}
        <span class="apm-franja-desde">desde {{ hora(p.solicitud.desde) }}</span></span>
      <span class="apm-franja-acc">
        <button type="button" class="apm-mes-si" :disabled="!armado" @click="responder('aceptar')">{{ p.solicitud.accion === 'PARO' ? 'Aceptar y parar' : 'Cerrar turno ahora' }}</button>
        <button type="button" class="apm-mes-no" :disabled="!armado" @click="responder('rechazar')">Rechazar</button>
      </span>
    </div>
    <!-- Modo automático: cuenta regresiva (inicio o cierre de orden) o caso especial que decide el operador -->
    <div v-else-if="p.auto.pendiente && (p.auto.pendiente.tipo !== 'HORA' || !sinReconocer)" key="franja-auto" class="apm-franja" :class="p.auto.pendiente.tipo === 'DECISION' ? 'apm-franja-mes' : 'apm-franja-auto'">
      <span class="apm-franja-txt">
        <template v-if="p.auto.pendiente.tipo === 'INICIO'"><b>Arranque automático de la orden {{ p.auto.pendiente.id }}</b> en <b>{{ p.auto.pendiente.restanteS }} s</b> · línea NX y después robot ABB</template>
        <template v-else-if="p.auto.pendiente.tipo === 'CIERRE'"><b>Orden {{ p.auto.pendiente.id }} cumplida</b> · se despacha al MES y <template v-if="p.auto.pendiente.siguiente">la línea sigue con la orden <b>{{ p.auto.pendiente.siguiente }}</b></template><template v-else>se detiene la línea<template v-if="p.auto.pendiente.motivoParo === 'PRODUCTO'"> (cambio de producto)</template><template v-else-if="p.auto.pendiente.motivoParo === 'HORA'"> (la orden siguiente aún no tiene su hora)</template></template> en <b>{{ p.auto.pendiente.restanteS }} s</b></template>
        <template v-else-if="p.auto.pendiente.tipo === 'HORA'"><b>Orden {{ p.auto.pendiente.id }} programada para las {{ horaProgramada(p.auto.pendiente.hora) }}</b> · el modo automático no la arranca antes<template v-if="p.auto.pendiente.motivos.length"> · <b>cambio de producto</b></template><span v-if="p.alarmas.length" class="apm-franja-desde">{{ p.alarmas.length }} alarma(s) activa(s)</span></template>
        <template v-else><b>La orden {{ p.auto.pendiente.id }} no arranca sola:</b> · {{ p.auto.pendiente.motivos.join('; ') }}</template>
      </span>
      <span class="apm-franja-acc">
        <template v-if="p.auto.pendiente.tipo === 'INICIO'">
          <button type="button" class="apm-ord-si" :disabled="!armado" @click="responderAuto('ahora')">Iniciar ya</button>
          <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderAuto('cancelar')">Cancelar</button>
        </template>
        <template v-else-if="p.auto.pendiente.tipo === 'CIERRE'">
          <button type="button" class="apm-ord-si" :disabled="!armado" @click="responderAuto('ahora')">{{ p.auto.pendiente.siguiente ? 'Cerrar y seguir ya' : 'Cerrar y parar ya' }}</button>
          <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderAuto('seguir')">Seguir produciendo</button>
        </template>
        <template v-else-if="p.auto.pendiente.tipo === 'HORA'">
          <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderAuto('ahora')">Iniciar antes de la hora</button>
          <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderAuto('espera')">Dejar en manual</button>
        </template>
        <template v-else>
          <button type="button" class="apm-mes-si" :disabled="!armado" @click="responderAuto('ahora')">Iniciar de todos modos</button>
          <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderAuto('espera')">Dejar en espera</button>
        </template>
      </span>
    </div>
    <!-- Orden del MES cumplida: sin decisión del operador la línea sigue y lo que salga cuenta como excedente -->
    <div v-else-if="p.ordenCumplida" key="franja-orden" class="apm-franja apm-franja-orden">
      <span class="apm-franja-txt"><b>Orden {{ p.ordenCumplida.id }} cumplida</b> · {{ p.ordenCumplida.buenas }} de {{ p.ordenCumplida.meta }} piezas buenas<template v-if="p.ordenCumplida.rechazadas"> ({{ p.ordenCumplida.rechazadas }} rechazadas aparte)</template> en {{ duracion(p.ordenCumplida.duracionS) }}<template v-if="p.ordenCumplida.excedente"> · +{{ p.ordenCumplida.excedente }} de excedente</template><template v-if="p.ordenCumplida.otroProducto"> · <b>la siguiente es de otro producto: conviene parar la línea</b></template></span>
      <span class="apm-franja-acc">
        <button type="button" class="apm-ord-si" :disabled="!armado" @click="responderOrden('cerrar')">Cerrar orden</button>
        <button type="button" class="apm-ord-si" :disabled="!armado" @click="responderOrden('cerrar_parar')">Cerrar y parar línea</button>
        <button type="button" class="apm-mes-no" :disabled="!armado" @click="responderOrden('seguir')">Seguir</button>
      </span>
    </div>
    <!-- Paro programado en curso (informativo): una alarma sin reconocer tiene prioridad sobre esta franja -->
    <div v-else-if="p.paroProg && !sinReconocer" key="franja-pp" class="apm-franja apm-franja-pp">
      <span class="apm-franja-txt"><b>Paro programado: {{ p.paroProg.nombre }}</b> hasta las {{ hora(p.paroProg.hasta).slice(0, 5) }}<template v-if="p.paroProg.motivo">, {{ p.paroProg.motivo }}</template>
        <span class="apm-franja-desde">declarado por {{ p.paroProg.origen === 'MES' ? 'el MES' : 'el operador' }} a las {{ hora(p.paroProg.desde).slice(0, 5) }}; no cuenta en el OEE<template v-if="p.alarmas.length">; {{ p.alarmas.length }} alarma(s) activa(s)</template></span></span>
      <span class="apm-franja-acc"><button type="button" class="apm-mes-si" @click="terminarParo">Terminar paro programado</button></span>
    </div>
    <div v-else key="franja-alarmas" class="apm-franja" :class="clasesFranja">
      <template v-if="p.alarmas.length">
        <span class="apm-franja-txt"><b class="apm-prio" :class="'apm-prio-' + alarmas[0].prioridad">{{ alarmas[0].prioridad }}</b> <b>{{ alarmas[0].sistema }}</b> · {{ alarmas[0].mensaje }}
          <span class="apm-franja-desde">desde {{ hora(alarmas[0].desde) }}<template v-if="alarmas[0].reconocida"> · reconocida {{ hora(alarmas[0].reconocidaTs) }}</template></span></span>
        <span v-if="alarmas.length > 1" class="apm-franja-mas" :class="{ 'apm-franja-mas-ok': !sinReconocer }">+{{ alarmas.length - 1 }} más</span>
        <button v-if="alarmas[0].ficha" type="button" class="apm-reconocer apm-quehacer" title="Causa probable, consecuencia y pasos para esta alarma" @click="verFicha(alarmas[0])">Qué hacer</button>
        <button v-if="sonando" type="button" class="apm-reconocer apm-silenciar" title="Calla el sonido de estas alarmas sin reconocerlas; una alarma nueva vuelve a sonar" @click="silenciar">Silenciar</button>
        <button v-if="!alarmas[0].reconocida" type="button" class="apm-reconocer" title="Reconoce solo la alarma que se lee en esta franja; después aparece la siguiente" @click="reconocer(alarmas[0])">Reconocer</button>
      </template>
      <span v-else class="apm-franja-txt">Sin alarmas activas<template v-if="p.suprimidas"> · <b>{{ p.suprimidas }} suprimida(s)</b> por el operador</template></span>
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
    </Teleport>
  </div>
</template>

<script>
export default {
  data () { return { armado: false, temporizador: null, sonido: 'bloqueado', sonando: false, reloj: null, ventana: false, usuario: '', clave: '', intento: 0, ficha: null } },
  watch: {
    msg: { immediate: true, handler () { this.revisarSonido() } },
    // al iniciar sesión la ventana se cierra sola
    yo (valor) { if (valor && this.intento) { this.ventana = false; this.intento = 0 } },
    // cada franja nueva con decisión (otra solicitud, otra orden) vuelve a desarmar los botones durante 1 s
    claveDecision: {
      immediate: true,
      handler (clave) {
        this.armado = false
        clearTimeout(this.temporizador)
        if (clave) this.temporizador = setTimeout(() => { this.armado = true }, 1000)
      }
    }
  },
  mounted () {
    try { this.crearMotor() } catch (e) { /* sin audio en este navegador */ }
    this.reloj = setInterval(() => this.revisarSonido(), 500)
    this.revisarSonido()
  },
  beforeUnmount () { clearTimeout(this.temporizador); clearInterval(this.reloj) },
  computed: {
    // mi sesión: el servidor la identifica por la conexión de esta pestaña
    yo () {
      const a = this.p && this.p.acceso
      return (a && a.activo && this.$socket && a.sesiones[this.$socket.id]) || null
    },
    nombreCorto () { return this.yo.nombre.split(' ')[0].slice(0, 12) },
    aviso () {
      const a = this.p && this.p.acceso
      return (a && a.activo && this.$socket && a.avisos[this.$socket.id]) || null
    },
    errorSesion () {
      if (this.p && this.p.acceso && this.p.acceso.error) return 'No se puede iniciar sesión: ' + this.p.acceso.error
      return this.intento && this.aviso && !this.aviso.bien && this.aviso.ts >= this.intento - 2000 ? this.aviso.texto : ''
    },
    claveDecision () {
      const p = this.msg && this.msg.payload
      return p ? (p.solicitud ? 's:' + p.solicitud.id : (p.auto && p.auto.pendiente ? 'a:' + p.auto.pendiente.tipo + p.auto.pendiente.id : (p.ordenCumplida ? 'o:' + p.ordenCumplida.id : ''))) : ''
    },
    p () { return this.msg && this.msg.payload && this.msg.payload.alarmas ? this.msg.payload : null },
    // Primero las que faltan por reconocer y, entre ellas, la de mayor prioridad y la más reciente (ISA-18.2)
    alarmas () {
      const rango = { ALTA: 1, MEDIA: 2, BAJA: 3 }      // sin ceros: un 0 cuenta como «no está» y las ALTA se mezclaban con las MEDIA
      return [...this.p.alarmas].sort((a, b) => (a.reconocida - b.reconocida) || ((rango[a.prioridad] || 2) - (rango[b.prioridad] || 2)) || (b.desde - a.desde))
    },
    sinReconocer () { return this.p.alarmas.filter(a => !a.reconocida).length },
    clasesFranja () {
      if (!this.p.alarmas.length) return 'apm-franja-ok'
      const a = this.alarmas[0]
      return a.reconocida ? 'apm-franja-reconocida' : (a.prioridad === 'ALTA' ? 'apm-franja-alarma' : (a.prioridad === 'BAJA' ? 'apm-franja-baja' : 'apm-franja-media'))
    },
    pagina () {
      const ruta = (this.$route && this.$route.path) || ''
      if (ruta.includes('tendencias')) return 'Turno'
      if (ruta.includes('calidad')) return 'Calidad'
      if (ruta.includes('alarmas')) return 'Alarmas'
      if (ruta.includes('simulador')) return 'Simulador'
      return 'Operación'
    },
    secciones () {
      const s = [{ nombre: 'Operación', ruta: '/scada' }, { nombre: 'Turno', ruta: '/tendencias' }, { nombre: 'Calidad', ruta: '/calidad' }]
      return this.p && this.p.sim ? s.concat({ nombre: 'Simulador', ruta: '/simulador' }) : s
    }
  },
  methods: {
    // SONIDO DE ALARMAS (ISA-18.2: aviso audible distinto por prioridad, que se calla al reconocer o con «Silenciar»).
    // Lo genera el navegador (Web Audio): no necesita archivos ni internet. Un solo motor para todas las páginas.
    //   ALTA   dos tonos alternados, se repite cada 2,5 s mientras haya una sin reconocer
    //   MEDIA  dos pitidos iguales, cada 6 s
    //   BAJA   un pitido, una sola vez
    //   AVISO  dos notas ascendentes, una vez, cuando algo espera una decisión (MES o modo automático)
    crearMotor () {
      if (window.apmSonido) return window.apmSonido
    const PATRON = {
      ALTA: { notas: [880, 620, 880, 620], dur: 0.16, pausa: 0.05, onda: 'square', vol: 0.12, cada: 2500 },
      MEDIA: { notas: [660, 660], dur: 0.18, pausa: 0.14, onda: 'triangle', vol: 0.22, cada: 6000 },
      BAJA: { notas: [523], dur: 0.22, pausa: 0, onda: 'sine', vol: 0.2, cada: 0 },
      AVISO: { notas: [523, 784], dur: 0.14, pausa: 0.03, onda: 'sine', vol: 0.18, cada: 0 }
    }

      const leer = () => { try { return window.localStorage.getItem('apm-sonido') !== 'apagado' } catch (e) { return true } }
      const m = {
        ctx: null, activado: leer(), silenciadas: new Set(), anunciadas: new Set(), decision: '', ultimo: { ALTA: 0, MEDIA: 0 },
        tocados: { ALTA: 0, MEDIA: 0, BAJA: 0, AVISO: 0 },                       // cuántas veces sonó cada patrón
        // el navegador solo deja sonar después de un clic o una tecla en la página
        preparar () {
          const Audio = window.AudioContext || window.webkitAudioContext
          if (!Audio) return
          if (!this.ctx) this.ctx = new Audio()
          if (this.ctx.state === 'suspended') this.ctx.resume()
        },
        estado () { return !this.activado ? 'apagado' : (this.ctx && this.ctx.state === 'running' ? 'activo' : 'bloqueado') },
        alternar () {
          this.activado = !this.activado
          try { window.localStorage.setItem('apm-sonido', this.activado ? 'encendido' : 'apagado') } catch (e) { /* sin almacenamiento: vale para esta sesión */ }
        },
        tocar (nombre) {
          if (this.estado() !== 'activo') return
          const p = PATRON[nombre]
          let t = this.ctx.currentTime + 0.02
          for (const hz of p.notas) {
            const osc = this.ctx.createOscillator(), gan = this.ctx.createGain()
            osc.type = p.onda; osc.frequency.value = hz
            gan.gain.setValueAtTime(0.0001, t)
            gan.gain.exponentialRampToValueAtTime(p.vol, t + 0.02)
            gan.gain.exponentialRampToValueAtTime(0.0001, t + p.dur)
            osc.connect(gan); gan.connect(this.ctx.destination)
            osc.start(t); osc.stop(t + p.dur + 0.02)
            t += p.dur + p.pausa
          }
          this.tocados[nombre]++
        },
        // una alarma que sube de prioridad cambia de clave: vuelve a sonar aunque se hubiera silenciado
        clave (a) { return a.sistema + '|' + a.prioridad + '|' + a.desde },
        pendientes (alarmas) { return alarmas.filter(a => !a.reconocida && !this.silenciadas.has(this.clave(a))) },
        silenciar (alarmas) { for (const a of alarmas) if (!a.reconocida) this.silenciadas.add(this.clave(a)) },
        actualizar (alarmas, decision) {
          const ahora = Date.now()
          if (decision !== this.decision) { this.decision = decision; if (decision) this.tocar('AVISO') }
          const p = this.pendientes(alarmas)
          const nivel = p.some(a => a.prioridad === 'ALTA') ? 'ALTA' : (p.some(a => a.prioridad === 'MEDIA') ? 'MEDIA' : null)
          for (const k of ['ALTA', 'MEDIA']) if (k !== nivel) this.ultimo[k] = 0        // la próxima de ese nivel suena de inmediato
          if (nivel && ahora - this.ultimo[nivel] >= PATRON[nivel].cada && this.estado() === 'activo') { this.ultimo[nivel] = ahora; this.tocar(nivel) }
          for (const a of p) {
            if (a.prioridad === 'BAJA' && !this.anunciadas.has(this.clave(a)) && this.estado() === 'activo') { this.anunciadas.add(this.clave(a)); this.tocar('BAJA') }
          }
        }
      }
      const gesto = () => m.preparar()
      window.addEventListener('pointerdown', gesto, { passive: true })
      window.addEventListener('keydown', gesto)
      window.apmSonido = m
      return m
    },
    revisarSonido () {
      const m = window.apmSonido, p = this.msg && this.msg.payload
      if (!m || !p || !p.alarmas) return
      m.actualizar(p.alarmas, this.claveDecision)
      this.sonido = m.estado()
      this.sonando = this.sonido === 'activo' && m.pendientes(p.alarmas).length > 0
    },
    // si estaba bloqueado, este clic solo lo activa (el gesto ya preparó el audio); si no, enciende o apaga
    tocarSonido () {
      const m = window.apmSonido
      if (!m) return
      if (this.sonido === 'bloqueado') { m.preparar(); setTimeout(() => { m.tocar('AVISO'); this.revisarSonido() }, 120) } else { m.alternar(); if (m.activado) { m.preparar(); m.tocar('AVISO') } }
      this.sonido = m.estado()
    },
    silenciar () { if (window.apmSonido) { window.apmSonido.silenciar(this.p.alarmas); this.revisarSonido() } },
    // las rutas del dashboard llevan su prefijo (/dashboard/scada): se conserva el de la página actual
    ir (ruta) {
      const base = ((this.$route && this.$route.path) || '').split('/').slice(0, -1).join('/')
      if (this.$router) this.$router.push(base + ruta)
    },
    abrirSesion () {
      this.ventana = true; this.usuario = ''; this.clave = ''; this.intento = 0
      this.$nextTick(() => { if (this.$refs.usuario) this.$refs.usuario.focus() })
    },
    cerrarVentana () { this.ventana = false; this.clave = ''; this.intento = 0 },
    entrar () {
      if (!this.usuario.trim() || !this.clave) return
      this.intento = (this.p && this.p.hora) || Date.now()
      this.send({ topic: 'sesion', payload: { accion: 'entrar', usuario: this.usuario, clave: this.clave } })
      this.clave = ''
    },
    salir () { this.send({ topic: 'sesion', payload: { accion: 'salir' } }); this.ventana = false },
    alternarAuto () { this.send({ topic: 'solicitud', payload: { de: 'auto', decision: this.p.auto.activo ? 'desactivar' : 'activar' } }) },
    responderAuto (decision) { this.send({ topic: 'solicitud', payload: { de: 'auto', decision, id: this.p.auto.pendiente.id } }) },
    responderOrden (decision) { this.send({ topic: 'solicitud', payload: { id: this.p.ordenCumplida.id, decision, de: 'orden' } }) },
    horaProgramada (t) {
      const f = new Date(t), h = f.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      return f.toDateString() === new Date((this.p && this.p.hora) || Date.now()).toDateString() ? h : h + ' del ' + f.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })
    },
    duracion (s) { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), z = s % 60; return h ? `${h} h ${m} min` : (m ? `${m} min ${z} s` : `${z} s`) },
    terminarParo () { this.send({ topic: 'solicitud', payload: { de: 'paro', decision: 'terminar' } }) },
    hay (prioridad) { return this.p.alarmas.some(a => a.prioridad === prioridad) },
    verFicha (a) { this.ficha = Object.assign({}, a) },      // copia: no desaparece si la alarma se normaliza mientras se lee
    // una por una: se reconoce la que se está leyendo. Tras un clic la franja pasa a la siguiente, así que se espera 1 s
    // antes de admitir otro: un doble clic no debe reconocer una alarma que no se alcanzó a leer
    reconocer (a) {
      if (this.ultimoReconocer && Date.now() - this.ultimoReconocer < 1000) return
      this.ultimoReconocer = Date.now()
      this.send({ topic: 'solicitud', payload: { de: 'alarma', decision: 'reconocer', clave: a.clave } })
    },
    responder (decision) { this.send({ topic: 'solicitud', payload: { id: this.p.solicitud.id, decision } }) },
    hora (t) { return new Date(t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }) },
    clase (l) { return l === 'EN_LINEA' || l === 'ACTIVO' ? 'apm-d-ok' : 'apm-d-off' },
    texto (l) { return ({ EN_LINEA: 'En línea', ACTIVO: 'Activo', DESCONECTADO: 'Desconectado', SIN_SENAL: 'Sin señal' })[l] || l }
  }
}
</script>

<style>
.apm-com { width: 100%; display: flex; flex-direction: column; }
/* barra superior azul marino con el filete cian del logo */
.apm-hd { height: 46px; box-sizing: border-box; display: flex; align-items: stretch; gap: 0; background: var(--apm-navy); color: #fff;
          border-bottom: 3px solid var(--apm-cyan); white-space: nowrap; font-family: var(--apm-fuente); }
.apm-hd-marca { display: flex; align-items: center; gap: 8px; padding: 0 14px 0 10px; }
.apm-hd-marca b { display: block; font-size: 15px; line-height: 1.15; }
.apm-hd-marca span { display: block; font-size: 11px; color: #A9C4DD; line-height: 1.15; }
.apm-hd-tabs { display: flex; align-items: stretch; border-left: 1px solid var(--apm-navy-2); }
.apm-hd-tabs button { border: 0; background: transparent; color: #C9DAEA; font: inherit; font-size: 13.5px; padding: 0 15px; cursor: pointer; }
.apm-hd-tabs button:hover { background: var(--apm-navy-2); color: #fff; }
.apm-hd-tabs button.apm-hd-tab-on { background: var(--apm-deep); color: #fff; font-weight: 700; box-shadow: inset 0 -3px 0 var(--apm-cyan); }
.apm-hd-estados { display: flex; margin-left: auto; }
.apm-hd-estados > div, .apm-hd-auto, .apm-hd-alarmas { display: flex; flex-direction: column; justify-content: center; padding: 0 11px; border-left: 1px solid var(--apm-navy-2); }
.apm-hd span { font-size: 10.5px; color: #A9C4DD; line-height: 1.2; }
.apm-hd b { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 600; line-height: 1.25; }
.apm-hd-estados i { width: 8px; height: 8px; flex: none; background: #8DA0B5; }
.apm-hd-estados i.apm-d-ok { background: #E8F1F8 !important; }
.apm-hd-estados i.apm-d-off { background: #B59BF0 !important; }
.apm-hd-auto { cursor: pointer; user-select: none; min-width: 108px; }
.apm-hd-auto:hover { background: var(--apm-navy-2); }
.apm-hd-auto-on { background: var(--apm-deep); }
.apm-hd-sonido { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; min-width: 96px; padding: 0 11px; border: 0; border-left: 1px solid var(--apm-navy-2); background: transparent; color: #fff; font: inherit; cursor: pointer; text-align: left; }
.apm-hd-sonido:hover { background: var(--apm-navy-2); }
.apm-hd-sonido-ojo { background: var(--apm-warning-bg); color: #231600; }   /* pide un clic; no es una alarma */
.apm-hd-sonido-ojo span { color: #231600; }
.apm-hd-sesion { display: flex; flex-direction: column; justify-content: center; align-items: flex-start; min-width: 80px; padding: 0 11px; border: 0; border-left: 1px solid var(--apm-navy-2); background: transparent; color: #fff; font: inherit; cursor: pointer; text-align: left; }
.apm-hd-sesion-on span { text-transform: capitalize; }      /* el rol: «Operador», «Supervisor» */
.apm-hd-sesion:hover { background: var(--apm-navy-2); }
.apm-hd-sesion-on { box-shadow: inset 0 -3px 0 var(--apm-cyan); }
.apm-aviso { position: fixed; top: 88px; right: 12px; z-index: 1900; display: flex; align-items: center; gap: 12px; max-width: min(460px, 92vw); padding: 9px 14px; background: #fff; border: 1px solid var(--apm-warning); border-left: 5px solid var(--apm-warning-solido); box-shadow: 0 6px 22px rgba(0,0,0,0.22); font-family: var(--apm-fuente); font-size: 13px; color: var(--apm-text); }
.apm-aviso-bien { border-color: var(--apm-running); border-left-color: var(--apm-running); }
.apm-aviso button { border: 0; border-radius: 2px; background: var(--apm-navy); color: #fff; font: inherit; font-size: 12.5px; font-weight: 700; padding: 5px 11px; cursor: pointer; white-space: nowrap; }
.apm-ses-fondo { position: fixed; inset: 0; background: rgba(24, 35, 47, 0.45); display: flex; align-items: center; justify-content: center; z-index: 2100; }
.apm-ses { width: min(380px, 92vw); background: #fff; border-top: 4px solid var(--apm-navy); border-radius: 2px; padding: 16px 20px 18px; box-shadow: 0 10px 40px rgba(0,0,0,0.3); font-family: var(--apm-fuente); color: var(--apm-text); }
.apm-ses h3 { margin: 0 0 10px; font-size: 17px; }
.apm-ses p { font-size: 13px; line-height: 1.45; margin: 0 0 12px; }
.apm-ses label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 10px; }
.apm-ses input { display: block; width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #C8D1DA; border-radius: 2px; font: inherit; font-size: 14px; font-weight: 400; color: #18232F; background: #fff; }
.apm-ses input:focus { outline: 2px solid var(--apm-blue); outline-offset: -1px; }
.apm-ses p.apm-ses-error { color: var(--apm-warning); font-weight: 700; }
.apm-ses p.apm-ses-nota { color: #647180; font-size: 12px; }
.apm-ses-pie { display: flex; justify-content: flex-end; gap: 8px; }
.apm-ses-pie button { height: 34px; padding: 0 14px; border: 1px solid var(--apm-border); border-radius: 2px; background: #fff; color: var(--apm-text); font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.apm-ses-pie button.apm-ses-fuerte { background: var(--apm-navy); border-color: var(--apm-navy); color: #fff; }
.apm-ses-pie button:disabled { opacity: 0.45; cursor: not-allowed; }
.apm-hd-alarmas { min-width: 78px; border-width: 0 0 0 1px; background: transparent; color: #fff; font: inherit; align-items: flex-start; text-align: left; cursor: pointer; }
.apm-hd-alarmas:hover { background: var(--apm-navy-2); }
.apm-hd-alarmas-on { box-shadow: inset 0 -3px 0 var(--apm-cyan); }
.apm-hd-alarmas small { font-size: 11px; font-weight: 400; }
.apm-hd-alarmas-hay, .apm-hd-alarmas-hay:hover { background: var(--apm-fault); }
.apm-hd-alarmas-hay span { color: #fff; }
.apm-hd-alarmas-media, .apm-hd-alarmas-media:hover { background: var(--apm-warning-solido); color: #231600; }
.apm-hd .apm-hd-alarmas-media span { color: #231600; }
.apm-hd-hora { display: flex; align-items: center; padding: 0 12px; border-left: 1px solid var(--apm-navy-2); font-family: var(--apm-mono); font-size: 16px; font-weight: 700; }
.apm-sw { flex: none; width: 26px; height: 12px; background: #6C829A; position: relative; transition: background 0.15s; }
.apm-sw i { position: absolute; top: 2px; left: 2px; width: 10px; height: 8px; background: #fff; transition: left 0.15s; }
.apm-sw-on { background: var(--apm-cyan); } .apm-sw-on i { left: 14px; }
.apm-d-ok { background: var(--apm-running) !important; }
.apm-d-aviso { background: var(--apm-warning) !important; }
.apm-d-off { background: var(--apm-offline) !important; }

/* Línea de alarmas y decisiones, de altura fija: color sólido solo cuando algo pide atención */
.apm-franja { height: 32px; box-sizing: border-box; display: flex; align-items: center; gap: 12px;
              padding: 0 6px 0 10px; font-size: 13px; overflow: hidden; white-space: nowrap; border: 1px solid var(--apm-border); border-top: 0; }
.apm-franja-txt { overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }
.apm-franja-ok { background: var(--apm-cab-bg); color: var(--apm-text-2); }
.apm-franja-alarma { background: var(--apm-fault); color: #fff; border-color: var(--apm-fault); }
.apm-franja-media { background: var(--apm-warning-solido); color: #231600; border-color: var(--apm-warning-solido); }
.apm-franja-baja { background: var(--apm-equipo-claro); color: var(--apm-text); }   /* un aviso con margen no compite con una alarma */
.apm-franja-reconocida { background: var(--apm-surface); color: var(--apm-text); }
.apm-franja-mes { background: var(--apm-cyan); color: #06212B; border-color: var(--apm-cyan); }   /* pide una decisión: llama la atención sin usar un color de alarma */
.apm-franja-pp { background: #C9EFF5; color: var(--apm-navy); border-color: var(--apm-cyan); }
.apm-franja-pp .apm-franja-acc .apm-mes-si { background: var(--apm-navy); color: #fff; }
.apm-franja-orden, .apm-franja-auto { background: var(--apm-deep); color: #fff; border-color: var(--apm-deep); }
.apm-franja-desde { opacity: 0.85; margin-left: 10px; font-size: 12px; }
.apm-franja-mas { flex: none; padding: 1px 8px; border: 1px solid currentColor; font-size: 12px; }
.apm-franja-mas-ok { opacity: 0.8; }
.apm-prio { display: inline-block; font-size: 11px; padding: 0 6px; margin-right: 8px; background: #fff; }
.apm-prio-ALTA { color: var(--apm-fault); } .apm-prio-MEDIA { color: #6B4300; } .apm-prio-BAJA { color: var(--apm-text-2); }
.apm-franja-reconocida .apm-prio { background: var(--apm-stopped-bg); }
/* sin reconocer: parpadea la prioridad (ISA-18.2), no toda la línea */
.apm-franja-alarma .apm-prio, .apm-franja-media .apm-prio, .apm-franja-baja .apm-prio { animation: apm-parpadeo-al 1s steps(2, start) infinite; }
@keyframes apm-parpadeo-al { to { visibility: hidden; } }
.apm-franja-acc { display: inline-flex; gap: 6px; flex: none; }
.apm-reconocer, .apm-franja-acc button { flex: none; border: 1px solid transparent; border-radius: 2px; height: 24px; padding: 0 12px; font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer; }
.apm-reconocer { background: #fff; color: #0F2137; border-color: #0F2137; }
.apm-franja-acc .apm-mes-si, .apm-franja-acc .apm-ord-si { background: #fff; color: var(--apm-navy); }
.apm-franja-acc .apm-mes-no { background: transparent; color: inherit; border-color: currentColor; }
.apm-franja-acc button:hover { filter: brightness(0.94); }
.apm-franja-acc button:disabled { opacity: 0.45; cursor: wait; }
</style>
