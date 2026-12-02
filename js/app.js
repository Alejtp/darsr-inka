/* Gobernanza INKA - sistema de gobernanza activa y cumplimiento (Compliance-as-Code).
   Aplicación estática: los datos viven en data/proyecto-inka.json y, una vez editados,
   en el almacenamiento del navegador (localStorage). Se exportan e importan en JSON. */
'use strict';

const CLAVE = 'darsr-inka-proyecto';
const ARCHIVO_DATOS = 'data/proyecto-inka.json';
const CAT = new Map(window.CATALOGO_ISO.map(c => [c.id, c]));
const VECTORES = ['Identidad', 'Misconfigurations', 'Datos en Tránsito/Reposo', 'Exposición de Red'];
const SEVERIDADES = ['Crítica', 'Alta', 'Media', 'Baja'];
const ESTADOS_SOA = ['Planificado', 'Implementado', 'Verificado'];
let S = null;          // proyecto en memoria

/* ------------------------------------------------------------ utilidades */
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const aLista = v => Array.isArray(v) ? v : String(v || '').split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
const ordenCtrl = (a, b) => { const [x1, y1] = a.split('.').map(Number), [x2, y2] = b.split('.').map(Number); return x1 - x2 || y1 - y2; };
function chip(t) {
  const m = { 'CUMPLE': 'ok', 'Verificado': 'ok', 'Remediado': 'ok', 'Completada': 'ok', 'Empresa INKA': 'info',
    'NO CUMPLE': 'mal', 'Crítica': 'mal', 'Detectado': 'mal', 'Alta': 'aviso', 'Implementado': 'info',
    'Planificado': 'aviso', 'CUMPLE CON EXCEPCIÓN': 'aviso', 'EXCEPCIÓN': 'aviso', 'Compartido': 'aviso', 'AWS': 'ok',
    'Confidencial': 'mal', 'Interna': 'aviso', 'Pública': 'ok', 'Media': 'info', 'En curso': 'aviso' };
  return `<span class="chip ${m[t] || ''}">${esc(t)}</span>`;
}

function guardar() {
  try { localStorage.setItem(CLAVE, JSON.stringify(S)); $('#estadoGuardado').textContent = 'Guardado ' + new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }); }
  catch (e) { $('#estadoGuardado').textContent = 'Sin guardar (exporta el JSON)'; }
}
async function datosRepositorio() {
  const r = await fetch(ARCHIVO_DATOS, { cache: 'no-store' });
  if (!r.ok) throw new Error('No se pudo leer ' + ARCHIVO_DATOS);
  return r.json();
}
async function cargar() {
  let local = null;
  try { local = JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch (e) { local = null; }
  S = local && local.formato ? local : await datosRepositorio();
}
function descargar(nombre, texto, tipo = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texto], { type: tipo }));
  a.download = nombre; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}

/* ------------------------------------------------ cálculos automáticos */
function evaluar() {
  const exc = new Map((S.verificacion.excepciones || []).map(e => [e.prueba, e]));
  const hall = new Map(S.hallazgos.map(h => [h.id, h]));
  const pruebas = [];
  for (const r of S.verificacion.resultados || []) {
    const d = r.datos || {};
    const lista = d.pruebas || d.controles || [];
    for (const p of lista) {
      const m = /A\.(\d+\.\d+)/.exec(p.control_iso || '');
      let ctrls = m ? [m[1]] : [];
      if (!ctrls.length && hall.has(p.hallazgo)) ctrls = hall.get(p.hallazgo).controles.slice();
      const falla = p.resultado === 'NO CUMPLE';
      pruebas.push({ id: p.id, origen: d.sistema || r.archivo, hallazgo: p.hallazgo || '-', descripcion: p.prueba || p.descripcion || '',
        esperado: p.esperado, obtenido: p.obtenido, resultado: p.resultado, controles: ctrls,
        excepcion: falla && exc.has(p.id) ? exc.get(p.id) : null });
    }
  }
  const controles = S.soa.filter(s => s.aplicable).map(s => {
    const ps = pruebas.filter(p => p.controles.includes(s.id));
    let estado = 'SIN EVIDENCIA';
    if (ps.length) {
      const fallas = ps.filter(p => p.resultado === 'NO CUMPLE');
      if (fallas.some(p => !p.excepcion)) estado = 'NO CUMPLE';
      else if (fallas.length) estado = 'CUMPLE CON EXCEPCIÓN';
      else if (ps.every(p => p.resultado === 'CUMPLE')) estado = 'CUMPLE';
      else estado = 'NO VERIFICABLE';
    }
    return { id: s.id, nombre: CAT.get(s.id)?.nombre || '', pruebas: ps, estado };
  });
  const conEv = controles.filter(c => c.estado !== 'SIN EVIDENCIA');
  const ok = conEv.filter(c => c.estado === 'CUMPLE' || c.estado === 'CUMPLE CON EXCEPCIÓN');
  const pOk = pruebas.filter(p => p.resultado === 'CUMPLE').length;
  const pNo = pruebas.filter(p => p.resultado === 'NO CUMPLE').length;
  return { pruebas, controles, conEv, ok, pOk, pNo, pExc: pruebas.filter(p => p.excepcion).length,
    pctPruebas: pct(pOk, pOk + pNo), pctControles: pct(ok.length, conEv.length) };
}
function indicadores() {
  const aplic = S.soa.filter(s => s.aplicable);
  const porEstado = Object.fromEntries(ESTADOS_SOA.map(e => [e, aplic.filter(s => s.estado === e).length]));
  const etapas = S.migracion.etapas;
  const v = evaluar();
  return {
    activos: S.activos.length,
    activosOnp: S.activos.filter(a => a.ambito === 'On premise').length,
    activosCloud: S.activos.filter(a => a.ambito !== 'On premise').length,
    hallazgos: S.hallazgos.length,
    remediados: S.hallazgos.filter(h => h.estado === 'Remediado').length,
    porVector: VECTORES.map(x => [x, S.hallazgos.filter(h => h.vector === x).length, S.hallazgos.filter(h => h.vector === x && h.estado === 'Remediado').length]),
    porSeveridad: SEVERIDADES.map(x => [x, S.hallazgos.filter(h => h.severidad === x).length]),
    aplicables: aplic.length, total: S.soa.length, porEstado,
    pctSoA: pct(porEstado.Implementado + porEstado.Verificado, aplic.length),
    pctVerificado: pct(porEstado.Verificado, aplic.length),
    avance: etapas.length ? Math.round(etapas.reduce((a, e) => a + Number(e.avance || 0), 0) / etapas.length) : 0,
    etapas, v,
  };
}
window.INKA = { evaluar, indicadores, get S() { return S; }, CAT, esc, pct, ordenCtrl };

/* ------------------------------------------------------ editor genérico */
function abrirFormulario(titulo, campos, valores, alGuardar) {
  const dlg = $('#dlg');
  $('#dlgTitulo').textContent = titulo;
  $('#dlgCampos').innerHTML = campos.map(c => {
    let v = valores[c.k]; if (c.tipo === 'lista') v = (v || []).join(', ');
    const id = 'f_' + c.k;
    if (c.tipo === 'select') return `<label class="campo"><span>${esc(c.l)}</span><select id="${id}">${c.op.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    if (c.tipo === 'area') return `<label class="campo"><span>${esc(c.l)}</span><textarea id="${id}">${esc(v)}</textarea></label>`;
    return `<label class="campo"><span>${esc(c.l)}${c.tipo === 'lista' ? ' (separados por coma)' : ''}</span><input id="${id}" type="${c.tipo === 'num' ? 'number' : 'text'}" value="${esc(v)}" ${c.req ? 'required' : ''}></label>`;
  }).join('');
  $('#dlgForm').onsubmit = null;
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const out = { ...valores };
    for (const c of campos) {
      let v = $('#f_' + c.k).value;
      if (c.tipo === 'lista') v = aLista(v);
      if (c.tipo === 'num') v = Number(v);
      out[c.k] = v;
    }
    alGuardar(out); guardar(); render();
  };
  dlg.returnValue = ''; dlg.showModal();
}
/** Tabla editable para un arreglo de objetos. */
function tablaEditable(arr, columnas, campos, titulo, nuevo) {
  const id = 't' + Math.random().toString(36).slice(2, 8);
  setTimeout(() => {
    const t = document.getElementById(id); if (!t) return;
    t.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const i = Number(b.dataset.i);
      if (b.dataset.a === 'edit') abrirFormulario('Editar ' + titulo, campos, arr[i], v => { arr[i] = v; });
      if (b.dataset.a === 'del' && confirm('¿Eliminar este registro?')) { arr.splice(i, 1); guardar(); render(); }
      if (b.dataset.a === 'add') abrirFormulario('Agregar ' + titulo, campos, nuevo(), v => arr.push(v));
    });
  });
  return `<div id="${id}"><div class="herram"><button class="btn peq" data-a="add">+ Agregar ${esc(titulo)}</button><span class="intro">${arr.length} registros</span></div>
  <div class="tabla-wrap"><table><thead><tr>${columnas.map(c => `<th>${esc(c.l)}</th>`).join('')}<th></th></tr></thead><tbody>
  ${arr.map((r, i) => `<tr>${columnas.map(c => `<td>${c.f ? c.f(r) : esc(Array.isArray(r[c.k]) ? r[c.k].join(', ') : r[c.k])}</td>`).join('')}
    <td class="acc"><button class="btn sec peq" data-a="edit" data-i="${i}">Editar</button> <button class="btn sec peq" data-a="del" data-i="${i}" aria-label="Eliminar">✕</button></td></tr>`).join('')}
  </tbody></table></div></div>`;
}
/** Bloque de texto o lista editable en línea (objeto, clave). */
function texto(obj, k, etiqueta, lista = false) {
  const v = lista ? (obj[k] || []).join('\n') : obj[k] || '';
  return `<label class="campo"><span>${esc(etiqueta)}${lista ? ' (uno por línea)' : ''}</span><textarea data-obj="${esc(k)}" data-lista="${lista ? 1 : 0}" rows="${lista ? Math.max(3, (obj[k] || []).length + 1) : 4}">${esc(v)}</textarea></label>`;
}
function enlazarTextos(raiz, obj) {
  raiz.querySelectorAll('textarea[data-obj]').forEach(t => t.addEventListener('change', () => {
    obj[t.dataset.obj] = t.dataset.lista === '1' ? t.value.split('\n').map(x => x.trim()).filter(Boolean) : t.value;
    guardar();
  }));
}

/* ---------------------------------------------------------------- vistas */
const VISTAS = {};

VISTAS.resumen = () => {
  const k = indicadores(), v = k.v;
  const barra = (lbl, n, d) => `<div class="fila-barra"><span>${esc(lbl)}</span><div class="barra-prog"><span style="width:${pct(n, d)}%"></span></div><b>${pct(n, d)} %</b></div>`;
  return `<h1>Panel de resumen</h1>
  <p class="intro">${esc(S.meta.proyecto)}. Indicadores calculados en vivo a partir de los datos de cada módulo.</p>
  <div class="tarjetas">
    <div class="tarjeta"><div class="lbl">Activos inventariados</div><div class="num">${k.activos}</div><div class="det">${k.activosOnp} on premise · ${k.activosCloud} en AWS</div></div>
    <div class="tarjeta"><div class="lbl">Hallazgos remediados / detectados</div><div class="num">${k.remediados} / ${k.hallazgos}</div><div class="det">${pct(k.remediados, k.hallazgos)} % remediado</div></div>
    <div class="tarjeta"><div class="lbl">Cumplimiento de la SoA</div><div class="num">${k.pctSoA} %</div><div class="det">${k.porEstado.Implementado + k.porEstado.Verificado} de ${k.aplicables} controles aplicables implementados · ${k.pctVerificado} % verificados</div></div>
    <div class="tarjeta"><div class="lbl">Verificación automatizada</div><div class="num">${v.pctControles} %</div><div class="det">${v.ok.length} de ${v.conEv.length} controles con evidencia CUMPLEN · ${v.pOk}/${v.pOk + v.pNo} pruebas</div></div>
    <div class="tarjeta"><div class="lbl">Avance de la migración</div><div class="num">${k.avance} %</div><div class="det">${k.etapas.filter(e => Number(e.avance) >= 100).length} de ${k.etapas.length} etapas completas</div></div>
  </div>
  <div class="cols">
    <div class="panel"><h3>Avance por etapa de migración</h3>${k.etapas.map(e => barra(e.id + ' ' + e.nombre, Number(e.avance), 100)).join('')}</div>
    <div class="panel"><h3>Hallazgos remediados por vector de riesgo</h3>${k.porVector.map(([x, n, r]) => `<div class="fila-barra"><span>${esc(x)}</span><div class="barra-prog"><span style="width:${pct(r, n)}%"></span></div><b>${r}/${n}</b></div>`).join('')}
      <h3>Por severidad</h3><p>${k.porSeveridad.map(([x, n]) => `${chip(x)} ${n}`).join(' &nbsp; ')}</p></div>
    <div class="panel"><h3>Estado de la SoA (${k.aplicables} aplicables de ${k.total})</h3>${ESTADOS_SOA.map(e => barra(e, k.porEstado[e], k.aplicables)).join('')}
      <p class="intro">${k.total - k.aplicables} controles no aplican, cada uno con su justificación.</p></div>
    <div class="panel"><h3>Compliance-as-Code</h3>
      ${barra('Pruebas CUMPLE', v.pOk, v.pOk + v.pNo)}${barra('Controles CUMPLE', v.ok.length, v.conEv.length)}
      <p>${v.controles.filter(c => c.estado === 'NO CUMPLE').length ? chip('NO CUMPLE') + ' Hay controles por remediar.' : chip('CUMPLE') + ' Ningún control comprometido en NO CUMPLE.'}
      ${v.pExc ? ' ' + chip('EXCEPCIÓN') + ` ${v.pExc} prueba con riesgo aceptado.` : ''}</p></div>
  </div>`;
};

VISTAS.alcance = raiz => {
  const a = S.alcance, m = S.meta;
  setTimeout(() => {
    enlazarTextos($('#alc'), a);
    enlazarTextos($('#met'), m);
    $('#met').querySelectorAll('input[data-m]').forEach(i => i.addEventListener('change', () => {
      m[i.dataset.m] = i.dataset.m === 'integrantes' ? aLista(i.value) : i.value; guardar();
    }));
  });
  const campoMeta = (k, l) => `<label class="campo"><span>${esc(l)}</span><input data-m="${k}" value="${esc(Array.isArray(m[k]) ? m[k].join(', ') : m[k])}"></label>`;
  return `<h1>Alcance del SGSI</h1>
  <p class="intro">Alcance, objetivos de seguridad de la migración y lineamientos de control de acceso. Los cambios se guardan al salir de cada campo.</p>
  <div class="panel" id="met"><h3>Datos del proyecto (portada del documento)</h3><div class="cols">
    ${campoMeta('empresa', 'Empresa')}${campoMeta('grupo', 'Grupo')}${campoMeta('integrantes', 'Integrantes (separados por coma)')}${campoMeta('fecha', 'Fecha')}
    ${campoMeta('url_sistema', 'URL del sistema (Cloudflare Pages)')}${campoMeta('url_repositorio', 'URL del repositorio (GitHub)')}${campoMeta('url_plataforma', 'URL de la plataforma migrada')}${campoMeta('docente', 'Docente')}
  </div></div>
  <div class="panel" id="alc">
    ${texto(a, 'descripcion', 'Alcance del SGSI')}
    <div class="cols"><div>${texto(a, 'incluye', 'Incluye', true)}</div><div>${texto(a, 'excluye', 'Excluye', true)}</div></div>
    ${texto(a, 'interesados', 'Partes interesadas', true)}
    ${texto(a, 'objetivos', 'Objetivos de seguridad de la migración', true)}
  </div>
  <h2>Lineamientos de control de acceso</h2>
  ${tablaEditable(a.lineamientos_acceso, [{ k: 'tema', l: 'Tema', f: r => `<b>${esc(r.tema)}</b>` }, { k: 'texto', l: 'Lineamiento' }],
    [{ k: 'tema', l: 'Tema', req: 1 }, { k: 'texto', l: 'Lineamiento', tipo: 'area' }], 'lineamiento', () => ({ tema: '', texto: '' }))}`;
};

VISTAS.inventario = () => {
  const campos = [
    { k: 'id', l: 'ID', req: 1 }, { k: 'nombre', l: 'Nombre', req: 1 }, { k: 'tipo', l: 'Tipo' },
    { k: 'ambito', l: 'Ámbito', tipo: 'select', op: ['On premise', 'AWS'] }, { k: 'zona', l: 'Zona' }, { k: 'ip', l: 'Dirección IP / identificador' },
    { k: 'servicio', l: 'Servicio' }, { k: 'clasificacion', l: 'Clasificación', tipo: 'select', op: ['Pública', 'Interna', 'Confidencial'] }, { k: 'responsable', l: 'Responsable' }];
  const cols = [{ k: 'id', l: 'ID' }, { k: 'nombre', l: 'Activo', f: r => `<b>${esc(r.nombre)}</b>` }, { k: 'tipo', l: 'Tipo' }, { k: 'ambito', l: 'Ámbito' }, { k: 'zona', l: 'Zona' },
    { k: 'ip', l: 'Dirección IP' }, { k: 'servicio', l: 'Servicio' }, { k: 'clasificacion', l: 'Clasificación', f: r => chip(r.clasificacion) }, { k: 'responsable', l: 'Responsable' }];
  const cnt = c => S.activos.filter(a => a.clasificacion === c).length;
  return `<h1>Inventario de activos críticos</h1>
  <p class="intro">Activos on premise (topología entregada) y on cloud (AWS), con su clasificación de la información y responsable. Confidencial: ${cnt('Confidencial')} · Interna: ${cnt('Interna')} · Pública: ${cnt('Pública')}.</p>
  ${tablaEditable(S.activos, cols, campos, 'activo', () => ({ id: 'A-' + String(S.activos.length + 1).padStart(2, '0'), nombre: '', tipo: '', ambito: 'AWS', zona: '', ip: '', servicio: '', clasificacion: 'Interna', responsable: '' }))}`;
};

VISTAS.hallazgos = () => {
  const campos = [
    { k: 'id', l: 'Código (H-XX)', req: 1 }, { k: 'titulo', l: 'Título', req: 1 }, { k: 'activo', l: 'Activos afectados (IDs)' },
    { k: 'vector', l: 'Vector de riesgo', tipo: 'select', op: VECTORES }, { k: 'severidad', l: 'Severidad', tipo: 'select', op: SEVERIDADES },
    { k: 'descripcion', l: 'Amenaza / vulnerabilidad', tipo: 'area' }, { k: 'evidencia', l: 'Evidencia técnica reproducible', tipo: 'area' },
    { k: 'remediacion', l: 'Remediación aplicada', tipo: 'area' }, { k: 'evidencia_cierre', l: 'Evidencia de cierre', tipo: 'area' },
    { k: 'controles', l: 'Controles ISO 27001:2022 (ej. 8.20, 8.22)', tipo: 'lista' }, { k: 'estado', l: 'Estado', tipo: 'select', op: ['Detectado', 'Remediado'] }];
  const v = evaluar();
  const verif = h => { const ps = v.pruebas.filter(p => p.hallazgo === h.id); if (!ps.length) return '<span class="intro">manual</span>';
    const no = ps.filter(p => p.resultado === 'NO CUMPLE').length; return chip(no ? 'NO CUMPLE' : 'CUMPLE') + ` <small>${ps.length - no}/${ps.length}</small>`; };
  const cols = [{ k: 'id', l: 'Código', f: r => `<b>${esc(r.id)}</b>` }, { k: 'titulo', l: 'Hallazgo', f: r => `<b>${esc(r.titulo)}</b><br><small>${esc(r.descripcion)}</small>` },
    { k: 'vector', l: 'Vector' }, { k: 'severidad', l: 'Severidad', f: r => chip(r.severidad) }, { k: 'activo', l: 'Activos' },
    { k: 'evidencia', l: 'Evidencia', f: r => `<small>${esc(r.evidencia)}</small>` }, { k: 'remediacion', l: 'Remediación', f: r => `<small>${esc(r.remediacion)}</small>` },
    { k: 'controles', l: 'SoA', f: r => r.controles.map(c => `<span class="chip info" title="${esc(CAT.get(c)?.nombre)}">${esc(c)}</span>`).join(' ') },
    { k: 'estado', l: 'Estado', f: r => chip(r.estado) }, { k: 'v', l: 'Verificación', f: verif }];
  return `<h1>Auditoría técnica de brechas</h1>
  <p class="intro">Amenazas, vulnerabilidades y malas configuraciones detectadas al auditar la topología, el código fuente y el script SQL entregados. Cada hallazgo indica su evidencia reproducible, los controles de la SoA que lo remedian y el resultado de la verificación automatizada.</p>
  <div class="tarjetas">${VECTORES.map(x => `<div class="tarjeta"><div class="lbl">${esc(x)}</div><div class="num">${S.hallazgos.filter(h => h.vector === x).length}</div></div>`).join('')}</div>
  ${tablaEditable(S.hallazgos, cols, campos, 'hallazgo', () => ({ id: 'H-' + String(S.hallazgos.length + 1).padStart(2, '0'), titulo: '', activo: '', vector: VECTORES[0], severidad: 'Media', descripcion: '', evidencia: '', remediacion: '', evidencia_cierre: '', controles: [], estado: 'Detectado' }))}`;
};

VISTAS.matriz = () => {
  const campos = [{ k: 'capa', l: 'Capa', req: 1 }, { k: 'control', l: 'Control' }, { k: 'responsable', l: 'Responsable', tipo: 'select', op: ['AWS', 'Empresa INKA', 'Compartido'] },
    { k: 'aws', l: 'Qué hace AWS', tipo: 'area' }, { k: 'inka', l: 'Qué hace Empresa INKA (implementación)', tipo: 'area' }];
  const cols = [{ k: 'capa', l: 'Capa', f: r => `<b>${esc(r.capa)}</b>` }, { k: 'control', l: 'Control' }, { k: 'responsable', l: 'Responsable', f: r => chip(r.responsable) },
    { k: 'aws', l: 'AWS' }, { k: 'inka', l: 'Empresa INKA' }];
  const n = x => S.matriz.filter(m => m.responsable === x).length;
  return `<h1>Matriz de Responsabilidad Compartida</h1>
  <p class="intro">AWS es responsable de la seguridad <b>de</b> la nube (física, hipervisor, infraestructura global). Empresa INKA es responsable de la seguridad <b>en</b> la nube (IAM, Security Groups, sistema operativo, base de datos, cifrado y aplicación).</p>
  <div class="tarjetas"><div class="tarjeta"><div class="lbl">AWS</div><div class="num">${n('AWS')}</div></div><div class="tarjeta"><div class="lbl">Empresa INKA</div><div class="num">${n('Empresa INKA')}</div></div><div class="tarjeta"><div class="lbl">Compartido</div><div class="num">${n('Compartido')}</div></div></div>
  ${tablaEditable(S.matriz, cols, campos, 'fila', () => ({ capa: '', control: '', responsable: 'Empresa INKA', aws: '', inka: '' }))}`;
};

VISTAS.soa = () => {
  const v = evaluar(); const ev = new Map(v.controles.map(c => [c.id, c]));
  const f = window.__filtroSoA || { ver: 'aplicables', tema: '', q: '' };
  const filas = S.soa.filter(s => (f.ver === 'todos' || (f.ver === 'aplicables' ? s.aplicable : !s.aplicable))
    && (!f.tema || CAT.get(s.id).tema === f.tema)
    && (!f.q || (s.id + ' ' + CAT.get(s.id).nombre + ' ' + s.justificacion + ' ' + s.hallazgos.join(' ')).toLowerCase().includes(f.q.toLowerCase())));
  setTimeout(() => {
    const t = $('#tablaSoA');
    t.addEventListener('change', e => {
      const el = e.target, s = S.soa.find(x => x.id === el.closest('tr').dataset.id); if (!s) return;
      if (el.name === 'aplicable') { s.aplicable = el.checked; s.estado = el.checked ? 'Planificado' : 'No aplica'; guardar(); render(); return; }
      if (el.name === 'hallazgos') s.hallazgos = aLista(el.value); else s[el.name] = el.value;
      guardar();
    });
    ['ver', 'tema', 'q'].forEach(k => $('#f_' + k + 'S').addEventListener(k === 'q' ? 'change' : 'input', e => { window.__filtroSoA = { ...f, [k]: e.target.value }; render(); }));
  });
  const k = indicadores();
  return `<h1>Declaración de Aplicabilidad (SoA)</h1>
  <p class="intro">Catálogo completo de los 93 controles del Anexo A de ISO/IEC 27001:2022. Para cada control se indica si aplica, su justificación, su estado (Planificado, Implementado, Verificado) y los hallazgos H-XX que remedia. La columna “Verificación” se calcula con los resultados JSON cargados.</p>
  <div class="tarjetas"><div class="tarjeta"><div class="lbl">Aplicables</div><div class="num">${k.aplicables} / ${k.total}</div></div>
    ${ESTADOS_SOA.map(e => `<div class="tarjeta"><div class="lbl">${e}</div><div class="num">${k.porEstado[e]}</div></div>`).join('')}
    <div class="tarjeta"><div class="lbl">Cumplimiento SoA</div><div class="num">${k.pctSoA} %</div></div></div>
  <div class="herram">
    <select id="f_verS">${[['aplicables', 'Solo aplicables'], ['no', 'Solo no aplicables'], ['todos', 'Todos (93)']].map(([a, b]) => `<option value="${a}" ${f.ver === a ? 'selected' : ''}>${b}</option>`).join('')}</select>
    <select id="f_temaS"><option value="">Todos los temas</option>${['Organizacional', 'Personas', 'Físico', 'Tecnológico'].map(t => `<option ${f.tema === t ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <input id="f_qS" type="search" placeholder="Buscar control, texto o H-XX" value="${esc(f.q)}">
    <span class="intro">${filas.length} controles</span>
  </div>
  <div class="tabla-wrap"><table id="tablaSoA"><thead><tr><th>Control</th><th>Aplica</th><th>Estado</th><th style="min-width:280px">Justificación</th><th>Hallazgos</th><th>Verificación</th></tr></thead><tbody>
  ${filas.map(s => { const c = CAT.get(s.id), e = ev.get(s.id); return `<tr data-id="${s.id}" class="${s.aplicable ? '' : 'no-aplica'}">
    <td><b>A.${esc(s.id)}</b> ${esc(c.nombre)}<br><small class="intro">${esc(c.tema)}</small></td>
    <td><input type="checkbox" name="aplicable" ${s.aplicable ? 'checked' : ''} aria-label="Aplica"></td>
    <td>${s.aplicable ? `<select name="estado">${ESTADOS_SOA.map(o => `<option ${o === s.estado ? 'selected' : ''}>${o}</option>`).join('')}</select>` : '<span class="intro">No aplica</span>'}</td>
    <td><textarea name="justificacion">${esc(s.justificacion)}</textarea></td>
    <td><input type="text" name="hallazgos" value="${esc(s.hallazgos.join(', '))}" style="min-width:90px"></td>
    <td>${e ? (e.estado === 'SIN EVIDENCIA' ? '<span class="intro">sin prueba</span>' : chip(e.estado) + `<br><small>${e.pruebas.length} pruebas</small>`) : ''}</td></tr>`; }).join('')}
  </tbody></table></div>`;
};

function diagramaArquitectura() {
  return `<svg class="arq" viewBox="0 0 820 330" role="img" aria-label="Arquitectura AWS de Empresa INKA">
  <defs><marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0L10,5L0,10z" fill="#5b6675"/></marker></defs>
  <rect x="2" y="2" width="816" height="326" rx="12" fill="none" stroke="#f2b134" stroke-width="2"/>
  <text x="16" y="24" class="t">AWS us-east-1 · VPC inka-vpc 10.0.0.0/16 · us-east-1a</text>
  <rect x="20" y="40" width="370" height="200" rx="10" fill="rgba(29,122,70,.08)" stroke="#1d7a46"/>
  <text x="34" y="62" class="t">Subred pública 10.0.1.0/24</text>
  <rect x="50" y="80" width="300" height="120" rx="8" fill="rgba(36,87,140,.1)" stroke="#24578c" stroke-dasharray="5 4"/>
  <text x="62" y="100">inka-sg-web: 80/443 ← 0.0.0.0/0 · 22 ← IP admin /32</text>
  <rect x="90" y="115" width="220" height="70" rx="8" fill="#fff" stroke="#24578c"/>
  <text x="104" y="138" class="t" fill="#163a5f">EC2 inka-web</text>
  <text x="104" y="156">Apache + PHP 8.3 · HTTPS</text>
  <text x="104" y="173">10.0.1.101 · EIP 100.25.68.47</text>
  <rect x="430" y="40" width="370" height="200" rx="10" fill="rgba(180,35,24,.06)" stroke="#b42318"/>
  <text x="444" y="62" class="t">Subred privada 10.0.2.0/24 (sin ruta a Internet)</text>
  <rect x="460" y="80" width="310" height="120" rx="8" fill="rgba(36,87,140,.1)" stroke="#24578c" stroke-dasharray="5 4"/>
  <text x="472" y="100">inka-sg-db: 3306 y 22 ← solo inka-sg-web</text>
  <rect x="505" y="115" width="220" height="70" rx="8" fill="#fff" stroke="#24578c"/>
  <text x="519" y="138" class="t" fill="#163a5f">EC2 inka-db</text>
  <text x="519" y="156">MariaDB 10.11 · inka_db</text>
  <text x="519" y="173">10.0.2.10 · sin IP pública</text>
  <line x1="310" y1="150" x2="503" y2="150" stroke="#5b6675" stroke-width="2" marker-end="url(#fl)"/>
  <text x="372" y="143">3306</text>
  <rect x="20" y="262" width="120" height="50" rx="8" fill="#fff" stroke="#5b6675"/><text x="34" y="284" class="t" fill="#163a5f">Internet</text><text x="34" y="301">clientes HTTPS</text>
  <rect x="170" y="262" width="110" height="50" rx="8" fill="#fff" stroke="#5b6675"/><text x="184" y="284" class="t" fill="#163a5f">inka-igw</text><text x="184" y="301">Internet GW</text>
  <line x1="140" y1="287" x2="168" y2="287" stroke="#5b6675" stroke-width="2" marker-end="url(#fl)"/>
  <line x1="225" y1="262" x2="225" y2="187" stroke="#5b6675" stroke-width="2" marker-end="url(#fl)"/>
  <rect x="320" y="262" width="150" height="50" rx="8" fill="#fff" stroke="#5b6675"/><text x="332" y="284" class="t" fill="#163a5f">Parameter Store</text><text x="332" y="301">/inka/db/password</text>
  <rect x="490" y="262" width="140" height="50" rx="8" fill="#fff" stroke="#5b6675"/><text x="502" y="284" class="t" fill="#163a5f">CloudTrail</text><text x="502" y="301">inka-trail → S3</text>
  <rect x="650" y="262" width="150" height="50" rx="8" fill="#fff" stroke="#5b6675"/><text x="662" y="284" class="t" fill="#163a5f">EBS cifrado (KMS)</text><text x="662" y="301">endpoint S3 · Budgets</text>
  </svg>`;
}

VISTAS.migracion = () => {
  const m = S.migracion;
  setTimeout(() => {
    enlazarTextos($('#arqT'), m);
    $('#etapas').addEventListener('change', e => { const el = e.target, et = m.etapas[Number(el.dataset.i)];
      if (el.name === 'avance') { et.avance = Math.max(0, Math.min(100, Number(el.value))); et.estado = et.avance >= 100 ? 'Completada' : et.avance > 0 ? 'En curso' : 'Pendiente'; }
      guardar(); render(); });
    document.querySelectorAll('img.miniatura').forEach(i => i.addEventListener('click', () => {
      const d = $('#dlg'); $('#dlgTitulo').textContent = i.alt; $('#dlgCampos').innerHTML = `<img src="${esc(i.src)}" alt="">`; d.onclose = null; d.showModal(); }));
  });
  const camposEv = [{ k: 'etapa', l: 'Etapa (E1..E6)' }, { k: 'servicio', l: 'Servicio' }, { k: 'recurso', l: 'Identificador del recurso' }, { k: 'detalle', l: 'Regla o detalle', tipo: 'area' }, { k: 'captura', l: 'Captura (ruta o URL)' }];
  const colsEv = [{ k: 'etapa', l: 'Etapa' }, { k: 'servicio', l: 'Servicio' }, { k: 'recurso', l: 'Recurso', f: r => `<code>${esc(r.recurso)}</code>` }, { k: 'detalle', l: 'Detalle' },
    { k: 'captura', l: 'Captura', f: r => r.captura ? `<img class="miniatura" loading="lazy" src="${esc(r.captura)}" alt="${esc(r.recurso)}">` : '' }];
  return `<h1>Migración</h1>
  <p class="intro">Plan de migración por etapas, arquitectura destino en AWS y registro de evidencias de implementación.</p>
  <div class="panel"><h3>Plan por etapas</h3><div id="etapas">
  ${m.etapas.map((e, i) => `<div class="etapa"><span class="id">${esc(e.id)}</span><div><b>${esc(e.nombre)}</b> ${chip(e.estado)}<br><small class="intro">${esc(e.descripcion)}</small>
    <div class="barra-prog" style="margin-top:.4rem"><span style="width:${Number(e.avance)}%"></span></div></div>
    <label class="campo" style="margin:0"><span>Avance %</span><input type="number" min="0" max="100" name="avance" data-i="${i}" value="${Number(e.avance)}"></label></div>`).join('')}
  </div></div>
  <div class="panel" id="arqT"><h3>Arquitectura destino</h3>${diagramaArquitectura()}${texto(m, 'arquitectura', 'Descripción')}</div>
  <h2>Registro de evidencias</h2>
  ${tablaEditable(m.evidencias, colsEv, camposEv, 'evidencia', () => ({ etapa: 'E6', servicio: '', recurso: '', detalle: '', captura: '' }))}`;
};

VISTAS.verificacion = () => {
  const v = evaluar(), ver = S.verificacion;
  setTimeout(() => {
    $('#inJson').addEventListener('change', async e => {
      const msgs = [];
      for (const f of e.target.files) {
        try {
          const d = JSON.parse(await f.text());
          if (!Array.isArray(d.pruebas) && !Array.isArray(d.controles)) throw new Error('no tiene "pruebas" ni "controles"');
          const i = ver.resultados.findIndex(r => (r.datos.sistema || r.archivo) === (d.sistema || f.name));
          const reg = { archivo: f.name, cargado: new Date().toISOString().slice(0, 16).replace('T', ' '), datos: d };
          if (i >= 0) ver.resultados[i] = reg; else ver.resultados.push(reg);
          msgs.push('✔ ' + f.name);
        } catch (err) { msgs.push('✘ ' + f.name + ': ' + err.message); }
      }
      guardar(); render(); setTimeout(() => { $('#msgJson').textContent = msgs.join(' · '); });
    });
    $('#btnMarcar').addEventListener('click', () => {
      let n = 0; for (const c of v.controles) if (c.estado === 'CUMPLE' || c.estado === 'CUMPLE CON EXCEPCIÓN') { const s = S.soa.find(x => x.id === c.id); if (s.estado !== 'Verificado') { s.estado = 'Verificado'; n++; } }
      guardar(); render(); setTimeout(() => { $('#msgJson').textContent = n + ' controles pasaron a Verificado en la SoA.'; });
    });
    $('#resList').addEventListener('click', e => { const b = e.target.closest('button[data-q]'); if (b && confirm('¿Quitar este resultado?')) { ver.resultados.splice(Number(b.dataset.q), 1); guardar(); render(); } });
  });
  const noCumple = v.controles.filter(c => c.estado === 'NO CUMPLE');
  return `<h1>Verificación automatizada (Compliance Check)</h1>
  <p class="intro">Carga los JSON que generan <code>scripts/verificar_web.sh</code> (pruebas externas: rutas sensibles, TLS, cabeceras, CSRF, puertos 22 y 3306) y <code>scripts/auditoria_aws.sh</code> (AWS CLI en CloudShell). El sistema contrasta cada resultado con los controles comprometidos en la SoA: por su código ISO (A.x.y) o por los controles del hallazgo H-XX al que pertenece.</p>
  <div class="subir"><p><b>Cargar resultados JSON</b> (puedes elegir varios a la vez; un archivo del mismo sistema reemplaza al anterior)</p>
    <input type="file" id="inJson" accept=".json,application/json" multiple><p id="msgJson" class="intro"></p></div>
  <div class="panel" id="resList"><h3>Resultados cargados</h3>${ver.resultados.length ? `<ul class="lista-simple">${ver.resultados.map((r, i) => { const d = r.datos, l = d.pruebas || d.controles;
    return `<li><b>${esc(r.archivo)}</b> · sistema ${esc(d.sistema)} · ${esc(d.objetivo || d.cuenta || '')} · ejecutado ${esc(d.fecha)} · ${l.filter(p => p.resultado === 'CUMPLE').length}/${l.length} CUMPLE <button class="enlace" data-q="${i}">quitar</button></li>`; }).join('')}</ul>` : '<p class="intro">Aún no hay resultados.</p>'}</div>
  <div class="tarjetas">
    <div class="tarjeta"><div class="lbl">Pruebas CUMPLE</div><div class="num">${v.pOk} / ${v.pOk + v.pNo}</div><div class="det">${v.pctPruebas} %</div></div>
    <div class="tarjeta"><div class="lbl">Controles SoA CUMPLE</div><div class="num">${v.ok.length} / ${v.conEv.length}</div><div class="det">${v.pctControles} % de los controles con evidencia</div></div>
    <div class="tarjeta"><div class="lbl">Controles NO CUMPLE</div><div class="num">${noCumple.length}</div><div class="det">${noCumple.length ? 'Remediar y volver a verificar' : 'Nada pendiente'}</div></div>
    <div class="tarjeta"><div class="lbl">Excepciones (riesgo aceptado)</div><div class="num">${v.pExc}</div></div>
  </div>
  ${noCumple.length ? `<div class="aviso-caja"><b>Controles en NO CUMPLE:</b> ${noCumple.map(c => 'A.' + c.id).join(', ')}. La pauta exige remediarlos y verificarlos de nuevo antes de la entrega.</div>` : ''}
  <div class="herram"><button class="btn" id="btnMarcar">Marcar en la SoA como “Verificado” los controles que CUMPLEN</button></div>
  <h2>Cumplimiento por control de la SoA</h2>
  <div class="tabla-wrap"><table><thead><tr><th>Control</th><th>Resultado</th><th>Pruebas que lo respaldan</th></tr></thead><tbody>
  ${v.controles.filter(c => c.estado !== 'SIN EVIDENCIA').sort((a, b) => ordenCtrl(a.id, b.id)).map(c => `<tr><td><b>A.${esc(c.id)}</b> ${esc(c.nombre)}</td><td>${chip(c.estado)}</td>
    <td><small>${c.pruebas.map(p => `${esc(p.id)} ${p.resultado === 'CUMPLE' ? '✔' : p.excepcion ? '⚠' : '✘'}`).join(' · ')}</small></td></tr>`).join('')}
  </tbody></table></div>
  <p class="intro">${v.controles.filter(c => c.estado === 'SIN EVIDENCIA').length} controles aplicables son organizacionales o manuales y no tienen prueba automatizada; se respaldan con las evidencias del módulo Migración y la política.</p>
  <h2>Detalle de pruebas</h2>
  <div class="tabla-wrap"><table><thead><tr><th>Prueba</th><th>Origen</th><th>Hallazgo</th><th>Descripción</th><th>Esperado</th><th>Obtenido</th><th>Resultado</th><th>Controles</th></tr></thead><tbody>
  ${v.pruebas.map(p => `<tr><td><code>${esc(p.id)}</code></td><td>${esc(p.origen)}</td><td>${esc(p.hallazgo)}</td><td>${esc(p.descripcion)}</td><td>${esc(p.esperado)}</td><td>${esc(p.obtenido)}</td>
    <td>${chip(p.excepcion ? 'EXCEPCIÓN' : p.resultado)}</td><td>${p.controles.map(c => 'A.' + esc(c)).join(', ')}</td></tr>`).join('')}
  </tbody></table></div>
  <h2>Excepciones y riesgo aceptado</h2>
  ${tablaEditable(ver.excepciones, [{ k: 'prueba', l: 'Prueba', f: r => `<code>${esc(r.prueba)}</code>` }, { k: 'control', l: 'Control' }, { k: 'justificacion', l: 'Justificación' }, { k: 'aprobado_por', l: 'Aprobado por' }, { k: 'vigencia', l: 'Vigencia' }],
    [{ k: 'prueba', l: 'ID de la prueba', req: 1 }, { k: 'control', l: 'Control' }, { k: 'justificacion', l: 'Justificación y controles compensatorios', tipo: 'area' }, { k: 'aprobado_por', l: 'Aprobado por' }, { k: 'vigencia', l: 'Vigencia' }],
    'excepción', () => ({ prueba: '', control: '', justificacion: '', aprobado_por: 'Encargado de seguridad', vigencia: '' }))}
  <h2>Pruebas manuales de la defensa</h2>
  ${tablaEditable(ver.pruebas_manuales, [{ k: 'id', l: 'ID' }, { k: 'hallazgo', l: 'Hallazgo' }, { k: 'prueba', l: 'Prueba', f: r => `<code>${esc(r.prueba)}</code>` }, { k: 'resultado', l: 'Resultado' }, { k: 'estado', l: 'Estado', f: r => chip(r.estado) }],
    [{ k: 'id', l: 'ID' }, { k: 'hallazgo', l: 'Hallazgo' }, { k: 'prueba', l: 'Comando o prueba', tipo: 'area' }, { k: 'resultado', l: 'Resultado obtenido' }, { k: 'estado', l: 'Estado', tipo: 'select', op: ['CUMPLE', 'NO CUMPLE'] }],
    'prueba', () => ({ id: 'MAN-', hallazgo: '', prueba: '', resultado: '', estado: 'CUMPLE' }))}`;
};

VISTAS.politica = () => {
  const p = S.politica, g = p.general;
  setTimeout(() => {
    enlazarTextos($('#polG'), g);
    enlazarTextos($('#polG2'), g);
    p.especificas.forEach((e, i) => enlazarTextos($('#polE' + i), e));
  });
  const refs = l => `${l.hallazgos.map(h => `<span class="chip mal">${esc(h)}</span>`).join(' ')} ${l.controles.map(c => `<span class="chip info" title="${esc(CAT.get(c)?.nombre)}">A.${esc(c)}</span>`).join(' ')}`;
  const camposL = [{ k: 'texto', l: 'Lineamiento', tipo: 'area', req: 1 }, { k: 'hallazgos', l: 'Hallazgos H-XX', tipo: 'lista' }, { k: 'controles', l: 'Controles SoA (ej. 8.20)', tipo: 'lista' }];
  return `<h1>Política de seguridad de la información</h1>
  <p class="intro">Estructura de la política general y de las políticas específicas on premise y on cloud, trazables a los hallazgos y a los controles de la SoA. Fundamentada en ISO/IEC 27001:2022, ISO/IEC 27002:2022, NIST CSF 2.0, Ley 21.663 y Ley 21.719.</p>
  <div class="panel" id="polG"><h2 style="margin-top:0">${esc(g.nombre)} <small class="intro">${esc(g.codigo)} · v${esc(g.version)}</small></h2>
    <p class="intro">Aprobación: ${esc(g.aprobacion)}</p>
    ${texto(g, 'objetivo', '1. Objetivo')}${texto(g, 'alcance', '2. Alcance')}</div>
  <h3>3. Roles y responsabilidades</h3>
  ${tablaEditable(g.roles, [{ k: 'rol', l: 'Rol', f: r => `<b>${esc(r.rol)}</b>` }, { k: 'responsabilidad', l: 'Responsabilidad' }], [{ k: 'rol', l: 'Rol', req: 1 }, { k: 'responsabilidad', l: 'Responsabilidad', tipo: 'area' }], 'rol', () => ({ rol: '', responsabilidad: '' }))}
  <h3>4. Marco normativo</h3>
  ${tablaEditable(g.marco_normativo, [{ k: 'norma', l: 'Norma o ley', f: r => `<b>${esc(r.norma)}</b>` }, { k: 'uso', l: 'Cómo se aplica' }], [{ k: 'norma', l: 'Norma', req: 1 }, { k: 'uso', l: 'Cómo se aplica', tipo: 'area' }], 'norma', () => ({ norma: '', uso: '' }))}
  <h3>5. Lineamientos (por función de NIST CSF 2.0)</h3>
  ${tablaEditable(g.lineamientos, [{ k: 'funcion', l: 'Función', f: r => `<b>${esc(r.funcion)}</b>` }, { k: 'texto', l: 'Lineamiento' }, { k: 'r', l: 'Respalda', f: refs }],
    [{ k: 'funcion', l: 'Función NIST CSF' }, ...camposL], 'lineamiento', () => ({ funcion: '', texto: '', hallazgos: [], controles: [] }))}
  <div class="panel" id="polG2">${texto(g, 'sanciones', '6. Sanciones')}${texto(g, 'revision', '7. Ciclo de revisión')}</div>
  ${p.especificas.map((e, i) => `<h2>${esc(e.nombre)} <small class="intro">${esc(e.codigo)}</small></h2>
    <div class="panel" id="polE${i}">${texto(e, 'objetivo', 'Objetivo')}${texto(e, 'alcance', 'Alcance')}</div>
    ${tablaEditable(e.lineamientos, [{ k: 'texto', l: 'Lineamiento' }, { k: 'r', l: 'Hallazgos y controles que respalda', f: refs }], camposL, 'lineamiento', () => ({ texto: '', hallazgos: [], controles: [] }))}`).join('')}`;
};

VISTAS.documento = () => {
  const k = indicadores();
  setTimeout(() => {
    $('#btnPdf').addEventListener('click', async () => {
      const b = $('#btnPdf'); b.disabled = true; b.textContent = 'Generando…';
      try { await window.generarPDF({ capturas: $('#conCapturas').checked }); }
      catch (e) { alert('No se pudo generar el PDF: ' + e.message); console.error(e); }
      b.disabled = false; b.textContent = 'Generar documento PDF';
    });
    $('#btnExp2').addEventListener('click', () => $('#btnExportar').click());
    $('#btnImp2').addEventListener('click', () => $('#inImportar').click());
  });
  const sec = [['0', 'Portada', `${S.meta.grupo}, ${S.meta.integrantes.join(', ')}, URLs`], ['1', 'Panel de resumen', `${k.activos} activos, ${k.remediados}/${k.hallazgos} hallazgos, SoA ${k.pctSoA} %`],
    ['2', 'Alcance del SGSI y objetivos', `${S.alcance.objetivos.length} objetivos`], ['3', 'Inventario de activos', `${k.activos} activos`],
    ['4', 'Auditoría técnica', `${k.hallazgos} hallazgos`], ['5', 'Matriz de Responsabilidad Compartida', `${S.matriz.length} filas`],
    ['6', 'Declaración de Aplicabilidad', `${k.total} controles, ${k.aplicables} aplicables`], ['7', 'Migración, arquitectura y evidencias', `${S.migracion.evidencias.length} evidencias`],
    ['8', 'Verificación activa', `${k.v.pruebas.length} pruebas, ${k.v.pctControles} % controles`], ['9', 'Política de seguridad', `general + ${S.politica.especificas.length} específicas`]];
  return `<h1>Documento técnico</h1>
  <p class="intro">Genera el documento técnico completo en PDF a partir de los datos registrados en todos los módulos. Los datos persisten en este navegador; para que otros vean tus cambios, exporta el JSON y súbelo al repositorio como <code>data/proyecto-inka.json</code>.</p>
  <div class="panel"><div class="tabla-wrap" style="box-shadow:none"><table><thead><tr><th>N°</th><th>Sección</th><th>Contenido actual</th></tr></thead><tbody>
  ${sec.map(s => `<tr><td>${s[0]}</td><td><b>${esc(s[1])}</b></td><td>${esc(s[2])}</td></tr>`).join('')}</tbody></table></div>
  <div class="herram" style="margin-top:1rem"><button class="btn" id="btnPdf">Generar documento PDF</button>
    <label><input type="checkbox" id="conCapturas" checked> Incluir capturas de evidencia</label></div></div>
  <div class="panel"><h3>Datos del proyecto</h3><div class="herram">
    <button class="btn sec" id="btnExp2">Exportar JSON</button>
    <button class="btn sec" id="btnImp2">Importar JSON</button></div></div>`;
};

/* ---------------------------------------------------------------- router */
function render() {
  const m = (location.hash || '#resumen').slice(1);
  const vista = VISTAS[m] ? m : 'resumen';
  document.querySelectorAll('.lateral a').forEach(a => a.classList.toggle('activo', a.dataset.m === vista));
  const y = window.scrollY;
  $('#vista').innerHTML = VISTAS[vista]();
  window.scrollTo(0, y);
}
window.addEventListener('hashchange', () => { $('#lateral').classList.remove('abierto'); render(); window.scrollTo(0, 0); });

async function iniciar() {
  try { await cargar(); } catch (e) { $('#vista').innerHTML = `<div class="aviso-caja">No se pudieron cargar los datos: ${esc(e.message)}. Usa “Importar JSON”.</div>`; return; }
  $('#menuBtn').addEventListener('click', () => $('#lateral').classList.toggle('abierto'));
  $('#btnExportar').addEventListener('click', () => descargar('proyecto-inka.json', JSON.stringify(S, null, 1)));
  $('#inImportar').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = JSON.parse(await f.text()); if (!d.formato || !d.soa) throw new Error('no es un proyecto de este sistema'); S = d; guardar(); render(); }
    catch (err) { alert('Archivo no válido: ' + err.message); }
    e.target.value = '';
  });
  $('#btnRestaurar').addEventListener('click', async () => {
    if (!confirm('Se reemplazarán los datos de este navegador por los del repositorio (data/proyecto-inka.json). ¿Continuar?')) return;
    S = await datosRepositorio(); guardar(); render();
  });
  render();
}
iniciar();
