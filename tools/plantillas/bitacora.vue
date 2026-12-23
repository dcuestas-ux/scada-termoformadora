<template>
  <div class="apm-bi">
    <div class="apm-cab"><span>Bitácora de eventos</span><small>{{ filas.length }} de {{ total }}</small></div>
    <table class="apm-bi-tabla" v-if="filas.length">
      <thead><tr><th class="apm-bi-h">Hora</th><th class="apm-bi-s">Sistema</th><th class="apm-bi-t">Tipo</th><th>Mensaje</th></tr></thead>
      <tbody>
        <tr v-for="(e, i) in filas" :key="e.hora + i">
          <td class="apm-bi-mono">{{ e.hora }}</td>
          <td>{{ e.sistema }}</td>
          <td><span class="apm-tipo" :class="'apm-tipo-' + e.tipo">{{ e.tipo }}</span></td>
          <td class="apm-bi-msg" :title="e.mensaje">{{ e.mensaje }}</td>
        </tr>
      </tbody>
    </table>
    <div v-else class="apm-bi-vacio">Sin eventos todavía.</div>
  </div>
</template>

<script>
export default {
  computed: {
    lista () { return this.msg && Array.isArray(this.msg.payload) ? this.msg.payload : [] },
    total () { return this.lista.length },
    filas () { return this.lista.slice(0, 6) }   // 6 filas: con más, la página desborda a 1366 × 620
  }
}
</script>

<style>
.apm-bi { width: 100%; height: 222px; overflow: hidden; display: flex; flex-direction: column; gap: 4px; color: var(--apm-text); }
.apm-bi-tabla { width: 100%; border-collapse: collapse; font-size: 12.5px; table-layout: fixed; }
.apm-bi-tabla th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; color: var(--apm-text-2);
                   background: var(--apm-page-bg); padding: 4px 8px; }
.apm-bi-tabla td { padding: 2px 8px; line-height: 1.7; border-bottom: 1px solid var(--apm-border-suave); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.apm-bi-h { width: 86px; } .apm-bi-s { width: 74px; } .apm-bi-t { width: 118px; }
.apm-bi-tabla .apm-tipo { padding-top: 0; padding-bottom: 0; }
.apm-bi-mono { font-family: var(--apm-mono); }
.apm-bi-vacio { font-size: 12.5px; color: var(--apm-text-2); font-style: italic; padding: 8px 0; }
</style>
