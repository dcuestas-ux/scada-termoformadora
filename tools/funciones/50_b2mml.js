// SCADA → MES en B2MML: el mismo registro del turno que se publica en JSON (apm/mes/turno), como OperationsPerformance.
// Salidas: 1 MQTT apm/mes/b2mml/desempeno (retenido)
const b2mml = global.get('b2mml');
const registro = msg.payload;
if (!b2mml || !registro || registro.tipo !== 'registro_turno') return null;
const xml = b2mml.desempeno(registro, new Date(Date.now()).toISOString());
if (!xml) return null;
node.status({ fill: 'green', shape: 'dot', text: `${registro.id} · ${Math.round(xml.length / 1024)} kB` });
return { topic: 'apm/mes/b2mml/desempeno', payload: xml, qos: 1, retain: true };
