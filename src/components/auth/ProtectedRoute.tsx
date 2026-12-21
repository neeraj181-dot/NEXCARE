import React from 'react';
import { Navigate, Link } from 'react-router-dom';
import { ShieldOff } from 'lucide-react';
import { ROLES } from '../../config/roles';
import { useNexCare } from '../../context/NexCareContext';
import { RoleId } from '../../types/nexcare';
import { Button, Card } from '../ui/NexCareUI';

export const ProtectedRoute: React.FC<{
  allowedRole: RoleId;
  children: React.ReactNode;
}> = ({ allowedRole, children }) => {
  const { session, logout } = useNexCare();

  if (!session) {
    return <Navigate to={ROLES[allowedRole].loginPath} replace />;
  }

  if (session.role !== allowedRole) {
    const currentRoleDef = ROLES[session.role];
    const requestedRoleDef = ROLES[allowedRole];

    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
            <ShieldOff className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Portal Access Restricted</h2>
          <p className="mt-2 text-sm text-slate-600">
            You are currently signed in as <span className="font-semibold">{currentRoleDef.label}</span> ({session.name}).
            Your account does not have permission to access the{' '}
            <span className="font-semibold">{requestedRoleDef.label}</span> portal.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <Link to={currentRoleDef.dashboardPath}>
              <Button variant="primary">Return to {currentRoleDef.label} Dashboard</Button>
            </Link>
            <Button
              variant="outline"
              onClick={() => {
                logout();
              }}
            >
              Sign Out & Switch Account
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
};
