export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export function extraerCodigoErrorFirestore(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const codigo = String((error as { code: unknown }).code || '').trim();
    if (codigo) return codigo;
  }
  return undefined;
}

export function esErrorPermisosFirestore(error: unknown): boolean {
  if (!error) return false;
  const codigo = extraerCodigoErrorFirestore(error);
  if (codigo === 'permission-denied' || codigo === 'PERMISSION_DENIED') {
    return true;
  }
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('permission') || msg.includes('insufficient');
}

export interface OperacionLoteFirestore {
  op: OperationType;
  path: string;
}

/**
 * Construye un mensaje seguro para mostrar en pantalla con la ruta y operación exacta
 * (p. ej. "No se pudo escribir ticketsEnvio/123 (create)"), sin exponer PII de clientes ni importes.
 */
export function formatearMensajeErrorFirestore(
  operationType: OperationType,
  path: string | null,
  error?: unknown
): string {
  const rutaSegura = (path || 'firestore').trim() || 'firestore';
  const verbo =
    operationType === OperationType.GET || operationType === OperationType.LIST
      ? 'leer'
      : operationType === OperationType.DELETE
        ? 'eliminar'
        : 'escribir';
  const codigo = extraerCodigoErrorFirestore(error);
  return `No se pudo ${verbo} ${rutaSegura} (${operationType})${codigo ? ` [${codigo}]` : ''}`;
}

/**
 * Formatea errores de lotes o transacciones con múltiples escrituras sin señalar
 * falsamente una única operación final como culpable.
 */
export function formatearErrorLoteFirestore(params: {
  contexto: string;
  operaciones: OperacionLoteFirestore[];
  ultimaLectura?: OperacionLoteFirestore | null;
  error?: unknown;
  fallbackOp?: OperationType;
  fallbackPath?: string;
}): string {
  const {
    contexto,
    operaciones,
    ultimaLectura,
    error,
    fallbackOp = OperationType.WRITE,
    fallbackPath = 'firestore',
  } = params;

  if (operaciones.length > 1) {
    const codigo = extraerCodigoErrorFirestore(error);
    const lineasOps = operaciones.map((item) => `- ${item.op} ${item.path}`);
    return [
      `Falló ${contexto}${codigo ? ` [${codigo}]` : ''}. Firestore rechazó una de estas escrituras:`,
      ...lineasOps,
    ].join('\n');
  }

  if (operaciones.length === 1) {
    return formatearMensajeErrorFirestore(operaciones[0].op, operaciones[0].path, error);
  }

  if (ultimaLectura) {
    return formatearMensajeErrorFirestore(ultimaLectura.op, ultimaLectura.path, error);
  }

  return formatearMensajeErrorFirestore(fallbackOp, fallbackPath, error);
}

