import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  collection,
  deleteField,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { usePedidos } from '../context/PedidosContext';
import {
  OperationType,
  crearCuentaAuthDesdeAdmin,
  db,
  esUsuarioValido,
  handleFirestoreError,
  normalizarNombreUsuario,
  usuarioAEmailFicticio,
} from '../firebase';
import { normalizarNombrePersona } from '../services/sincronizacion';
import { PanelDiagnosticoPermisos } from '../components/PanelDiagnosticoPermisos';
import { RolUsuario, UserProfile } from '../types/pedido';

const FIRESTORE_RULES_TEXTO = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // Red de seguridad global: denegar todo por defecto
    match /{document=**} {
      allow read, write: if false;
    }

    // --- Primitivas globales ---
    function incoming() {
      return request.resource.data;
    }

    function existing() {
      return resource.data;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isValidId(id) {
      return id is string && id.size() >= 1 && id.size() <= 128 && id.matches('^[a-zA-Z0-9_-]+$');
    }

    function isOwner(userId) {
      return isSignedIn() && request.auth.uid == userId;
    }

    function currentUserDoc() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid));
    }

    function currentUserData() {
      return currentUserDoc().data;
    }

    function isActiveUser() {
      return isSignedIn() && currentUserDoc() != null && currentUserData().activo == true;
    }

    function isAdmin() {
      return isActiveUser() && currentUserData().rol == 'admin';
    }

    function hasOperadorOrAdminRole() {
      return isActiveUser() && (currentUserData().rol == 'admin' || currentUserData().rol == 'operador');
    }

    function isNacex() {
      return isActiveUser() && currentUserData().rol == 'nacex';
    }

    function isPersonaEnvio() {
      return isActiveUser() && currentUserData().rol == 'persona_envio';
    }

    function envioNoEntregado(envioId) {
      return get(/databases/$(database)/documents/envios/$(envioId)) != null
        && get(/databases/$(database)/documents/envios/$(envioId)).data.estado != 'Entregado';
    }

    function normalizePersonaRule(s) {
      return s.trim().lower()
        .replace('[áàäâã]', 'a')
        .replace('[éèëê]', 'e')
        .replace('[íìïî]', 'i')
        .replace('[óòöôõ]', 'o')
        .replace('[úùüû]', 'u')
        .replace('ñ', 'n')
        .replace('ç', 'c')
        .replace('\\\\s+', ' ');
    }

    function matchesCurrentPersonaClave(data) {
      return 'personaClave' in data
        && data.personaClave is string
        && data.personaClave.size() >= 1
        && (
          ('personaClave' in currentUserData()
            && currentUserData().personaClave is string
            && currentUserData().personaClave.size() >= 1
            && data.personaClave == currentUserData().personaClave) ||
          (!('personaClave' in currentUserData())
            && 'personaEnvio' in currentUserData()
            && currentUserData().personaEnvio is string
            && currentUserData().personaEnvio.size() >= 1
            && data.personaClave == normalizePersonaRule(currentUserData().personaEnvio))
        );
    }

    // --- Validación de UserProfile ---
    function isValidUserProfile(data, targetUid) {
      return data.keys().hasAll(['uid', 'usuario', 'email', 'nombre', 'rol', 'activo', 'creadoEn', 'actualizadoEn'])
        && data.keys().hasOnly(['uid', 'usuario', 'email', 'nombre', 'rol', 'activo', 'personaEnvio', 'personaClave', 'creadoEn', 'actualizadoEn'])
        && data.uid is string && data.uid == targetUid && isValidId(data.uid)
        && data.usuario is string && data.usuario.size() >= 2 && data.usuario.size() <= 64
        && data.usuario.matches('^[a-zA-Z0-9._-]+$')
        && data.email is string && data.email.size() >= 5 && data.email.size() <= 160
        && data.nombre is string && data.nombre.size() >= 1 && data.nombre.size() <= 120
        && data.rol is string && data.rol in ['admin', 'operador', 'nacex', 'persona_envio']
        && (!('personaEnvio' in data) || (data.personaEnvio is string && data.personaEnvio.size() <= 120))
        && (!('personaClave' in data) || (data.personaClave is string && data.personaClave.size() <= 120))
        && (data.rol != 'persona_envio' || (
          'personaEnvio' in data && data.personaEnvio is string && data.personaEnvio.size() >= 1 && data.personaEnvio.size() <= 120
          && 'personaClave' in data && data.personaClave is string && data.personaClave.size() >= 1 && data.personaClave.size() <= 120
        ))
        && data.activo is bool
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de Destinatario y Pedido ---
    function isValidDestinatario(dest) {
      return dest is map
        && dest.keys().hasAll(['nombre', 'apellidos', 'email', 'telefono', 'direccion', 'codigoPostal', 'ciudad', 'pais'])
        && dest.keys().hasOnly(['nombre', 'apellidos', 'email', 'telefono', 'direccion', 'codigoPostal', 'ciudad', 'pais'])
        && dest.nombre is string && dest.nombre.size() <= 120
        && dest.apellidos is string && dest.apellidos.size() <= 160
        && dest.email is string && dest.email.size() <= 160
        && dest.telefono is string && dest.telefono.size() <= 40
        && dest.direccion is string && dest.direccion.size() <= 240
        && dest.codigoPostal is string && dest.codigoPostal.size() <= 20
        && dest.ciudad is string && dest.ciudad.size() <= 120
        && dest.pais is string && dest.pais.size() >= 2 && dest.pais.size() <= 3;
    }

    function isValidLineaPedido(linea) {
      return linea is map
        && linea.keys().hasAll(['id', 'producto', 'cantidad'])
        && linea.keys().hasOnly([
          'id', 'producto', 'cantidad', 'numeroBultoPedido', 'envioId',
          'entregado', 'entregadoEn'
        ])
        && linea.id is string && linea.id.size() >= 1 && linea.id.size() <= 64
        && linea.producto is string && linea.producto.size() <= 240
        && linea.cantidad is number && linea.cantidad >= 1
        && (!('numeroBultoPedido' in linea) || (linea.numeroBultoPedido is int && linea.numeroBultoPedido >= 1))
        && (!('envioId' in linea) || (linea.envioId is int && linea.envioId > 0))
        && (!('entregado' in linea) || linea.entregado is bool)
        && (!('entregadoEn' in linea) || linea.entregadoEn is timestamp);
    }

    function isValidImputacionEnvio(imp) {
      return imp is map
        && imp.keys().hasAll(['envioId', 'envioReferencia', 'persona', 'importe', 'fecha', 'estado', 'bultos'])
        && imp.keys().hasOnly(['envioId', 'envioReferencia', 'persona', 'importe', 'fecha', 'estado', 'bultos'])
        && imp.envioId is int && imp.envioId > 0
        && imp.envioReferencia is string && imp.envioReferencia.size() <= 32
        && imp.persona is string && imp.persona.size() <= 120
        && imp.importe is number && imp.importe >= 0
        && imp.fecha is string && imp.fecha.size() <= 20
        && imp.estado is string && imp.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && imp.bultos is list && imp.bultos.size() <= 100
        && (imp.bultos.size() == 0 || imp.bultos[0] is map);
    }

    function isValidImputacionManual(imp) {
      return imp is map
        && imp.keys().hasAll(['id', 'persona', 'importe'])
        && imp.keys().hasOnly(['id', 'persona', 'importe', 'concepto'])
        && imp.id is string && imp.id.size() >= 1 && imp.id.size() <= 64
        && imp.persona is string && imp.persona.size() <= 120
        && imp.importe is number && imp.importe >= 0
        && (!('concepto' in imp) || (imp.concepto is string && imp.concepto.size() <= 160));
    }

    function isValidPedido(data) {
      return data.keys().hasAll([
          'id', 'referencia', 'estado', 'notas', 'destinatario',
          'lineas', 'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'id', 'referencia', 'fecha', 'importeTotal', 'personaEnvio',
          'imputacionesEnvio', 'imputacionesManuales', 'estado',
          'transportista', 'numeroSeguimiento', 'notas', 'destinatario',
          'lineas', 'historialEstados', 'historialTraslados', 'avisosImportacion',
          'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.id is int && data.id > 0
        && data.referencia is string && data.referencia.size() >= 1 && data.referencia.size() <= 32 && data.referencia.matches('^[A-Z0-9_\\\\-]+$')
        && (!('fecha' in data) || (data.fecha is string && data.fecha.size() <= 20))
        && (!('importeTotal' in data) || (data.importeTotal is number && data.importeTotal >= 0))
        && (!('personaEnvio' in data) || (data.personaEnvio is string && data.personaEnvio.size() <= 120))
        && (!('imputacionesEnvio' in data) || (
          data.imputacionesEnvio is list && data.imputacionesEnvio.size() <= 50
          && (data.imputacionesEnvio.size() == 0 || isValidImputacionEnvio(data.imputacionesEnvio[0]))
        ))
        && (!('imputacionesManuales' in data) || (
          data.imputacionesManuales is list && data.imputacionesManuales.size() <= 20
          && (data.imputacionesManuales.size() == 0 || isValidImputacionManual(data.imputacionesManuales[0]))
        ))
        && data.estado is string && data.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && (!('transportista' in data) || (data.transportista is string && data.transportista.size() <= 80))
        && (!('numeroSeguimiento' in data) || (data.numeroSeguimiento is string && data.numeroSeguimiento.size() <= 100))
        && data.notas is string && data.notas.size() <= 1000
        && isValidDestinatario(data.destinatario)
        && data.lineas is list && data.lineas.size() <= 50
        && (data.lineas.size() == 0 || isValidLineaPedido(data.lineas[0]))
        && data.historialEstados is list && data.historialEstados.size() >= 1 && data.historialEstados.size() <= 50
        && data.historialEstados[0] is map
        && (!('historialTraslados' in data) || (
          data.historialTraslados is list && data.historialTraslados.size() <= 50
          && (data.historialTraslados.size() == 0 || data.historialTraslados[0] is map)
        ))
        && (!('avisosImportacion' in data) || (
          data.avisosImportacion is list && data.avisosImportacion.size() <= 10
          && (data.avisosImportacion.size() == 0 || data.avisosImportacion[0] is string)
        ))
        && data.creadoPor is string && data.creadoPor.size() >= 1 && data.creadoPor.size() <= 128
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de Envio ---
    function isValidBultoEnvio(bulto) {
      return bulto is map
        && bulto.keys().hasAll(['numeroBulto', 'pedidoId', 'pedidoReferencia', 'producto', 'cantidad'])
        && bulto.keys().hasOnly([
          'numeroBulto', 'pedidoId', 'pedidoReferencia', 'producto', 'cantidad',
          'lineaId', 'numeroBultoPedido', 'totalBultosPedido', 'importe', 'personaEnvio',
          'entregado', 'entregadoEn',
          'entregadoANacex', 'entregadoANacexEn', 'entregadoANacexPor', 'entregadoANacexUid',
          'registradoPor'
        ])
        && bulto.numeroBulto is int && bulto.numeroBulto > 0
        && bulto.pedidoId is int && bulto.pedidoId > 0
        && bulto.pedidoReferencia is string && bulto.pedidoReferencia.size() >= 1 && bulto.pedidoReferencia.size() <= 32
        && bulto.producto is string && bulto.producto.size() <= 240
        && bulto.cantidad is number && bulto.cantidad >= 1
        && (!('lineaId' in bulto) || (bulto.lineaId is string && bulto.lineaId.size() <= 64))
        && (!('numeroBultoPedido' in bulto) || (bulto.numeroBultoPedido is int && bulto.numeroBultoPedido >= 1))
        && (!('totalBultosPedido' in bulto) || (bulto.totalBultosPedido is int && bulto.totalBultosPedido >= 1))
        && (!('importe' in bulto) || (bulto.importe is number && bulto.importe >= 0))
        && (!('personaEnvio' in bulto) || (bulto.personaEnvio is string && bulto.personaEnvio.size() <= 120))
        && (!('entregado' in bulto) || bulto.entregado is bool)
        && (!('entregadoEn' in bulto) || bulto.entregadoEn is timestamp)
        && (!('entregadoANacex' in bulto) || bulto.entregadoANacex is bool)
        && (!('entregadoANacexEn' in bulto) || bulto.entregadoANacexEn is timestamp)
        && (!('entregadoANacexPor' in bulto) || (bulto.entregadoANacexPor is string && bulto.entregadoANacexPor.size() <= 120))
        && (!('entregadoANacexUid' in bulto) || (bulto.entregadoANacexUid is string && bulto.entregadoANacexUid.size() <= 128))
        && (!('registradoPor' in bulto) || (bulto.registradoPor is string && bulto.registradoPor.size() <= 120));
    }

    function isValidFaltantePedidoEnvio(faltante) {
      return faltante is map
        && faltante.keys().hasAll(['producto', 'envioId'])
        && faltante.keys().hasOnly(['producto', 'envioId'])
        && faltante.producto is string && faltante.producto.size() <= 240
        && (faltante.envioId == null || (faltante.envioId is int && faltante.envioId > 0));
    }

    function isValidResumenPedidoEnvio(resumen) {
      return resumen is map
        && resumen.keys().hasAll(['pedidoId', 'pedidoReferencia', 'total', 'enEsteEnvio', 'faltan', 'faltantes'])
        && resumen.keys().hasOnly(['pedidoId', 'pedidoReferencia', 'total', 'enEsteEnvio', 'faltan', 'faltantes', 'completo'])
        && resumen.pedidoId is int && resumen.pedidoId > 0
        && resumen.pedidoReferencia is string && resumen.pedidoReferencia.size() >= 1 && resumen.pedidoReferencia.size() <= 32
        && resumen.total is int && resumen.total >= 0
        && resumen.enEsteEnvio is int && resumen.enEsteEnvio >= 0
        && resumen.faltan is int && resumen.faltan >= 0
        && resumen.faltantes is list && resumen.faltantes.size() <= 50
        && (resumen.faltantes.size() == 0 || isValidFaltantePedidoEnvio(resumen.faltantes[0]))
        && (!('completo' in resumen) || resumen.completo is bool);
    }

    function isValidEnvio(data) {
      return data.keys().hasAll([
          'id', 'referencia', 'fecha', 'importe', 'personaEnvio',
          'estado', 'bultos', 'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'id', 'referencia', 'fecha', 'importe', 'personaEnvio', 'personasEnvio',
          'estado', 'bultos', 'resumenPedidos', 'calcularImporteDesdeBultos',
          'historialEstados', 'creadoPor', 'creadoEn', 'actualizadoEn'
        ])
        && data.id is int && data.id > 0
        && data.referencia is string && data.referencia.size() >= 1 && data.referencia.size() <= 32 && data.referencia.matches('^[A-Z0-9_\\\\-]+$')
        && data.fecha is string && data.fecha.size() >= 8 && data.fecha.size() <= 20
        && data.importe is number && data.importe >= 0
        && data.personaEnvio is string && data.personaEnvio.size() <= 120
        && (!('personasEnvio' in data) || (
          data.personasEnvio is list && data.personasEnvio.size() <= 20
          && (data.personasEnvio.size() == 0 || (data.personasEnvio[0] is string && data.personasEnvio[0].size() <= 120))
        ))
        && data.estado is string && data.estado in ['Pendiente', 'Preparado', 'Enviado', 'Entregado', 'Incidencia']
        && data.bultos is list && data.bultos.size() <= 100
        && (data.bultos.size() == 0 || isValidBultoEnvio(data.bultos[0]))
        && (!('resumenPedidos' in data) || (
          data.resumenPedidos is list && data.resumenPedidos.size() <= 100
          && (data.resumenPedidos.size() == 0 || isValidResumenPedidoEnvio(data.resumenPedidos[0]))
        ))
        && (!('calcularImporteDesdeBultos' in data) || data.calcularImporteDesdeBultos is bool)
        && data.historialEstados is list && data.historialEstados.size() >= 1 && data.historialEstados.size() <= 50
        && data.historialEstados[0] is map
        && data.creadoPor is string && data.creadoPor.size() >= 1 && data.creadoPor.size() <= 128
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de EntregaNacex (sin PII destinatario ni importes) ---
    function isValidBultoEntregaNacex(bulto) {
      return bulto is map
        && bulto.keys().hasAll(['numeroBultoPedido', 'totalBultosPedido', 'producto', 'cantidad'])
        && bulto.keys().hasOnly(['numeroBultoPedido', 'totalBultosPedido', 'producto', 'cantidad'])
        && bulto.numeroBultoPedido is int && bulto.numeroBultoPedido >= 1
        && bulto.totalBultosPedido is int && bulto.totalBultosPedido >= 1
        && bulto.producto is string && bulto.producto.size() <= 240
        && bulto.cantidad is number && bulto.cantidad >= 1;
    }

    function isValidEntregaNacex(data) {
      return data.keys().hasAll([
          'envioId', 'envioReferencia', 'personaEnvio', 'personaClave',
          'pedidoId', 'pedidoReferencia', 'bultos', 'estado',
          'modificadoTrasEntrega', 'creadoEn', 'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'envioId', 'envioReferencia', 'personaEnvio', 'personaClave',
          'pedidoId', 'pedidoReferencia', 'bultos', 'estado', 'modificadoTrasEntrega',
          'entregadoANacexEn', 'entregadoANacexPor', 'entregadoANacexUid',
          'registradoPor', 'envioEliminado', 'creadoEn', 'actualizadoEn'
        ])
        && data.envioId is int && data.envioId > 0
        && data.envioReferencia is string && data.envioReferencia.size() >= 1 && data.envioReferencia.size() <= 32
        && data.personaEnvio is string && data.personaEnvio.size() >= 1 && data.personaEnvio.size() <= 120
        && data.personaClave is string && data.personaClave.size() >= 1 && data.personaClave.size() <= 120
        && data.pedidoId is int && data.pedidoId > 0
        && data.pedidoReferencia is string && data.pedidoReferencia.size() >= 1 && data.pedidoReferencia.size() <= 32
        && data.bultos is list && data.bultos.size() >= 1 && data.bultos.size() <= 50
        && isValidBultoEntregaNacex(data.bultos[0])
        && data.estado is string && data.estado in ['Pendiente', 'Entregado', 'Anulado']
        && data.modificadoTrasEntrega is bool
        && (!('entregadoANacexEn' in data) || data.entregadoANacexEn is timestamp)
        && (!('entregadoANacexPor' in data) || (data.entregadoANacexPor is string && data.entregadoANacexPor.size() <= 120))
        && (!('entregadoANacexUid' in data) || (data.entregadoANacexUid is string && data.entregadoANacexUid.size() <= 128))
        && (!('registradoPor' in data) || (data.registradoPor is string && data.registradoPor.size() <= 120))
        && (!('envioEliminado' in data) || data.envioEliminado is bool)
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp;
    }

    // --- Validación de ConfigTicket y TicketEnvio ---
    function isValidConfigTicket(data) {
      return data.keys().hasAll([
          'empresaNombre', 'empresaNrt', 'empresaDireccion', 'empresaCp',
          'empresaPais', 'empresaTelefono', 'pdv', 'serie', 'tiposIgi',
          'preciosConIgi', 'reglaRedondeo', 'mostrarDesgloseIgi',
          'anchoPapelDefecto', 'anchoImprimible80', 'anchoImprimible58',
          'mostrarOP', 'mostrarPedidoEnLinea', 'mostrarDocumentoNoFiscal',
          'textoDocumentoNoFiscal', 'mostrarEtiquetaCopia', 'textoCopia', 'textoPie',
          'actualizadoEn'
        ])
        && data.keys().hasOnly([
          'empresaNombre', 'empresaNrt', 'empresaDireccion', 'empresaCp',
          'empresaPais', 'empresaTelefono', 'pdv', 'serie', 'tiposIgi',
          'preciosConIgi', 'reglaRedondeo', 'mostrarDesgloseIgi',
          'anchoPapelDefecto', 'anchoImprimible80', 'anchoImprimible58',
          'mostrarOP', 'mostrarPedidoEnLinea', 'mostrarDocumentoNoFiscal',
          'textoDocumentoNoFiscal', 'mostrarEtiquetaCopia', 'textoCopia', 'textoPie',
          'logoDataUrl', 'actualizadoPor', 'actualizadoEn'
        ])
        && data.empresaNombre is string && data.empresaNombre.size() >= 1 && data.empresaNombre.size() <= 160
        && data.empresaNrt is string && data.empresaNrt.size() <= 40
        && data.empresaDireccion is string && data.empresaDireccion.size() <= 160
        && data.empresaCp is string && data.empresaCp.size() <= 24
        && data.empresaPais is string && data.empresaPais.size() <= 80
        && data.empresaTelefono is string && data.empresaTelefono.size() <= 40
        && data.pdv is string && data.pdv.size() <= 120
        && data.serie is string && data.serie.size() >= 1 && data.serie.size() <= 16 && data.serie.matches('^[A-Z0-9_-]+$')
        && data.tiposIgi is list && data.tiposIgi.size() >= 1 && data.tiposIgi.size() <= 10
        && data.tiposIgi[0] is number && data.tiposIgi[0] >= 0 && data.tiposIgi[0] <= 100
        && data.preciosConIgi is bool
        && data.reglaRedondeo is string && data.reglaRedondeo in ['0.10', '0.05', '1.00', 'ninguno']
        && data.mostrarDesgloseIgi is bool
        && data.anchoPapelDefecto is int && data.anchoPapelDefecto in [80, 58]
        && data.anchoImprimible80 is number && data.anchoImprimible80 >= 40 && data.anchoImprimible80 <= 80
        && data.anchoImprimible58 is number && data.anchoImprimible58 >= 30 && data.anchoImprimible58 <= 58
        && data.mostrarOP is bool
        && data.mostrarPedidoEnLinea is bool
        && data.mostrarDocumentoNoFiscal is bool
        && data.textoDocumentoNoFiscal is string && data.textoDocumentoNoFiscal.size() <= 120
        && data.mostrarEtiquetaCopia is bool
        && data.textoCopia is string && data.textoCopia.size() >= 1 && data.textoCopia.size() <= 80
        && data.textoPie is string && data.textoPie.size() <= 120
        && (!('logoDataUrl' in data) || (data.logoDataUrl is string && data.logoDataUrl.size() >= 11 && data.logoDataUrl.size() <= 165000 && data.logoDataUrl.matches('^data:image/.*')))
        && (!('actualizadoPor' in data) || (data.actualizadoPor is string && data.actualizadoPor.size() <= 120))
        && data.actualizadoEn is timestamp;
    }

    function isValidLineaTicket(linea) {
      return linea is map
        && linea.keys().hasAll(['descripcion', 'unidades', 'precioCent', 'descuento', 'tipoIgi', 'importeCent', 'manual'])
        && linea.keys().hasOnly([
          'descripcion', 'pedidoId', 'numeroBultoPedido', 'totalBultosPedido',
          'unidades', 'precioCent', 'descuento', 'tipoIgi', 'importeCent', 'manual'
        ])
        && linea.descripcion is string && linea.descripcion.size() >= 1 && linea.descripcion.size() <= 200
        && linea.unidades is number && linea.unidades > 0
        && linea.precioCent is int && linea.precioCent >= 0
        && linea.descuento is number && linea.descuento >= 0 && linea.descuento <= 100
        && linea.tipoIgi is number && linea.tipoIgi >= 0 && linea.tipoIgi <= 100
        && linea.importeCent is int && linea.importeCent >= 0
        && linea.manual is bool
        && (!('pedidoId' in linea) || (linea.pedidoId is int && linea.pedidoId > 0))
        && (!('numeroBultoPedido' in linea) || (linea.numeroBultoPedido is int && linea.numeroBultoPedido >= 1))
        && (!('totalBultosPedido' in linea) || (linea.totalBultosPedido is int && linea.totalBultosPedido >= 1));
    }

    function isValidDesgloseIgiTicket(g) {
      return g is map
        && g.keys().hasAll(['tipoIgi', 'baseCent', 'cuotaCent'])
        && g.keys().hasOnly(['tipoIgi', 'baseCent', 'cuotaCent'])
        && g.tipoIgi is number && g.tipoIgi >= 0 && g.tipoIgi <= 100
        && g.baseCent is int && g.baseCent >= 0
        && g.cuotaCent is int && g.cuotaCent >= 0;
    }

    function isValidImpresionTicket(imp) {
      return imp is map
        && imp.keys().hasAll(['fecha', 'usuario', 'anchoPapel', 'copia'])
        && imp.keys().hasOnly(['fecha', 'usuario', 'anchoPapel', 'copia'])
        && imp.fecha is timestamp
        && imp.usuario is string && imp.usuario.size() >= 1 && imp.usuario.size() <= 120
        && imp.anchoPapel is int && imp.anchoPapel in [80, 58]
        && imp.copia is bool;
    }

    function isValidTicketEnvio(data) {
      return data.keys().hasAll([
          'envioId', 'envioReferencia', 'numero', 'serie', 'anio', 'correlativo',
          'fecha', 'lineas', 'formaPago', 'anchoPapel',
          'preciosConIgi', 'reglaRedondeo',
          'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
          'totalCent', 'desgloseIgi',
          'atendidoPor', 'creadoPor', 'creadoEn', 'actualizadoEn', 'impresiones'
        ])
        && data.keys().hasOnly([
          'envioId', 'envioReferencia', 'numero', 'serie', 'anio', 'correlativo',
          'fecha', 'lineas', 'formaPago', 'anchoPapel',
          'preciosConIgi', 'reglaRedondeo',
          'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
          'totalCent', 'desgloseIgi',
          'atendidoPor', 'creadoPor', 'creadoEn', 'actualizadoEn', 'impresiones'
        ])
        && data.envioId is int && data.envioId > 0
        && data.envioReferencia is string && data.envioReferencia.size() >= 1 && data.envioReferencia.size() <= 32
        && data.numero is string && data.numero.size() >= 1 && data.numero.size() <= 40
        && data.serie is string && data.serie.size() >= 1 && data.serie.size() <= 16 && data.serie.matches('^[A-Z0-9_-]+$')
        && data.anio is int && data.anio >= 2000 && data.anio <= 2999
        && data.correlativo is int && data.correlativo >= 1
        && data.fecha is timestamp
        && data.lineas is list && data.lineas.size() >= 1 && data.lineas.size() <= 40
        && isValidLineaTicket(data.lineas[0])
        && (data.lineas.size() == 1 ? true : isValidLineaTicket(data.lineas[data.lineas.size() - 1]))
        && data.formaPago is string && data.formaPago.size() <= 60
        && data.anchoPapel is int && data.anchoPapel in [80, 58]
        && data.preciosConIgi is bool
        && data.reglaRedondeo is string && data.reglaRedondeo in ['0.10', '0.05', '1.00', 'ninguno']
        && data.baseTotalCent is int && data.baseTotalCent >= 0
        && data.igiTotalCent is int && data.igiTotalCent >= 0
        && data.totalAntesRedondeoCent is int && data.totalAntesRedondeoCent >= 0
        && data.redondeoCent is int && data.redondeoCent >= -99 && data.redondeoCent <= 99
        && data.totalCent is int && data.totalCent >= 0
        && data.totalCent == data.totalAntesRedondeoCent + data.redondeoCent
        && data.desgloseIgi is list && data.desgloseIgi.size() >= 1 && data.desgloseIgi.size() <= 10
        && isValidDesgloseIgiTicket(data.desgloseIgi[0])
        && (data.desgloseIgi.size() == 1 ? true : isValidDesgloseIgiTicket(data.desgloseIgi[data.desgloseIgi.size() - 1]))
        && data.atendidoPor is string && data.atendidoPor.size() >= 1 && data.atendidoPor.size() <= 120
        && data.creadoPor is string && data.creadoPor.size() >= 1 && data.creadoPor.size() <= 128
        && data.creadoEn is timestamp
        && data.actualizadoEn is timestamp
        && data.impresiones is list && data.impresiones.size() <= 50
        && (data.impresiones.size() == 0 ? true : (
          isValidImpresionTicket(data.impresiones[0]) &&
          (data.impresiones.size() == 1 ? true : isValidImpresionTicket(data.impresiones[data.impresiones.size() - 1]))
        ));
    }

    // --- Validación de RegistroEliminacionEnvios (auditoría inmutable) ---
    function isValidRegistroEliminacionEnvios(data) {
      return data.keys().hasAll([
          'fecha', 'usuario', 'uid', 'cantidadEliminada',
          'envioIds', 'incluyeEntregados', 'copiaDescargada',
          'omitidos', 'fallidos'
        ])
        && data.keys().hasOnly([
          'fecha', 'usuario', 'uid', 'cantidadEliminada',
          'envioIds', 'incluyeEntregados', 'copiaDescargada',
          'omitidos', 'fallidos'
        ])
        && data.fecha is timestamp
        && data.usuario is string && data.usuario.size() >= 1 && data.usuario.size() <= 120
        && data.uid is string && data.uid.size() >= 1 && data.uid.size() <= 128
        && data.cantidadEliminada is int && data.cantidadEliminada >= 0
        && data.envioIds is list && data.envioIds.size() <= 1000
        && (data.envioIds.size() == 0 ? true : (
          data.envioIds[0] is int && data.envioIds[0] > 0
          && (data.envioIds.size() == 1 ? true : (data.envioIds[data.envioIds.size() - 1] is int && data.envioIds[data.envioIds.size() - 1] > 0))
        ))
        && data.incluyeEntregados is bool
        && data.copiaDescargada is bool
        && data.omitidos is int && data.omitidos >= 0
        && data.fallidos is int && data.fallidos >= 0;
    }

    // --- Documento centinela único de inicialización (sin PII) ---
    match /config/bootstrap {
      allow get: if true;
      allow list: if false;
      allow update, delete: if false;

      // Solo se puede crear una única vez en un lote atómico junto al primer admin
      allow create: if isSignedIn()
        && !exists(/databases/$(database)/documents/config/bootstrap)
        && incoming().keys().hasAll(['inicializado', 'creadoEn'])
        && incoming().keys().hasOnly(['inicializado', 'creadoEn'])
        && incoming().inicializado == true
        && incoming().creadoEn == request.time
        && existsAfter(/databases/$(database)/documents/users/$(request.auth.uid))
        && getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.rol == 'admin'
        && getAfter(/databases/$(database)/documents/users/$(request.auth.uid)).data.activo == true;
    }

    // --- Contador correlativo para envíos ---
    match /config/contadorEnvios {
      allow get: if isSignedIn() && hasOperadorOrAdminRole();
      allow list: if false;
      allow create: if isSignedIn()
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int && incoming().ultimoId >= 1
        && incoming().actualizadoEn == request.time;
      allow update: if isSignedIn()
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int
        && incoming().ultimoId >= 1
        && (
          !('ultimoId' in existing())
          || !(existing().ultimoId is number)
          || incoming().ultimoId > existing().ultimoId
        )
        && incoming().actualizadoEn == request.time;
      allow delete: if false;
    }

    // --- Configuración global de tickets Epson TM-T20IV ---
    match /config/ticket {
      allow get: if isSignedIn() && hasOperadorOrAdminRole();
      allow list: if false;
      allow create, update: if isSignedIn()
        && isAdmin()
        && isValidConfigTicket(incoming())
        && incoming().actualizadoEn == request.time;
      allow delete: if false;
    }

    // --- Documento aislado solo para diagnóstico de permisos por administrador ---
    match /config/__diag_contadorEnvios {
      allow get: if isSignedIn() && isAdmin();
      allow list: if false;
      allow create: if isSignedIn()
        && isAdmin()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int && incoming().ultimoId >= 1
        && incoming().actualizadoEn == request.time;
      allow update: if isSignedIn()
        && isAdmin()
        && incoming().keys().hasAll(['ultimoId', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoId', 'actualizadoEn'])
        && incoming().ultimoId is int
        && incoming().ultimoId > existing().ultimoId
        && incoming().actualizadoEn == request.time;
      allow delete: if isSignedIn() && isAdmin();
    }

    // --- Contadores correlativos por periodo (ej. 2026-ENV) con campos fijos ---
    match /contadoresTickets/{periodoId} {
      allow get: if isSignedIn() && isValidId(periodoId) && hasOperadorOrAdminRole();
      allow list: if false;
      allow create: if isSignedIn()
        && isValidId(periodoId)
        && periodoId.matches('^20[0-9]{2}-[A-Z0-9_-]{1,16}$')
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoCorrelativo', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoCorrelativo', 'actualizadoEn'])
        && incoming().ultimoCorrelativo is int
        && incoming().ultimoCorrelativo == 1
        && incoming().actualizadoEn == request.time;
      allow update: if isSignedIn()
        && isValidId(periodoId)
        && periodoId.matches('^20[0-9]{2}-[A-Z0-9_-]{1,16}$')
        && hasOperadorOrAdminRole()
        && incoming().keys().hasAll(['ultimoCorrelativo', 'actualizadoEn'])
        && incoming().keys().hasOnly(['ultimoCorrelativo', 'actualizadoEn'])
        && incoming().ultimoCorrelativo is int
        && existing().ultimoCorrelativo is int
        && incoming().ultimoCorrelativo == existing().ultimoCorrelativo + 1
        && incoming().actualizadoEn == request.time;
      allow delete: if isSignedIn()
        && isValidId(periodoId)
        && isAdmin()
        && periodoId.matches('^2099-DIAG_[A-Z0-9_-]{1,12}$');
    }

    // --- Colección users/{userId} ---
    match /users/{userId} {
      // Un usuario autenticado puede leer su propio perfil; solo un admin puede consultar otros perfiles
      allow get: if isSignedIn() && isValidId(userId) && (isOwner(userId) || isAdmin());
      allow list: if isAdmin();

      // Sin registro público: solo un administrador activo puede crear cuentas,
      // salvo la creación atómica única del primer administrador si aún no existe /config/bootstrap.
      allow create: if isSignedIn()
        && isValidId(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() || (
            isOwner(userId)
            && !exists(/databases/$(database)/documents/config/bootstrap)
            && existsAfter(/databases/$(database)/documents/config/bootstrap)
            && incoming().rol == 'admin'
            && incoming().activo == true
          )
        );

      allow update: if isSignedIn()
        && isValidId(userId)
        && isValidUserProfile(incoming(), userId)
        && incoming().uid == existing().uid
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && incoming().diff(existing()).affectedKeys().hasOnly(['nombre', 'rol', 'activo', 'personaEnvio', 'personaClave', 'actualizadoEn'])
        && (userId != request.auth.uid || (incoming().activo == true && incoming().rol == 'admin'))
        && isAdmin();

      allow delete: if isSignedIn() && isValidId(userId) && userId != request.auth.uid && isAdmin();
    }

    // --- Colección pedidos/{pedidoId} ---
    match /pedidos/{pedidoId} {
      // Operador/Admin pueden leer y listar pedidos; Nacex solo get puntual (para transacción de entrega)
      allow get: if isSignedIn() && isValidId(pedidoId) && (hasOperadorOrAdminRole() || isNacex());
      allow list: if isSignedIn() && hasOperadorOrAdminRole();

      allow create: if isSignedIn()
        && isValidId(pedidoId)
        && isValidPedido(incoming())
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && hasOperadorOrAdminRole();

      allow update: if isSignedIn()
        && isValidId(pedidoId)
        && isValidPedido(incoming())
        && incoming().id == existing().id
        && (!('creadoPor' in existing()) || !(existing().creadoPor is string) || existing().creadoPor.size() == 0 || incoming().creadoPor == existing().creadoPor)
        && (('creadoPor' in existing() && existing().creadoPor is string && existing().creadoPor.size() > 0) || incoming().creadoPor == request.auth.uid)
        && (!('creadoEn' in existing()) || !(existing().creadoEn is timestamp) || incoming().creadoEn == existing().creadoEn)
        && (('creadoEn' in existing() && existing().creadoEn is timestamp) || incoming().creadoEn == request.time)
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() ||
          (
            hasOperadorOrAdminRole()
            && existing().estado != 'Entregado'
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'referencia', 'fecha', 'importeTotal', 'personaEnvio',
              'imputacionesEnvio', 'imputacionesManuales', 'estado',
              'transportista', 'numeroSeguimiento', 'notas', 'destinatario',
              'lineas', 'historialEstados', 'historialTraslados', 'avisosImportacion', 'actualizadoEn'
            ])
          ) ||
          (
            isNacex()
            && existing().estado != 'Entregado'
            && (incoming().estado == 'Entregado' || incoming().estado == existing().estado)
            && incoming().historialEstados.size() >= existing().historialEstados.size()
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'estado', 'historialEstados', 'lineas', 'actualizadoEn'
            ])
          )
        );

      allow delete: if isSignedIn() && isValidId(pedidoId) && isAdmin();
    }

    // --- Colección envios/{envioId} ---
    match /envios/{envioId} {
      // Operador/Admin pueden consultar todos; Nacex todos los Enviado; persona_envio NO tiene acceso
      allow get: if isSignedIn() && isValidId(envioId) && (
        hasOperadorOrAdminRole() ||
        (isNacex() && existing().estado == 'Enviado')
      );
      allow list: if isSignedIn() && (
        hasOperadorOrAdminRole() ||
        (isNacex() && existing().estado == 'Enviado')
      );

      allow create: if isSignedIn()
        && isValidId(envioId)
        && isValidEnvio(incoming())
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && hasOperadorOrAdminRole();

      allow update: if isSignedIn()
        && isValidId(envioId)
        && isValidEnvio(incoming())
        && incoming().id == existing().id
        && incoming().creadoPor == existing().creadoPor
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() ||
          (
            hasOperadorOrAdminRole()
            && existing().estado != 'Entregado'
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'referencia', 'fecha', 'importe', 'personaEnvio', 'personasEnvio',
              'estado', 'bultos', 'resumenPedidos', 'calcularImporteDesdeBultos', 'historialEstados', 'actualizadoEn'
            ])
          ) ||
          (
            isNacex()
            && existing().estado == 'Enviado'
            && incoming().estado in ['Enviado', 'Entregado']
            && incoming().bultos.size() == existing().bultos.size()
            && incoming().historialEstados.size() >= existing().historialEstados.size()
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'estado', 'historialEstados', 'bultos', 'resumenPedidos', 'actualizadoEn'
            ])
          )
        );

      allow delete: if isSignedIn() && isValidId(envioId) && isAdmin();
    }

    // --- Colección entregasNacex/{entregaId} ---
    match /entregasNacex/{entregaId} {
      // Admin y operador ven todo; persona_envio SOLO sus documentos Pendiente o Entregado; nacex sin acceso
      allow get: if isSignedIn() && isValidId(entregaId) && (
        hasOperadorOrAdminRole() ||
        (isPersonaEnvio() && existing().estado in ['Pendiente', 'Entregado'] && matchesCurrentPersonaClave(existing()))
      );
      allow list: if isSignedIn() && (
        hasOperadorOrAdminRole() ||
        (isPersonaEnvio() && existing().estado in ['Pendiente', 'Entregado'] && matchesCurrentPersonaClave(existing()))
      );

      allow create: if isSignedIn()
        && isValidId(entregaId)
        && isValidEntregaNacex(incoming())
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time
        && hasOperadorOrAdminRole();

      allow update: if isSignedIn()
        && isValidId(entregaId)
        && isValidEntregaNacex(incoming())
        && incoming().envioId == existing().envioId
        && incoming().personaClave == existing().personaClave
        && incoming().pedidoId == existing().pedidoId
        && incoming().creadoEn == existing().creadoEn
        && incoming().actualizadoEn == request.time
        && (
          isAdmin() ||
          (
            hasOperadorOrAdminRole()
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'envioReferencia', 'pedidoReferencia', 'personaEnvio', 'bultos',
              'estado', 'modificadoTrasEntrega',
              'entregadoANacexEn', 'entregadoANacexPor', 'entregadoANacexUid',
              'registradoPor', 'actualizadoEn'
            ])
          ) ||
          (
            isPersonaEnvio()
            && existing().estado == 'Pendiente'
            && matchesCurrentPersonaClave(existing())
            && incoming().estado == 'Entregado'
            && incoming().modificadoTrasEntrega == false
            && incoming().entregadoANacexEn == request.time
            && incoming().entregadoANacexPor is string
            && incoming().entregadoANacexPor.size() >= 1
            && incoming().entregadoANacexPor.size() <= 120
            && incoming().entregadoANacexUid == request.auth.uid
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'estado', 'entregadoANacexEn', 'entregadoANacexPor', 'entregadoANacexUid',
              'modificadoTrasEntrega', 'actualizadoEn'
            ])
          )
        );

      allow delete: if isSignedIn() && isValidId(entregaId) && (
        isAdmin() ||
        (hasOperadorOrAdminRole() && existing().estado == 'Pendiente')
      );
    }

    // --- Colección ticketsEnvio/{envioId} (solo admin y operador; sin acceso nacex ni persona_envio) ---
    match /ticketsEnvio/{envioId} {
      allow get: if isSignedIn() && isValidId(envioId) && hasOperadorOrAdminRole();
      allow list: if isSignedIn() && hasOperadorOrAdminRole();

      allow create: if isSignedIn()
        && isValidId(envioId)
        && envioId.matches('^[1-9][0-9]{0,11}$')
        && hasOperadorOrAdminRole()
        && isValidTicketEnvio(incoming())
        && /databases/$(database)/documents/ticketsEnvio/$(envioId) == /databases/$(database)/documents/ticketsEnvio/$(incoming().envioId)
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time;

      allow create: if isSignedIn()
        && isValidId(envioId)
        && isAdmin()
        && envioId.matches('^__diag_[a-zA-Z0-9_-]{1,64}$')
        && isValidTicketEnvio(incoming())
        && incoming().creadoPor == request.auth.uid
        && incoming().creadoEn == request.time
        && incoming().actualizadoEn == request.time;

      allow update: if isSignedIn()
        && isValidId(envioId)
        && hasOperadorOrAdminRole()
        && incoming().envioId == existing().envioId
        && incoming().numero == existing().numero
        && incoming().serie == existing().serie
        && incoming().anio == existing().anio
        && incoming().correlativo == existing().correlativo
        && incoming().fecha == existing().fecha
        && incoming().actualizadoEn == request.time
        && (
          (
            (!('creadoPor' in existing()) || incoming().creadoPor == existing().creadoPor)
            && (!('creadoEn' in existing()) || incoming().creadoEn == existing().creadoEn)
            && incoming().diff(existing()).affectedKeys().hasOnly(['impresiones', 'anchoPapel', 'actualizadoEn'])
            && incoming().anchoPapel is int && incoming().anchoPapel in [80, 58]
            && incoming().impresiones is list
            && (!('impresiones' in existing()) || !(existing().impresiones is list) || incoming().impresiones.size() >= existing().impresiones.size())
            && incoming().impresiones.size() <= 50
            && (incoming().impresiones.size() == 0 ? true : isValidImpresionTicket(incoming().impresiones[incoming().impresiones.size() - 1]))
            && (
              !existing().keys().hasAll([
                'preciosConIgi', 'reglaRedondeo',
                'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent'
              ])
              || isValidTicketEnvio(incoming())
            )
          ) ||
          (
            'creadoPor' in existing() && incoming().creadoPor == existing().creadoPor
            && 'creadoEn' in existing() && incoming().creadoEn == existing().creadoEn
            && isValidTicketEnvio(incoming())
            && incoming().diff(existing()).affectedKeys().hasOnly([
              'lineas', 'formaPago', 'anchoPapel',
              'preciosConIgi', 'reglaRedondeo',
              'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
              'totalCent', 'desgloseIgi', 'actualizadoEn'
            ])
            && (
              isAdmin() || envioNoEntregado(envioId)
            )
          ) ||
          (
            (
              !existing().keys().hasAll([
                'envioReferencia', 'preciosConIgi', 'reglaRedondeo',
                'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
                'atendidoPor', 'creadoPor', 'creadoEn', 'impresiones'
              ]) ||
              !existing().keys().hasOnly([
                'envioId', 'envioReferencia', 'numero', 'serie', 'anio', 'correlativo',
                'fecha', 'lineas', 'formaPago', 'anchoPapel',
                'preciosConIgi', 'reglaRedondeo',
                'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
                'totalCent', 'desgloseIgi',
                'atendidoPor', 'creadoPor', 'creadoEn', 'actualizadoEn', 'impresiones'
              ])
            )
            && isValidTicketEnvio(incoming())
            && (!('creadoPor' in existing()) || incoming().creadoPor == existing().creadoPor)
            && ('creadoPor' in existing() || incoming().creadoPor == request.auth.uid)
            && (!('creadoEn' in existing()) || incoming().creadoEn == existing().creadoEn)
            && (!('impresiones' in existing()) || !(existing().impresiones is list) || incoming().impresiones == existing().impresiones)
            && (!('atendidoPor' in existing()) || !(existing().atendidoPor is string) || existing().atendidoPor.size() == 0 || incoming().atendidoPor == existing().atendidoPor)
            && incoming().diff(existing()).addedKeys().hasOnly([
              'envioReferencia', 'lineas', 'formaPago', 'anchoPapel',
              'preciosConIgi', 'reglaRedondeo',
              'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
              'totalCent', 'desgloseIgi', 'atendidoPor', 'creadoPor', 'creadoEn', 'impresiones', 'actualizadoEn'
            ])
            && incoming().diff(existing()).changedKeys().hasOnly([
              'envioReferencia', 'lineas', 'formaPago', 'anchoPapel',
              'preciosConIgi', 'reglaRedondeo',
              'baseTotalCent', 'igiTotalCent', 'totalAntesRedondeoCent', 'redondeoCent',
              'totalCent', 'desgloseIgi', 'atendidoPor', 'creadoPor', 'creadoEn', 'impresiones', 'actualizadoEn'
            ])
            && (
              isAdmin() || envioNoEntregado(envioId)
            )
          )
        );

      allow delete: if isSignedIn() && isValidId(envioId) && isAdmin();
    }

    // --- Colección registroEliminaciones/{registroId} (auditoría inmutable, solo admin) ---
    match /registroEliminaciones/{registroId} {
      allow get: if isSignedIn() && isValidId(registroId) && isAdmin();
      allow list: if isSignedIn() && isAdmin();
      allow create: if isSignedIn()
        && isValidId(registroId)
        && isAdmin()
        && isValidRegistroEliminacionEnvios(incoming())
        && incoming().uid == request.auth.uid
        && incoming().fecha == request.time;
      allow update, delete: if false;
    }
  }
}`;

function etiquetaRol(rol: RolUsuario): string {
  switch (rol) {
    case 'admin':
      return 'Administrador';
    case 'nacex':
      return 'Nacex';
    case 'persona_envio':
      return 'Persona de envío';
    default:
      return 'Operador';
  }
}

function traducirErrorCreacionAuth(error: unknown): string {
  const codigo =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (codigo) {
    case 'auth/email-already-in-use':
      return 'Ese nombre de usuario ya existe en Firebase Authentication.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'El nombre de usuario genera un correo interno inválido.';
    case 'auth/operation-not-allowed':
      return 'El proveedor Email/Contraseña no está activado en Firebase Console.';
    default:
      return error instanceof Error ? error.message : 'No se pudo crear el usuario.';
  }
}

export const UsuariosView: React.FC = () => {
  const { userProfile } = useAuth();
  const { envios, agregarToast } = usePedidos();

  const [usuarios, setUsuarios] = useState<UserProfile[]>([]);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [errorSnapshot, setErrorSnapshot] = useState<Error | null>(null);

  const [nuevoUsuario, setNuevoUsuario] = useState('');
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevaPassword, setNuevaPassword] = useState('');
  const [nuevoRol, setNuevoRol] = useState<RolUsuario>('operador');
  const [nuevaPersonaSelect, setNuevaPersonaSelect] = useState('__nuevo__');
  const [nuevaPersonaCustom, setNuevaPersonaCustom] = useState('');
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [creando, setCreando] = useState(false);
  const [errorForm, setErrorForm] = useState('');
  const [reglasVisibles, setReglasVisibles] = useState(false);
  const [reglasCopiadas, setReglasCopiadas] = useState(false);

  const [modalPersonaTarget, setModalPersonaTarget] = useState<{
    user: UserProfile;
    rolDestino: RolUsuario;
    selectValor: string;
    customValor: string;
    guardando: boolean;
  } | null>(null);

  const esAdmin = userProfile?.rol === 'admin';

  const personasExistentesEnvios = useMemo(() => {
    const mapa = new Map<string, string>();
    const agregar = (nombre: string | undefined) => {
      const limpio = (nombre || '').trim().slice(0, 120);
      const norm = normalizarNombrePersona(limpio);
      if (norm && !mapa.has(norm)) {
        mapa.set(norm, limpio);
      }
    };
    for (const e of envios) {
      agregar(e.personaEnvio);
      for (const b of e.bultos || []) {
        agregar(b.personaEnvio);
      }
    }
    for (const u of usuarios) {
      if (u.personaEnvio) agregar(u.personaEnvio);
    }
    return Array.from(mapa.values()).sort((a, b) => a.localeCompare(b, 'es'));
  }, [envios, usuarios]);

  useEffect(() => {
    if (!esAdmin) {
      setCargandoLista(false);
      return;
    }

    const q = query(collection(db, 'users'), orderBy('usuario', 'asc'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const lista = snapshot.docs.map((d) => d.data() as UserProfile);
        setUsuarios(lista);
        setCargandoLista(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'users');
        } catch (wrapped) {
          setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    );

    return () => unsubscribe();
  }, [esAdmin]);

  if (errorSnapshot) {
    throw errorSnapshot;
  }

  if (!esAdmin) {
    return (
      <div className="rounded-xl border border-red-200 bg-white p-8 text-center dark:border-red-900 dark:bg-slate-900">
        <Shield className="mx-auto h-8 w-8 text-red-500" aria-hidden="true" />
        <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-slate-100">
          Acceso restringido a administradores
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Solo los usuarios con rol Administrador pueden gestionar cuentas y permisos.
        </p>
      </div>
    );
  }

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorForm('');

    const usuarioNorm = normalizarNombreUsuario(nuevoUsuario);
    const nombreLimpio = nuevoNombre.trim();

    if (!esUsuarioValido(usuarioNorm)) {
      setErrorForm(
        'El usuario debe tener entre 2 y 64 caracteres (letras, números, punto, guion o guion bajo).'
      );
      return;
    }
    if (usuarios.some((u) => u.usuario.toLowerCase() === usuarioNorm)) {
      setErrorForm(`Ya existe un perfil registrado con el usuario "@${usuarioNorm}".`);
      return;
    }
    if (!nombreLimpio) {
      setErrorForm('Introduce el nombre visible del trabajador.');
      return;
    }
    if (nuevaPassword.length < 6) {
      setErrorForm('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    const personaEnvioFinal =
      nuevoRol === 'persona_envio'
        ? (nuevaPersonaSelect === '__nuevo__' ? nuevaPersonaCustom : nuevaPersonaSelect)
            .trim()
            .slice(0, 120)
        : '';

    if (nuevoRol === 'persona_envio' && !normalizarNombrePersona(personaEnvioFinal)) {
      setErrorForm(
        'Para el rol "Persona de envío" debes seleccionar o escribir el nombre exacto de la persona.'
      );
      return;
    }

    const emailFicticio = usuarioAEmailFicticio(usuarioNorm);
    setCreando(true);

    let uidCreado = '';
    try {
      uidCreado = await crearCuentaAuthDesdeAdmin(emailFicticio, nuevaPassword);
    } catch (error) {
      setErrorForm(traducirErrorCreacionAuth(error));
      setCreando(false);
      return;
    }

    try {
      await setDoc(doc(db, 'users', uidCreado), {
        uid: uidCreado,
        usuario: usuarioNorm,
        email: emailFicticio,
        nombre: nombreLimpio,
        rol: nuevoRol,
        ...(nuevoRol === 'persona_envio'
          ? {
              personaEnvio: personaEnvioFinal,
              personaClave: normalizarNombrePersona(personaEnvioFinal),
            }
          : {}),
        activo: true,
        creadoEn: serverTimestamp(),
        actualizadoEn: serverTimestamp(),
      });

      setNuevoUsuario('');
      setNuevoNombre('');
      setNuevaPassword('');
      setNuevoRol('operador');
      setNuevaPersonaSelect('__nuevo__');
      setNuevaPersonaCustom('');

      agregarToast({
        tipo: 'exito',
        titulo: `Usuario @${usuarioNorm} creado`,
        descripcion:
          nuevoRol === 'persona_envio'
            ? `Rol: Persona de envío (${personaEnvioFinal}) · Acceso inmediato`
            : `Rol: ${etiquetaRol(nuevoRol)} · Acceso inmediato`,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, `users/${uidCreado}`);
      } catch (wrapped) {
        setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    } finally {
      setCreando(false);
    }
  };

  const abrirModalPersonaUsuario = (target: UserProfile, rolDestino: RolUsuario) => {
    const actual = (target.personaEnvio || '').trim();
    const coincideExistente = personasExistentesEnvios.find((p) => p === actual);
    setModalPersonaTarget({
      user: target,
      rolDestino,
      selectValor: coincideExistente ? coincideExistente : '__nuevo__',
      customValor: coincideExistente ? '' : actual,
      guardando: false,
    });
  };

  const guardarModalPersonaUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalPersonaTarget || modalPersonaTarget.guardando) return;
    const personaLimpia = (
      modalPersonaTarget.selectValor === '__nuevo__'
        ? modalPersonaTarget.customValor
        : modalPersonaTarget.selectValor
    )
      .trim()
      .slice(0, 120);

    if (!normalizarNombrePersona(personaLimpia)) {
      agregarToast({
        tipo: 'error',
        titulo: 'Nombre requerido',
        descripcion: 'Introduce el nombre exacto con el que aparece en los envíos.',
      });
      return;
    }

    setModalPersonaTarget((prev) => (prev ? { ...prev, guardando: true } : prev));
    try {
      await updateDoc(doc(db, 'users', modalPersonaTarget.user.uid), {
        rol: modalPersonaTarget.rolDestino,
        personaEnvio: personaLimpia,
        personaClave: normalizarNombrePersona(personaLimpia),
        actualizadoEn: serverTimestamp(),
      });
      agregarToast({
        tipo: 'exito',
        titulo: `Perfil actualizado para @${modalPersonaTarget.user.usuario}`,
        descripcion: `Persona de envío: ${personaLimpia}`,
      });
      setModalPersonaTarget(null);
    } catch (error) {
      setModalPersonaTarget((prev) => (prev ? { ...prev, guardando: false } : prev));
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${modalPersonaTarget.user.uid}`);
      } catch (wrapped) {
        setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  };

  const cambiarRolUsuario = async (target: UserProfile, rolNuevo: RolUsuario) => {
    if (target.uid === userProfile?.uid || target.rol === rolNuevo) return;
    if (rolNuevo === 'persona_envio') {
      abrirModalPersonaUsuario(target, 'persona_envio');
      return;
    }
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        rol: rolNuevo,
        ...(target.personaEnvio !== undefined ? { personaEnvio: deleteField() } : {}),
        ...(target.personaClave !== undefined ? { personaClave: deleteField() } : {}),
        actualizadoEn: serverTimestamp(),
      });
      agregarToast({
        tipo: 'exito',
        titulo: `Rol actualizado para @${target.usuario}`,
        descripcion: `Ahora es ${etiquetaRol(rolNuevo)}`,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
      } catch (wrapped) {
        setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  };

  const alternarActivoUsuario = async (target: UserProfile) => {
    if (target.uid === userProfile?.uid) return;
    const nuevoEstado = !target.activo;
    try {
      await updateDoc(doc(db, 'users', target.uid), {
        activo: nuevoEstado,
        actualizadoEn: serverTimestamp(),
      });
      agregarToast({
        tipo: nuevoEstado ? 'exito' : 'info',
        titulo: nuevoEstado
          ? `Usuario @${target.usuario} reactivado`
          : `Usuario @${target.usuario} desactivado`,
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
      } catch (wrapped) {
        setErrorSnapshot(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  };

  const copiarReglas = async () => {
    try {
      await navigator.clipboard.writeText(FIRESTORE_RULES_TEXTO);
      setReglasCopiadas(true);
      setTimeout(() => setReglasCopiadas(false), 2000);
      agregarToast({
        tipo: 'exito',
        titulo: 'Reglas de Firestore copiadas',
      });
    } catch {
      agregarToast({
        tipo: 'aviso',
        titulo: 'No se pudo acceder al portapapeles',
      });
    }
  };

  const emailPreview = nuevoUsuario.trim() ? usuarioAEmailFicticio(nuevoUsuario) : 'usuario@envios.local';

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Gestión de usuarios y permisos
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Solo los administradores pueden dar de alta operadores, cambiar roles o desactivar
            accesos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setReglasVisibles((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <span>{reglasVisibles ? 'Ocultar reglas Firestore' : 'Ver reglas Firestore'}</span>
        </button>
      </div>

      {/* Diagnóstico aislado de permisos (solo admin) */}
      {esAdmin && <PanelDiagnosticoPermisos userProfile={userProfile} />}

      {/* Formulario de alta y listado */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Crear usuario */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Nuevo usuario
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Se creará la credencial en Firebase Auth y su perfil en Firestore sin cerrar tu sesión.
          </p>

          <form onSubmit={handleCrearUsuario} className="mt-4 space-y-3.5" noValidate>
            {errorForm && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorForm}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="nuevo-usuario"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Usuario *
              </label>
              <input
                id="nuevo-usuario"
                type="text"
                value={nuevoUsuario}
                onChange={(e) => setNuevoUsuario(e.target.value)}
                placeholder="ej. laura.almacen"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Email interno: <span className="font-mono">{emailPreview}</span>
              </p>
            </div>

            <div>
              <label
                htmlFor="nuevo-nombre"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Nombre completo *
              </label>
              <input
                id="nuevo-nombre"
                type="text"
                value={nuevoNombre}
                onChange={(e) => setNuevoNombre(e.target.value)}
                placeholder="ej. Laura Martínez"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="nueva-password"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Contraseña inicial *
              </label>
              <div className="relative mt-1">
                <input
                  id="nueva-password"
                  type={mostrarPassword ? 'text' : 'password'}
                  value={nuevaPassword}
                  onChange={(e) => setNuevaPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-10 pl-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setMostrarPassword((v) => !v)}
                  aria-label={mostrarPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {mostrarPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="nuevo-rol"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Rol asignado
              </label>
              <select
                id="nuevo-rol"
                value={nuevoRol}
                onChange={(e) => {
                  const nextRol = e.target.value as RolUsuario;
                  setNuevoRol(nextRol);
                  if (nextRol === 'persona_envio' && personasExistentesEnvios.length > 0 && nuevaPersonaSelect === '__nuevo__' && !nuevaPersonaCustom) {
                    setNuevaPersonaSelect(personasExistentesEnvios[0]);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="operador">Operador (gestiona pedidos y envíos)</option>
                <option value="nacex">Nacex (solo entregas: marcar como Entregado)</option>
                <option value="persona_envio">
                  Persona de envío (confirma entrega a Nacex)
                </option>
                <option value="admin">Administrador (acceso total y usuarios)</option>
              </select>
            </div>

            {nuevoRol === 'persona_envio' && (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <label
                  htmlFor="nueva-persona-select"
                  className="block text-xs font-bold text-emerald-700 dark:text-emerald-400"
                >
                  Persona de envío asignada *
                </label>
                {personasExistentesEnvios.length > 0 && (
                  <select
                    id="nueva-persona-select"
                    value={nuevaPersonaSelect}
                    onChange={(e) => setNuevaPersonaSelect(e.target.value)}
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-emerald-800 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {personasExistentesEnvios.map((nombre) => (
                      <option key={nombre} value={nombre}>
                        {nombre}
                      </option>
                    ))}
                    <option value="__nuevo__">+ Escribir otro nombre...</option>
                  </select>
                )}

                {(personasExistentesEnvios.length === 0 || nuevaPersonaSelect === '__nuevo__') && (
                  <input
                    id="nueva-persona-custom"
                    type="text"
                    maxLength={120}
                    value={nuevaPersonaCustom}
                    onChange={(e) => setNuevaPersonaCustom(e.target.value)}
                    placeholder="Nombre exacto en los envíos (ej. Ana)"
                    className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-emerald-800 dark:bg-slate-800 dark:text-slate-100"
                  />
                )}
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Debe coincidir con el campo &quot;Persona de envío&quot; de los envíos (sin
                  importar mayúsculas o acentos).
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={creando}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{creando ? 'Creando usuario...' : 'Crear usuario'}</span>
            </button>
          </form>
        </section>

        {/* Listado de usuarios */}
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Cuentas internas ({usuarios.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operadores gestionan pedidos y envíos no entregados; Nacex solo consulta envíos en
              estado Enviado y confirma entregas; solo administradores borran o gestionan usuarios.
            </p>
          </div>

          {cargandoLista ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Cargando usuarios desde Firestore...
            </div>
          ) : usuarios.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay usuarios registrados todavía.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                <thead className="bg-slate-50 font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Usuario</th>
                    <th className="px-4 py-3">Nombre</th>
                    <th className="px-4 py-3">Rol</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {usuarios.map((u) => {
                    const esPropio = u.uid === userProfile?.uid;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            @{u.usuario}
                            {esPropio && (
                              <span className="ml-1.5 text-[11px] font-normal text-blue-600 dark:text-blue-400">
                                (tú)
                              </span>
                            )}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {u.email}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">
                          <p>{u.nombre}</p>
                          {u.rol === 'persona_envio' && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                                Envío: {u.personaEnvio || 'Sin asignar'}
                              </span>
                              <button
                                type="button"
                                onClick={() => abrirModalPersonaUsuario(u, 'persona_envio')}
                                className="inline-flex items-center gap-0.5 text-blue-600 hover:underline dark:text-blue-400"
                              >
                                <Edit3 className="h-3 w-3" aria-hidden="true" />
                                <span>Editar</span>
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Rol de ${u.usuario}`}
                            disabled={esPropio}
                            value={u.rol}
                            onChange={(e) => void cambiarRolUsuario(u, e.target.value as RolUsuario)}
                            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 disabled:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:disabled:bg-slate-800/40"
                          >
                            <option value="operador">Operador</option>
                            <option value="nacex">Nacex</option>
                            <option value="persona_envio">Persona de envío</option>
                            <option value="admin">Administrador</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                              u.activo
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {u.activo ? 'Activo' : 'Desactivado'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            disabled={esPropio}
                            onClick={() => void alternarActivoUsuario(u)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${
                              u.activo
                                ? 'border-red-200 bg-white text-red-600 hover:bg-red-50 dark:border-red-900/60 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40'
                                : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-slate-800 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                            }`}
                          >
                            {u.activo ? (
                              <>
                                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Desactivar</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Reactivar</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {/* Visor de reglas de Firestore para copiar y pegar */}
      {reglasVisibles && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Reglas de seguridad de Firestore (firestore.rules)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Exigen usuario autenticado y comprueban el rol activo en{' '}
                <span className="font-mono">users/{'{uid}'}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copiarReglas()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {reglasCopiadas ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{reglasCopiadas ? 'Copiado' : 'Copiar reglas'}</span>
            </button>
          </div>

          <pre className="mt-4 max-h-96 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-[11px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            {FIRESTORE_RULES_TEXTO}
          </pre>
        </section>
      )}
      {/* Modal para asignar o editar nombre de Persona de envío */}
      {modalPersonaTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="titulo-modal-persona-usuario"
        >
          <form
            onSubmit={guardarModalPersonaUsuario}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="titulo-modal-persona-usuario"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Persona de envío para @{modalPersonaTarget.user.usuario}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Indica el nombre con el que aparecen sus envíos asignados.
                </p>
              </div>
              <button
                type="button"
                disabled={modalPersonaTarget.guardando}
                onClick={() => setModalPersonaTarget(null)}
                aria-label="Cerrar"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {personasExistentesEnvios.length > 0 && (
                <div>
                  <label
                    htmlFor="modal-persona-select"
                    className="block text-xs font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    Elegir persona existente
                  </label>
                  <select
                    id="modal-persona-select"
                    value={modalPersonaTarget.selectValor}
                    onChange={(e) =>
                      setModalPersonaTarget((prev) =>
                        prev ? { ...prev, selectValor: e.target.value } : prev
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  >
                    {personasExistentesEnvios.map((nombre) => (
                      <option key={nombre} value={nombre}>
                        {nombre}
                      </option>
                    ))}
                    <option value="__nuevo__">+ Escribir otro nombre...</option>
                  </select>
                </div>
              )}

              {(personasExistentesEnvios.length === 0 ||
                modalPersonaTarget.selectValor === '__nuevo__') && (
                <div>
                  <label
                    htmlFor="modal-persona-custom"
                    className="block text-xs font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    Nombre exacto *
                  </label>
                  <input
                    id="modal-persona-custom"
                    type="text"
                    maxLength={120}
                    value={modalPersonaTarget.customValor}
                    onChange={(e) =>
                      setModalPersonaTarget((prev) =>
                        prev ? { ...prev, customValor: e.target.value } : prev
                      )
                    }
                    placeholder="ej. Ana"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={modalPersonaTarget.guardando}
                onClick={() => setModalPersonaTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={modalPersonaTarget.guardando}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {modalPersonaTarget.guardando ? 'Guardando...' : 'Guardar persona'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
