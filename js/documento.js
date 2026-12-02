/* Generación del documento técnico en PDF (jsPDF + AutoTable) a partir de los datos del sistema. */
'use strict';

window.generarPDF = async function ({ capturas = true } = {}) {
  const { jsPDF } = window.jspdf;
  const { S, indicadores, CAT, ordenCtrl } = window.INKA;
  const k = indicadores(), v = k.v;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 16;
  const AZUL = [22, 58, 95], GRIS = [91, 102, 117];
  // Las fuentes estándar de PDF solo cubren Latin-1: se reemplazan los símbolos que no existen.
  const t = s => String(s ?? '').replace(/[→⟶]/g, '->').replace(/←/g, '<-').replace(/≥/g, '>=').replace(/≤/g, '<=')
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '...').replace(/[–—]/g, '-').replace(/✔/g, 'OK').replace(/✘/g, 'X').replace(/⚠/g, '!')
    .replace(/[^\x00-\xFF]/g, '');
  let y = M;
  const toc = [];

  function pie() {
    const n = doc.getNumberOfPages();
    for (let i = 2; i <= n; i++) {
      doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...GRIS);
      doc.text(t(`${S.meta.empresa} · Documento técnico de migración segura a AWS · v${S.meta.version}`), M, H - 8);
      doc.text(`Página ${i} de ${n}`, W - M, H - 8, { align: 'right' });
    }
  }
  function nuevaPagina() { doc.addPage(); y = M; }
  function espacio(h) { if (y + h > H - 18) nuevaPagina(); }
  function seccion(num, titulo) {
    nuevaPagina();
    toc.push([num, titulo, doc.getNumberOfPages()]);
    doc.setFillColor(...AZUL); doc.rect(0, 0, W, 22, 'F');
    doc.setTextColor(255); doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
    doc.text(t(`${num}. ${titulo}`), M, 14); y = 32; doc.setTextColor(0);
  }
  function sub(s) { espacio(14); doc.setFont('helvetica', 'bold'); doc.setFontSize(11.5); doc.setTextColor(...AZUL); doc.text(t(s), M, y); y += 6; doc.setTextColor(0); }
  function parr(s, opt = {}) {
    doc.setFont('helvetica', opt.bold ? 'bold' : 'normal'); doc.setFontSize(opt.size || 9.5);
    const lineas = doc.splitTextToSize(t(s), W - 2 * M - (opt.indent || 0));
    for (const l of lineas) { espacio(5); doc.text(l, M + (opt.indent || 0), y); y += 4.6; }
    y += opt.after ?? 1.5;
  }
  function vinetas(arr) { for (const s of arr) { espacio(5); doc.setFontSize(9.5); doc.text('•', M + 1, y); parr(s, { indent: 5, after: 0.5 }); } y += 1.5; }
  function tabla(head, body, opts = {}) {
    doc.autoTable({ startY: y, head: [head.map(t)], body: body.map(r => r.map(t)), margin: { left: M, right: M, bottom: 18 },
      styles: { fontSize: 7.8, cellPadding: 1.6, overflow: 'linebreak', valign: 'top' },
      headStyles: { fillColor: AZUL, textColor: 255, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [244, 246, 249] },
      didDrawPage: () => {}, ...opts });
    y = doc.lastAutoTable.finalY + 6;
  }
  async function imagen(ruta) {
    const r = await fetch(ruta); if (!r.ok) throw new Error(ruta);
    const b = await r.blob();
    const url = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    return { url, w: img.naturalWidth, h: img.naturalHeight };
  }

  /* 0. Portada */
  doc.setFillColor(...AZUL); doc.rect(0, 0, W, 95, 'F');
  doc.setFillColor(242, 177, 52); doc.rect(0, 95, W, 3, 'F');
  doc.setTextColor(255); doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(t(`${S.meta.asignatura} · ${S.meta.unidad}`), M, 22);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(24);
  doc.text(doc.splitTextToSize(t('Migración segura de infraestructura on premise a AWS'), W - 2 * M), M, 42);
  doc.setFontSize(13); doc.setFont('helvetica', 'normal');
  doc.text(t('Documento técnico del Sistema de Gobernanza Activa y Cumplimiento (Compliance-as-Code) · Caso Empresa INKA'), M, 74, { maxWidth: W - 2 * M });
  doc.setTextColor(0); y = 115;
  const filaPortada = (a, b) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text(t(a), M, y); doc.setFont('helvetica', 'normal');
    const l = doc.splitTextToSize(t(b), W - 2 * M - 52); doc.text(l, M + 52, y); y += 6 * l.length + 2; };
  filaPortada('Grupo', S.meta.grupo);
  filaPortada('Integrantes', S.meta.integrantes.join(', '));
  filaPortada('Fecha', S.meta.fecha);
  filaPortada('Docente', `${S.meta.docente} · Sede ${S.meta.sede}`);
  filaPortada('URL del sistema', S.meta.url_sistema);
  filaPortada('URL del repositorio', S.meta.url_repositorio);
  filaPortada('Plataforma migrada', S.meta.url_plataforma);
  filaPortada('Generado', new Date().toLocaleString('es-CL') + ' desde el sistema publicado');
  y += 4; doc.setDrawColor(221, 226, 234); doc.line(M, y, W - M, y); y += 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Contenido', M, y); y += 6;
  const yIndice = y;

  /* 1. Panel de resumen */
  seccion(1, 'Panel de resumen de cumplimiento');
  tabla(['Indicador', 'Valor', 'Detalle'], [
    ['Activos inventariados', String(k.activos), `${k.activosOnp} on premise, ${k.activosCloud} en AWS`],
    ['Hallazgos detectados', String(k.hallazgos), k.porSeveridad.map(([s, n]) => `${s}: ${n}`).join(', ')],
    ['Hallazgos remediados', `${k.remediados} (${Math.round(100 * k.remediados / k.hallazgos)} %)`, k.porVector.map(([x, n, r]) => `${x}: ${r}/${n}`).join('; ')],
    ['Controles SoA aplicables', `${k.aplicables} de ${k.total}`, `Planificado ${k.porEstado.Planificado}, Implementado ${k.porEstado.Implementado}, Verificado ${k.porEstado.Verificado}`],
    ['Cumplimiento de la SoA', `${k.pctSoA} %`, `Implementados o verificados sobre aplicables (${k.pctVerificado} % verificados)`],
    ['Pruebas automatizadas CUMPLE', `${v.pOk} de ${v.pOk + v.pNo} (${v.pctPruebas} %)`, `${v.pExc} con riesgo aceptado`],
    ['Controles verificados CUMPLE', `${v.ok.length} de ${v.conEv.length} (${v.pctControles} %)`, 'Controles con evidencia automatizada'],
    ['Avance de la migración', `${k.avance} %`, k.etapas.map(e => `${e.id} ${e.avance} %`).join(', ')],
  ], { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 52 }, 1: { cellWidth: 36 } } });
  sub('Avance por etapa');
  for (const e of k.etapas) {
    espacio(8); doc.setFontSize(9); doc.text(t(`${e.id} ${e.nombre}`), M, y);
    doc.setFillColor(238, 240, 243); doc.rect(M + 70, y - 3.2, 90, 4, 'F');
    doc.setFillColor(29, 122, 70); doc.rect(M + 70, y - 3.2, 90 * Number(e.avance) / 100, 4, 'F');
    doc.text(`${e.avance} %`, M + 165, y); y += 7;
  }

  /* 2. Alcance */
  seccion(2, 'Alcance del SGSI y objetivos de seguridad');
  parr(S.alcance.descripcion, { after: 3 });
  sub('Incluye'); vinetas(S.alcance.incluye);
  sub('Excluye'); vinetas(S.alcance.excluye);
  sub('Partes interesadas'); vinetas(S.alcance.interesados);
  sub('Objetivos de seguridad de la migración'); vinetas(S.alcance.objetivos.map((o, i) => `OBJ-${i + 1}: ${o}`));
  sub('Lineamientos de control de acceso');
  tabla(['Tema', 'Lineamiento'], S.alcance.lineamientos_acceso.map(l => [l.tema, l.texto]), { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 34 } } });

  /* 3. Inventario */
  seccion(3, 'Inventario de activos on premise y on cloud');
  for (const amb of ['On premise', 'AWS']) {
    sub(amb === 'AWS' ? 'Activos on cloud (AWS)' : 'Activos on premise');
    tabla(['ID', 'Activo', 'Tipo', 'Zona', 'Dirección IP', 'Servicio', 'Clasif.', 'Responsable'],
      S.activos.filter(a => (amb === 'AWS') === (a.ambito !== 'On premise')).map(a => [a.id, a.nombre, a.tipo, a.zona, a.ip, a.servicio, a.clasificacion, a.responsable]),
      { styles: { fontSize: 7.2, cellPadding: 1.4 }, columnStyles: { 0: { cellWidth: 11 }, 1: { fontStyle: 'bold', cellWidth: 30 }, 6: { cellWidth: 19 }, 7: { cellWidth: 25 } } });
  }

  /* 4. Auditoría */
  seccion(4, 'Auditoría técnica: hallazgos, vulnerabilidades y evidencias');
  parr('Brechas identificadas al auditar la topología on premise, el código fuente de inka-web y el script inka_db.sql, clasificadas según los vectores de riesgo de Empresa INKA. Cada hallazgo incluye evidencia técnica reproducible y su vínculo con la SoA.', { after: 3 });
  tabla(['Código', 'Hallazgo', 'Vector', 'Sev.', 'Activos', 'Controles SoA', 'Estado'],
    S.hallazgos.map(h => [h.id, h.titulo, h.vector, h.severidad, h.activo, h.controles.map(c => 'A.' + c).join(', '), h.estado]),
    { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 14 } } });
  for (const h of S.hallazgos) {
    espacio(30); sub(`${h.id} · ${h.titulo}`);
    tabla(['Campo', 'Detalle'], [['Vector / severidad', `${h.vector} · ${h.severidad}`], ['Amenaza / vulnerabilidad', h.descripcion], ['Evidencia reproducible', h.evidencia],
      ['Remediación', h.remediacion], ['Evidencia de cierre', h.evidencia_cierre], ['Controles SoA', h.controles.map(c => `A.${c} ${CAT.get(c)?.nombre || ''}`).join('; ')], ['Estado', h.estado]],
      { showHead: 'never', columnStyles: { 0: { fontStyle: 'bold', cellWidth: 42 } } });
  }

  /* 5. Matriz */
  seccion(5, 'Matriz de Responsabilidad Compartida (AWS vs. Empresa INKA)');
  parr('AWS es responsable de la seguridad DE la nube (seguridad física, hipervisor, infraestructura global). Empresa INKA es responsable de la seguridad EN la nube (IAM, Security Groups, sistema operativo, base de datos, cifrado y aplicación).', { after: 3 });
  tabla(['Capa', 'Control', 'Responsable', 'AWS', 'Empresa INKA'], S.matriz.map(m => [m.capa, m.control, m.responsable, m.aws, m.inka]),
    { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 28 }, 2: { cellWidth: 22 } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 2) d.cell.styles.textColor = d.cell.raw === 'AWS' ? [29, 122, 70] : d.cell.raw === 'Compartido' ? [154, 98, 0] : AZUL; } });

  /* 6. SoA */
  seccion(6, 'Declaración de Aplicabilidad (SoA - ISO/IEC 27001:2022)');
  parr(`Catálogo completo del Anexo A (93 controles). Aplicables: ${k.aplicables}; no aplicables: ${k.total - k.aplicables}. Estados: Planificado ${k.porEstado.Planificado}, Implementado ${k.porEstado.Implementado}, Verificado ${k.porEstado.Verificado}. Cumplimiento: ${k.pctSoA} %.`, { after: 3 });
  const ev = new Map(v.controles.map(c => [c.id, c.estado]));
  tabla(['Control', 'Nombre', 'Aplica', 'Estado', 'Justificación', 'Hallazgos', 'Verificación'],
    S.soa.map(s => ['A.' + s.id, CAT.get(s.id)?.nombre, s.aplicable ? 'Sí' : 'No', s.aplicable ? s.estado : '-', s.justificacion, s.hallazgos.join(', '), s.aplicable ? (ev.get(s.id) || '') : '']),
    { styles: { fontSize: 6.8, cellPadding: 1.2 }, columnStyles: { 0: { cellWidth: 12, fontStyle: 'bold' }, 1: { cellWidth: 38 }, 2: { cellWidth: 10 }, 3: { cellWidth: 18 }, 5: { cellWidth: 17 }, 6: { cellWidth: 20 } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 6) d.cell.styles.textColor = String(d.cell.raw).startsWith('NO') ? [180, 35, 24] : String(d.cell.raw).startsWith('CUMPLE') ? [29, 122, 70] : GRIS; } });

  /* 7. Migración */
  seccion(7, 'Plan de migración, arquitectura AWS y evidencias');
  sub('Plan de migración por etapas');
  tabla(['Etapa', 'Nombre', 'Descripción', 'Avance', 'Estado'], k.etapas.map(e => [e.id, e.nombre, e.descripcion, e.avance + ' %', e.estado]), { columnStyles: { 0: { cellWidth: 12 }, 1: { fontStyle: 'bold', cellWidth: 34 } } });
  sub('Arquitectura destino en AWS');
  try {
    espacio(78); const x0 = M, y0 = y, ww = W - 2 * M;
    doc.setDrawColor(242, 177, 52); doc.setLineWidth(0.6); doc.roundedRect(x0, y0, ww, 70, 2, 2);
    doc.setFontSize(8); doc.setFont('helvetica', 'bold'); doc.text('AWS us-east-1 · VPC inka-vpc 10.0.0.0/16 · us-east-1a', x0 + 3, y0 + 5);
    doc.setLineWidth(0.3);
    doc.setDrawColor(29, 122, 70); doc.roundedRect(x0 + 3, y0 + 8, ww / 2 - 6, 40, 2, 2); doc.text('Subred pública 10.0.1.0/24', x0 + 6, y0 + 13);
    doc.setDrawColor(180, 35, 24); doc.roundedRect(x0 + ww / 2 + 3, y0 + 8, ww / 2 - 6, 40, 2, 2); doc.text('Subred privada 10.0.2.0/24 (sin ruta a Internet)', x0 + ww / 2 + 6, y0 + 13);
    doc.setFont('helvetica', 'normal'); doc.setDrawColor(36, 87, 140);
    doc.roundedRect(x0 + 18, y0 + 20, 52, 22, 1.5, 1.5); doc.text(['EC2 inka-web', 'Apache + PHP 8.3 (HTTPS)', '10.0.1.101 · EIP 100.25.68.47', 'inka-sg-web: 80/443, 22 /32'], x0 + 20, y0 + 25);
    doc.roundedRect(x0 + ww / 2 + 18, y0 + 20, 52, 22, 1.5, 1.5); doc.text(['EC2 inka-db', 'MariaDB 10.11 · inka_db', '10.0.2.10 · sin IP pública', 'inka-sg-db: 3306/22 <- sg-web'], x0 + ww / 2 + 20, y0 + 25);
    doc.setDrawColor(91, 102, 117); doc.line(x0 + 70, y0 + 31, x0 + ww / 2 + 18, y0 + 31); doc.text('3306', x0 + ww / 2 - 5, y0 + 29);
    const cajas = [['Internet', 'clientes HTTPS'], ['inka-igw', 'Internet Gateway'], ['Parameter Store', '/inka/db/password'], ['CloudTrail', 'inka-trail -> S3'], ['EBS cifrado KMS', 'endpoint S3 · Budgets']];
    const cw = (ww - 6 - 4 * 3) / 5;
    cajas.forEach((c, i) => { const cx = x0 + 3 + i * (cw + 3); doc.roundedRect(cx, y0 + 53, cw, 13, 1.5, 1.5); doc.setFont('helvetica', 'bold'); doc.text(c[0], cx + 2, y0 + 58); doc.setFont('helvetica', 'normal'); doc.text(c[1], cx + 2, y0 + 63); });
    y = y0 + 76;
  } catch (e) { console.warn(e); }
  parr(S.migracion.arquitectura, { after: 3 });
  sub('Registro de evidencias de implementación');
  tabla(['Etapa', 'Servicio', 'Recurso', 'Detalle', 'Captura'], S.migracion.evidencias.map(e => [e.etapa, e.servicio, e.recurso, e.detalle, (e.captura || '').split('/').pop()]),
    { columnStyles: { 0: { cellWidth: 12 }, 2: { fontStyle: 'bold', cellWidth: 38 } } });
  if (capturas) {
    sub('Capturas de evidencia');
    for (const e of S.migracion.evidencias.filter(x => x.captura)) {
      try {
        const im = await imagen(e.captura);
        let w = W - 2 * M, h = w * im.h / im.w; if (h > 110) { h = 110; w = h * im.w / im.h; }
        espacio(h + 10);
        doc.setFontSize(8.5); doc.setFont('helvetica', 'bold'); doc.text(t(`${e.etapa} · ${e.servicio} · ${e.recurso}`), M, y); y += 2;
        doc.addImage(im.url, 'PNG', M, y, w, h, undefined, 'FAST'); y += h + 3;
        doc.setFont('helvetica', 'normal'); parr(e.detalle, { size: 8, after: 4 });
      } catch (err) { parr(`(No se pudo cargar la captura ${e.captura})`, { size: 8 }); }
    }
  }

  /* 8. Verificación */
  seccion(8, 'Verificación activa (Compliance-as-Code)');
  parr(`Resultados JSON cargados: ${S.verificacion.resultados.map(r => `${r.archivo} (${r.datos.sistema}, ${r.datos.fecha})`).join('; ') || 'ninguno'}. Pruebas CUMPLE: ${v.pOk} de ${v.pOk + v.pNo} (${v.pctPruebas} %). Controles de la SoA con evidencia que CUMPLEN: ${v.ok.length} de ${v.conEv.length} (${v.pctControles} %).`, { after: 3 });
  sub('Cumplimiento por control de la SoA');
  tabla(['Control', 'Resultado', 'Pruebas'], v.controles.filter(c => c.estado !== 'SIN EVIDENCIA').sort((a, b) => ordenCtrl(a.id, b.id))
    .map(c => [`A.${c.id} ${c.nombre}`, c.estado, c.pruebas.map(p => `${p.id} ${p.resultado === 'CUMPLE' ? 'OK' : p.excepcion ? '(excepción)' : 'FALLA'}`).join(', ')]),
    { columnStyles: { 0: { cellWidth: 62, fontStyle: 'bold' }, 1: { cellWidth: 32 } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 1) d.cell.styles.textColor = String(d.cell.raw).startsWith('NO') ? [180, 35, 24] : d.cell.raw === 'CUMPLE' ? [29, 122, 70] : [154, 98, 0]; } });
  sub('Detalle de pruebas automatizadas');
  tabla(['Prueba', 'Hallazgo', 'Descripción', 'Esperado', 'Obtenido', 'Resultado'], v.pruebas.map(p => [p.id, p.hallazgo, p.descripcion, p.esperado, p.obtenido, p.excepcion ? 'NO CUMPLE (excepción)' : p.resultado]),
    { styles: { fontSize: 7, cellPadding: 1.3 }, columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 14 } },
      didParseCell: d => { if (d.section === 'body' && d.column.index === 5) d.cell.styles.textColor = d.cell.raw === 'CUMPLE' ? [29, 122, 70] : [180, 35, 24]; } });
  if (S.verificacion.excepciones.length) { sub('Excepciones y riesgo aceptado'); tabla(['Prueba', 'Control', 'Justificación', 'Aprobado por', 'Vigencia'], S.verificacion.excepciones.map(e => [e.prueba, 'A.' + e.control, e.justificacion, e.aprobado_por, e.vigencia])); }
  if (S.verificacion.pruebas_manuales.length) { sub('Pruebas manuales (Nmap, nc, extremo a extremo)'); tabla(['ID', 'Hallazgo', 'Prueba', 'Resultado', 'Estado'], S.verificacion.pruebas_manuales.map(p => [p.id, p.hallazgo, p.prueba, p.resultado, p.estado])); }

  /* 9. Política */
  const g = S.politica.general;
  seccion(9, 'Política de seguridad de la información');
  sub(`${g.nombre} (${g.codigo}, v${g.version})`);
  parr('Aprobación: ' + g.aprobacion, { after: 3 });
  sub('9.1 Objetivo'); parr(g.objetivo);
  sub('9.2 Alcance'); parr(g.alcance);
  sub('9.3 Roles y responsabilidades'); tabla(['Rol', 'Responsabilidad'], g.roles.map(r => [r.rol, r.responsabilidad]), { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } } });
  sub('9.4 Marco normativo'); tabla(['Norma', 'Aplicación'], g.marco_normativo.map(r => [r.norma, r.uso]), { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } } });
  sub('9.5 Lineamientos (NIST CSF 2.0)'); tabla(['Función', 'Lineamiento', 'Hallazgos', 'Controles SoA'], g.lineamientos.map(l => [l.funcion, l.texto, l.hallazgos.join(', '), l.controles.map(c => 'A.' + c).join(', ')]), { columnStyles: { 0: { fontStyle: 'bold', cellWidth: 28 } } });
  sub('9.6 Sanciones'); parr(g.sanciones);
  sub('9.7 Ciclo de revisión'); parr(g.revision);
  S.politica.especificas.forEach((e, i) => {
    espacio(40); sub(`9.${8 + i} ${e.nombre} (${e.codigo})`);
    parr('Objetivo: ' + e.objetivo); parr('Alcance: ' + e.alcance, { after: 3 });
    tabla(['N°', 'Lineamiento', 'Hallazgos', 'Controles SoA'], e.lineamientos.map((l, j) => [String(j + 1), l.texto, l.hallazgos.join(', ') || '-', l.controles.map(c => 'A.' + c).join(', ')]), { columnStyles: { 0: { cellWidth: 9 } } });
  });

  /* Índice en la portada */
  doc.setPage(1); y = yIndice; doc.setFontSize(9.5);
  for (const [n, titulo, pag] of toc) { doc.setFont('helvetica', 'normal'); doc.text(t(`${n}. ${titulo}`), M, y); doc.text(String(pag), W - M, y, { align: 'right' }); y += 5.4; }
  pie();
  const nombre = `documento-tecnico-inka-${S.meta.fecha || 'proyecto'}.pdf`;
  doc.save(nombre);
  return doc;
};
