/**
 * Node-RED · APM 2026-2 · Portátil 3 (SCADA)
 * Instancia aislada: no comparte flujos ni nodos con ~/.node-red.
 * Arranque: scripts\iniciar.ps1
 */
const fs = require('fs');
const path = require('path');

// Correo del cierre de turno: ../correo.local.json (NO se sube a Git; plantilla en correo.ejemplo.json).
// Aquí solo se exponen el destinatario y si está configurado; la contraseña NO pasa a los flujos:
// el generador la coloca en flows_cred.json, que también está fuera de Git.
function leerCorreo() {
    try {
        const c = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'correo.local.json'), 'utf8'));
        const relleno = (v) => !v || /tu\.correo|ejemplo\.com|contraseña de aplicación/i.test(String(v));
        const habilitado = !relleno(c.usuario) && !relleno(c.contrasena) && !relleno(c.para);
        return { habilitado, para: habilitado ? c.para : '', copia: habilitado ? (c.copia || '') : '' };
    } catch (e) {
        return { habilitado: false, para: '', copia: '' };
    }
}

// Contraseña del editor (si se puso con «Usuarios del SCADA.cmd»)
const editorProtegido = require('./acceso_editor').opciones(process.env.APM_EDITOR || require('./acceso_editor').rutaPorDefecto);
module.exports = {
    ...(editorProtegido ? { adminAuth: editorProtegido } : {}),
    flowFile: 'flows.json',
    flowFilePretty: true,
    // Credenciales sin cifrar (flows_cred.json está fuera de Git; solo guarda la cuenta de correo).
    credentialSecret: false,
    uiPort: process.env.PORT || 1881,   // 1881: no choca con el Node-RED personal (1880)
    // SEGURIDAD: el editor y el panel solo responden en este PC. El editor no tiene contraseña y quien
    // entra puede cambiar flujos, ejecutar código y mandar START/STOP. P1, P2 y el MES no lo necesitan:
    // hablan con el broker (puerto 1883). No cambiar esto sin poner antes usuario y contraseña (adminAuth).
    uiHost: '127.0.0.1',
    diagnostics: { enabled: true, ui: true },
    runtimeState: { enabled: false, ui: false },
    telemetry: { enabled: false, updateNotification: false },
    logging: { console: { level: 'info', metrics: false, audit: false } },
    exportGlobalContextKeys: false,
    externalModules: {},
    editorTheme: {
        page: { title: 'APM-SCADA · Portátil 3' },
        header: { title: 'APM-SCADA · Portátil 3' },
        projects: { enabled: false },
        tours: false,
        palette: {},
        codeEditor: { lib: 'monaco' }
    },
    functionExternalModules: false,
    functionTimeout: 0,
    // informes: archivo de turnos y generador de PDF (objeto acotado, ver informes.js)
    functionGlobalContext: { correo: leerCorreo(), leerCorreo, informes: require('./informes')(path.join(__dirname, '..')), b2mml: require('./b2mml'),
        acceso: require('./acceso').abrir(process.env.APM_USUARIOS || require('./acceso').rutaPorDefecto) },
    debugMaxLength: 1000,
    mqttReconnectTime: 5000
};
