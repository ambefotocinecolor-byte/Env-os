import React from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LayoutWorkspace } from './components/LayoutWorkspace';
import { Toasts } from './components/Toasts';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PedidosProvider, usePedidos } from './context/PedidosContext';
import { ConfigTicketView } from './views/ConfigTicketView';
import { DashboardView } from './views/DashboardView';
import { DetallePedidoView } from './views/DetallePedidoView';
import { EnviosView } from './views/EnviosView';
import { ExportarView } from './views/ExportarView';
import { ImportarView } from './views/ImportarView';
import { ListadoPedidosView } from './views/ListadoPedidosView';
import { LoginView } from './views/LoginView';
import { PanelNacexView } from './views/PanelNacexView';
import { PersonaEnvioView } from './views/PersonaEnvioView';
import { UsuariosView } from './views/UsuariosView';

const RouterVistas: React.FC = () => {
  const { vista } = usePedidos();
  const { userProfile } = useAuth();

  if (userProfile?.rol === 'persona_envio') {
    if (vista === 'persona_entregados') {
      return <PersonaEnvioView />;
    }
    return <PersonaEnvioView />;
  }

  switch (vista) {
    case 'dashboard':
      return <DashboardView />;
    case 'envios':
      return <EnviosView />;
    case 'persona_entrega':
    case 'persona_entregados':
      return <PersonaEnvioView />;
    case 'pedidos':
      return <ListadoPedidosView />;
    case 'detalle':
      return <DetallePedidoView esNuevo={false} />;
    case 'nuevo':
      return <DetallePedidoView esNuevo={true} />;
    case 'importar':
      return <ImportarView />;
    case 'exportar':
      return <ExportarView />;
    case 'usuarios':
      return <UsuariosView />;
    case 'config_ticket':
      return userProfile?.rol === 'admin' ? <ConfigTicketView /> : <DashboardView />;
    case 'nacex':
      return userProfile?.rol === 'admin' || userProfile?.rol === 'nacex' ? (
        <PanelNacexView />
      ) : (
        <DashboardView />
      );
    default:
      return <DashboardView />;
  }
};

const ContenidoAutenticado: React.FC = () => {
  const { authEstado, userProfile } = useAuth();

  if (authEstado !== 'autenticado') {
    return (
      <>
        <LoginView />
        <Toasts />
      </>
    );
  }

  if (userProfile?.rol === 'nacex') {
    return (
      <>
        <PanelNacexView />
        <Toasts />
      </>
    );
  }

  return (
    <LayoutWorkspace>
      <RouterVistas />
    </LayoutWorkspace>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <PedidosProvider>
          <ContenidoAutenticado />
        </PedidosProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
